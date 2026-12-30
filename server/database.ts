import { Database } from "bun:sqlite";
import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import type { Entry, Journal } from "../shared/entry.ts";
import {
	type Held,
	KEEP_DELETED,
	MAX_RECORDS,
	type SyncAnswer,
	type SyncRequest,
} from "../shared/sync.ts";
import { COACH_TABLES } from "./coach/store.ts";
import type { Seal } from "./crypto.ts";

/** Each runs once, in order. Add to the end; never change one that has been released. */
const MIGRATIONS = [
	// One line for each change. Its number is the revision, and is never used again.
	`create table revisions (
		rev integer primary key autoincrement,
		mark text not null
	) strict;
	create table entries (
		id text primary key,
		rev integer not null unique,
		at text not null,
		deleted integer,
		-- Null when the entry is gone for good. The line stays, so that every phone hears of it.
		sealed blob
	) strict;
	create index entries_at on entries (at);
	create table journals (
		id text primary key,
		rev integer not null unique,
		sealed blob not null
	) strict;
	-- Files that no entry uses, and since when.
	create table loose_media (
		id text primary key,
		since integer not null
	) strict;
	-- Something known, sealed: shows at the start whether the key is the right one.
	create table key_check (sealed blob not null) strict;`,
	COACH_TABLES,
];

/** The most bytes of entries in one answer. */
const PAGE_BYTES = 4_000_000;

type Row = { id: string; rev: number; sealed: Uint8Array | null };
export type Store = ReturnType<typeof openDatabase>;

export function openDatabase(path: string, seal: Seal) {
	if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
	const db = new Database(path, { create: true, strict: true });
	db.run("pragma journal_mode = wal");
	// An answered sync is on the disk, also when the power goes.
	db.run("pragma synchronous = full");
	db.run("pragma busy_timeout = 5000");
	// What is removed is overwritten, not only forgotten.
	db.run("pragma secure_delete = on");
	db.transaction(() => {
		const { user_version } = db.query("pragma user_version").get() as { user_version: number };
		for (const migration of MIGRATIONS.slice(user_version)) db.run(migration);
		if (user_version < MIGRATIONS.length) db.run(`pragma user_version = ${MIGRATIONS.length}`);
	}).immediate();

	const check = db.query<{ sealed: Uint8Array }, []>("select sealed from key_check").get();
	if (!check)
		db.query("insert into key_check (sealed) values (?)").run(seal.seal("check", "key", "candor"));
	else
		try {
			seal.open("check", "key", check.sealed);
		} catch {
			db.close();
			throw new Error("CANDOR_KEY is not the key this journal was written with");
		}

	const addRevision = db.query<{ rev: number }, [string]>(
		"insert into revisions (mark) values (?) returning rev",
	);
	const markOf = db.query<{ mark: string }, [number]>("select mark from revisions where rev = ?");
	const entryRow = db.query<Row, [string]>("select id, rev, sealed from entries where id = ?");
	const putEntry = db.query(
		`insert into entries (id, rev, at, deleted, sealed) values ($id, $rev, $at, $deleted, $sealed)
		on conflict (id) do update set rev = $rev, at = $at, deleted = $deleted, sealed = $sealed`,
	);
	const dropEntry = db.query(
		"update entries set rev = ?, at = '', deleted = null, sealed = null where id = ?",
	);
	const entriesSince = db.query<Row, [number, number]>(
		"select id, rev, sealed from entries where rev > ? order by rev limit ?",
	);
	const journalRow = db.query<Row, [string]>("select id, rev, sealed from journals where id = ?");
	const putJournal = db.query(
		`insert into journals (id, rev, sealed) values ($id, $rev, $sealed)
		on conflict (id) do update set rev = $rev, sealed = $sealed`,
	);
	const journalsSince = db.query<Row, [number]>(
		"select id, rev, sealed from journals where rev > ? order by rev",
	);
	const between = db.query<Row, [string, string]>(
		`select id, rev, sealed from entries
		where sealed is not null and deleted is null and at >= ? and at <= ? order by at, id`,
	);
	const kept = db.query<Row, []>("select id, rev, sealed from entries where sealed is not null");
	const expired = db.query<Row, [number]>(
		"select id, rev, sealed from entries where sealed is not null and deleted < ?",
	);

	const nextRev = () =>
		(addRevision.get(randomBytes(9).toString("base64url")) as { rev: number }).rev;
	const openEntry = (id: string, sealed: Uint8Array): Entry =>
		JSON.parse(seal.open("entry", id, sealed));
	function write(entry: Entry): Held {
		const rev = nextRev();
		const { id, at, deleted } = entry;
		putEntry.run({ id, rev, at, deleted, sealed: seal.seal("entry", id, JSON.stringify(entry)) });
		return { rev, entry };
	}

	function take(request: SyncRequest, answer: SyncAnswer) {
		for (const { base, entry } of request.entries) {
			const row = entryRow.get(entry.id);
			const text = JSON.stringify(entry);
			const now = row?.sealed ? seal.open("entry", entry.id, row.sealed) : null;
			if (row && now === text) answer.saved.push({ id: entry.id, rev: row.rev });
			else if (row && now !== null && row.rev > base) {
				// The id comes from what was sent, so sending it again makes no third version.
				const id = seal.idFor(`${base}:${text}`);
				const before = entryRow.get(id);
				const copy = before?.sealed
					? { rev: before.rev, entry: openEntry(id, before.sealed) }
					: write({ ...entry, id });
				answer.kept.push({ id: entry.id, copy, now: { rev: row.rev, entry: JSON.parse(now) } });
			} else answer.saved.push({ id: entry.id, rev: write(entry).rev });
		}
		for (const { id, base } of request.gone) {
			const row = entryRow.get(id);
			// Changed somewhere else since: then it stays, and the phone gets it back.
			if (row?.sealed && row.rev <= base) dropEntry.run(nextRev(), id);
		}
		for (const journal of request.journals) {
			const { id } = journal;
			const text = JSON.stringify(journal);
			const row = journalRow.get(id);
			if (row?.sealed && seal.open("journal", id, row.sealed) === text) continue;
			putJournal.run({ id, rev: nextRev(), sealed: seal.seal("journal", id, text) });
		}
	}

	return {
		/** For the coach's own tables. */
		db,
		seal,

		/** Saves what is new and returns what came after `since`. The same twice changes nothing. */
		sync: db.transaction((request: SyncRequest): SyncAnswer => {
			const { since } = request;
			const answer: SyncAnswer = {
				heard: since,
				entries: [],
				gone: [],
				journals: [],
				saved: [],
				kept: [],
				refused: [],
				more: false,
				reset: false,
			};
			// Looked at before anything is added: new changes may take the numbers that were lost.
			if (since && markOf.get(since.rev)?.mark !== since.mark)
				return { ...answer, heard: null, reset: true };
			take(request, answer);

			let last = since?.rev ?? 0;
			let bytes = 0;
			const rows = entriesSince.all(last, MAX_RECORDS + 1);
			for (const [i, { id, rev, sealed }] of rows.entries()) {
				bytes += sealed?.length ?? 0;
				if (i === MAX_RECORDS || (i > 0 && bytes > PAGE_BYTES)) {
					answer.more = true;
					break;
				}
				if (sealed) answer.entries.push({ rev, entry: openEntry(id, sealed) });
				else answer.gone.push(id);
				last = rev;
			}
			for (const { id, rev, sealed } of journalsSince.all(since?.rev ?? 0)) {
				answer.journals.push(JSON.parse(seal.open("journal", id, sealed as Uint8Array)));
				// With more entries to come, the next page starts after the last entry of this one.
				if (!answer.more) last = Math.max(last, rev);
			}
			const mark = markOf.get(last)?.mark;
			if (mark) answer.heard = { rev: last, mark };
			return answer;
		}).immediate,

		/**
		 * The entries by day and time, oldest first, without the recently deleted. `from` and `to`
		 * are days (2027-01-04) or moments (2027-01-04T21:30) and both belong to it.
		 */
		entries: (from = "", to = "9999"): Entry[] =>
			// "Z" comes after "T", so a day holds all of its moments.
			between.all(from, `${to}Z`).map((row) => openEntry(row.id, row.sealed as Uint8Array)),
		/** One entry, also when it is recently deleted (then `deleted` is set). Null when gone. */
		entry(id: string): Entry | null {
			const row = entryRow.get(id);
			return row?.sealed ? openEntry(id, row.sealed) : null;
		},
		journals: (): Journal[] =>
			journalsSince
				.all(0)
				.map(({ id, sealed }) => JSON.parse(seal.open("journal", id, sealed as Uint8Array))),

		/** Removes for good what has been in Recently Deleted for 30 days. */
		removeExpired: db.transaction((now: number) => {
			for (const { id } of expired.all(now - KEEP_DELETED)) dropEntry.run(nextRev(), id);
		}).immediate,
		/** The files that have been without an entry for 30 days, of all that exist. */
		unusedMedia: db.transaction((existing: string[], now: number): string[] => {
			const used = new Set<string>();
			for (const { id, sealed } of kept.iterate())
				for (const media of openEntry(id, sealed as Uint8Array).media) used.add(media.id);
			const loose = existing.filter((id) => !used.has(id));
			const known = new Map(
				db
					.query<{ id: string; since: number }, []>("select id, since from loose_media")
					.all()
					.map((row) => [row.id, row.since]),
			);
			db.run("delete from loose_media");
			const add = db.query("insert into loose_media (id, since) values (?, ?)");
			const old: string[] = [];
			for (const id of loose) {
				const since = known.get(id) ?? now;
				if (now - since > KEEP_DELETED) old.push(id);
				else add.run(id, since);
			}
			return old;
		}).immediate,
		close: () => db.close(),
	};
}

/**
 * A whole copy in one file, safe while the app is running. Older copies whose names start the same
 * way are removed, except the newest `keep`.
 */
export function backUp(path: string, dir: string, name: string, keep: number): string {
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const copy = `${dir}/${name}.db`;
	const db = new Database(path, { readwrite: true, create: false });
	try {
		db.run("pragma busy_timeout = 5000");
		db.query("vacuum into ?").run(copy);
	} finally {
		db.close();
	}
	chmodSync(copy, 0o600);
	const saved = new Database(copy, { readonly: true });
	const check = saved.query("pragma integrity_check").get() as { integrity_check: string };
	saved.close();
	if (check.integrity_check !== "ok") throw new Error(`The copy is damaged: ${copy}`);

	const prefix = name.slice(0, name.indexOf("-") + 1);
	const copies = readdirSync(dir).filter((file) => file.startsWith(prefix) && file.endsWith(".db"));
	for (const old of copies.sort().slice(0, -keep)) rmSync(`${dir}/${old}`);
	return copy;
}
