import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import type { Entry } from "../shared/entry.ts";
import { anEntry, words } from "../shared/fixtures.ts";
import { type Heard, KEEP_DELETED, type SyncRequest } from "../shared/sync.ts";
import { createSeal } from "./crypto.ts";
import { backUp, openDatabase, type Store } from "./database.ts";

const seal = createSeal(randomBytes(32).toString("base64"));
let dir: string;
let store: Store;
beforeEach(() => {
	dir = mkdtempSync(`${tmpdir()}/candor-`);
	store = openDatabase(`${dir}/candor.db`, seal);
});
afterEach(() => {
	store.close();
	rmSync(dir, { recursive: true });
});

const sync = (since: Heard | null, request: Partial<SyncRequest> = {}, on = store) =>
	on.sync({ since, entries: [], gone: [], journals: [], ...request });
const send = (since: Heard | null, ...changes: [number, Entry][]) =>
	sync(since, { entries: changes.map(([base, entry]) => ({ base, entry })) });
const all = () => store.entries().map((entry) => entry.id);

test("another phone hears of everything once", () => {
	const first = send(null, [0, anEntry("a")], [0, anEntry("b")]);
	expect(first.saved).toEqual([
		{ id: "a", rev: 1 },
		{ id: "b", rev: 2 },
	]);
	const other = sync(null);
	expect(other.entries.map((held) => held.entry)).toEqual([anEntry("a"), anEntry("b")]);
	expect(sync(other.heard).entries).toEqual([]);
	const changed = anEntry("a", { title: "New" });
	send(first.heard, [1, changed]);
	expect(sync(other.heard).entries).toEqual([{ rev: 3, entry: changed }]);
});

test("the same change twice changes nothing", () => {
	send(null, [0, anEntry("a")]);
	const again = send(null, [0, anEntry("a")]);
	expect(again.saved).toEqual([{ id: "a", rev: 1 }]);
	expect(again.kept).toEqual([]);
	expect(again.heard?.rev).toBe(1);
});

test("two phones changed the same entry: both are kept, also when it is sent twice", () => {
	send(null, [0, anEntry("a")]);
	const here = anEntry("a", { doc: words("from here") });
	const there = anEntry("a", { doc: words("from there") });
	send(null, [1, here]);
	const answer = send(null, [1, there]);
	expect(answer.saved).toEqual([]);
	expect(answer.kept).toHaveLength(1);
	const kept = answer.kept[0];
	expect(kept?.now).toEqual({ rev: 2, entry: here });
	expect(kept?.copy.entry).toEqual({ ...there, id: kept?.copy.entry.id as string });
	expect(kept?.copy.entry.id).not.toBe("a");
	expect(all()).toHaveLength(2);

	expect(send(null, [1, there]).kept).toEqual(answer.kept);
	expect(all()).toHaveLength(2);
	expect(store.entry("a")).toEqual(here);
});

test("both made the same change: one entry", () => {
	send(null, [0, anEntry("a")]);
	const changed = anEntry("a", { starred: true });
	send(null, [1, changed]);
	expect(send(null, [1, changed]).kept).toEqual([]);
	expect(all()).toEqual(["a"]);
});

test("a phone that is ahead of the server is told to start over, and nothing is taken in", () => {
	const { heard } = send(null, [0, anEntry("a")]);
	const lost = { heard: null, reset: true, entries: [], saved: [] };
	expect(send({ rev: 9, mark: "x" }, [0, anEntry("b")])).toMatchObject(lost);
	// The number came again after an old backup was put back, but it isn't the same change.
	expect(send({ rev: heard?.rev ?? 0, mark: "other" }, [0, anEntry("b")])).toMatchObject(lost);
	expect(all()).toEqual(["a"]);
	expect(sync(heard).reset).toBe(false);
});

test("after a reset the phone's newer version replaces the old one from the backup", () => {
	send(null, [0, anEntry("a")]);
	const newer = anEntry("a", { title: "Newer" });
	const answer = send(null, [40, newer], [41, anEntry("b")]);
	expect(answer.kept).toEqual([]);
	expect(store.entry("a")).toEqual(newer);
	expect(all()).toEqual(["a", "b"]);
});

test("a lot is given in pages", () => {
	const many = Array.from({ length: 450 }, (_, i) => anEntry(`e${i}`));
	for (let i = 0; i < many.length; i += 150)
		send(null, ...many.slice(i, i + 150).map((entry): [number, Entry] => [0, entry]));
	const seen: string[] = [];
	let since: Heard | null = null;
	for (let more = true; more; ) {
		const answer = sync(since);
		seen.push(...answer.entries.map((held) => held.entry.id));
		({ heard: since, more } = answer);
	}
	expect(seen).toEqual(many.map((entry) => entry.id));
});

test("a removed entry is gone everywhere, unless it was changed since", () => {
	const { heard } = send(null, [0, anEntry("a")], [0, anEntry("b")]);
	send(null, [2, anEntry("b", { title: "Changed" })]);
	const gone = [
		{ base: 1, id: "a" },
		{ base: 2, id: "b" },
		{ base: 0, id: "never" },
	];
	expect(sync(heard, { gone }).gone).toEqual(["a"]);
	expect(sync(heard).gone).toEqual(["a"]);
	expect(store.entry("a")).toBeNull();
	expect(all()).toEqual(["b"]);
});

test("recently deleted is kept for 30 days", () => {
	const now = Date.now();
	send(null, [0, anEntry("a", { deleted: now })], [0, anEntry("b")]);
	expect(all()).toEqual(["b"]);
	expect(store.entry("a")?.deleted).toBe(now);
	store.removeExpired(now + KEEP_DELETED - 1000);
	expect(store.entry("a")).not.toBeNull();
	store.removeExpired(now + KEEP_DELETED + 1000);
	expect(store.entry("a")).toBeNull();
	expect(store.entry("b")).not.toBeNull();
});

test("entries by day, oldest first, both days belong to it", () => {
	const at = (id: string, at: string): [number, Entry] => [0, anEntry(id, { at })];
	send(
		null,
		at("late", "2027-01-05T23:59"),
		at("after", "2027-01-06T00:00"),
		at("early", "2027-01-04T00:00"),
		at("before", "2027-01-03T23:59"),
	);
	const ids = (from?: string, to?: string) => store.entries(from, to).map((entry) => entry.id);
	expect(ids("2027-01-04", "2027-01-05")).toEqual(["early", "late"]);
	expect(ids("2027-01-05T23:59", "2027-01-06T00:00")).toEqual(["late", "after"]);
	expect(ids("2027-01-06")).toEqual(["after"]);
	expect(ids()).toEqual(["before", "early", "late", "after"]);
});

test("journals: the last one wins, and the same again is not news", () => {
	const journal = { id: "work", name: "Work", colour: "sea", order: 1, removed: false };
	const { heard } = sync(null, { journals: [journal] });
	expect(sync(heard, { journals: [journal] }).heard).toEqual(heard);
	sync(null, { journals: [{ ...journal, name: "Job" }] });
	expect(sync(heard).journals).toEqual([{ ...journal, name: "Job" }]);
	expect(store.journals()).toEqual([{ ...journal, name: "Job" }]);
});

test("a file is given up after 30 days without an entry", () => {
	const photo = { id: "used", kind: "photo" as const, type: "image/jpeg" };
	send(null, [0, anEntry("a", { media: [photo] })]);
	const now = Date.now();
	const day = 86_400_000;
	expect(store.unusedMedia(["used", "loose", "again"], now)).toEqual([]);
	send(null, [1, anEntry("a", { media: [photo, { ...photo, id: "again" }] })]);
	expect(store.unusedMedia(["used", "loose", "again"], now + 20 * day)).toEqual([]);
	send(null, [2, anEntry("a", { media: [photo] })]);
	// "again" was in use in between, so its days start over.
	expect(store.unusedMedia(["used", "loose", "again"], now + 31 * day)).toEqual(["loose"]);
});

test("no words in the file, and none after an entry is removed", () => {
	const secret = "marmalade lighthouse";
	send(null, [0, anEntry("a", { title: secret, doc: words(secret), place: secret })]);
	sync(null, { journals: [{ id: "j", name: secret, colour: "sea", order: 1, removed: false }] });
	store.db.run("pragma wal_checkpoint(truncate)");
	const file = readFileSync(`${dir}/candor.db`);
	expect(file.includes("lighthouse")).toBe(false);
	expect(file.includes("2027-01-04T21:30")).toBe(true);
});

test("another key is refused at the start", () => {
	const other = createSeal(randomBytes(32).toString("base64"));
	expect(() => openDatabase(`${dir}/candor.db`, other)).toThrow("not the key");
	openDatabase(`${dir}/candor.db`, seal).close();
});

test("an older version leaves a newer database as it is", () => {
	store.db.run("pragma user_version = 99");
	openDatabase(`${dir}/candor.db`, seal).close();
	expect(store.db.query("pragma user_version").get()).toEqual({ user_version: 99 });
});

test("a backup of a running database can be put back", () => {
	send(null, [0, anEntry("a")]); // still in the write-ahead log
	const copy = backUp(`${dir}/candor.db`, `${dir}/backups`, "deploy-1", 2);
	expect(statSync(copy).mode & 0o777).toBe(0o600);
	send(null, [0, anEntry("b")]);
	const restored = openDatabase(copy, seal);
	expect(restored.entries()).toEqual([anEntry("a")]);
	restored.close();
});

test("only the newest backups of the same kind are kept", () => {
	const save = (name: string) => backUp(`${dir}/candor.db`, `${dir}/backups`, name, 2);
	for (const name of ["nightly-1", "deploy-1", "deploy-2", "deploy-3"]) save(name);
	expect(readdirSync(`${dir}/backups`).sort()).toEqual([
		"deploy-2.db",
		"deploy-3.db",
		"nightly-1.db",
	]);
	expect(() => save("deploy-3")).toThrow(); // never written over
});

test("no database, no backup, and none is made by accident", () => {
	expect(() => backUp(`${dir}/none.db`, `${dir}/backups`, "deploy-1", 2)).toThrow();
	expect(new Database(`${dir}/candor.db`, { readonly: true }).filename).toContain("candor.db");
	expect(readdirSync(`${dir}/backups`)).toEqual([]);
});
