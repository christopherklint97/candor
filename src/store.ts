import { readEntry, same } from "../shared/check.ts";
import type { Entry, Journal } from "../shared/entry.ts";
import {
	type Heard,
	type Held,
	KEEP_DELETED,
	MAX_ENTRY_LETTERS,
	MAX_RECORDS,
	MAX_SYNC_BYTES,
	type SyncAnswer,
	type SyncRequest,
} from "../shared/sync.ts";
import type { Change, Disk, Unsent } from "./disk.ts";

export type Snapshot = {
	/** False until what this phone has is read. */
	ready: boolean;
	/** The newest first. Without the recently deleted. */
	entries: Entry[];
	/** Recently deleted, the last one first. */
	deleted: Entry[];
	journals: Journal[];
	/** The entries the server hasn't confirmed yet. */
	unsent: ReadonlySet<string>;
	/** Entries the server won't take. They stay on this phone. */
	refused: ReadonlySet<string>;
	/** The phone has never heard from the server, so older entries may be missing here. */
	fresh: boolean;
	/** The phone's storage fails. Everything is still in memory, and may be on the server. */
	notSaved: boolean;
	/** The last answer from the server. "closed" is for a login that may not come in. */
	server: "unknown" | "ok" | "away" | "closed";
	/** How often both versions of an entry were kept, since the app opened. */
	bothKept: number;
};
export type Store = ReturnType<typeof createStore>;
/** An open entry. It follows its text when two versions were kept and one got a new id. */
export type Editing = { readonly id: string; put(entry: Entry): void; close(): void };

/** The server answered with this status instead of what was asked for. */
export class Refusal extends Error {
	constructor(readonly status: number) {
		super(`The server said ${status}`);
	}
}

type Parts = {
	disk: Disk;
	send(request: SyncRequest): Promise<SyncAnswer>;
	/** Sends the files of these entries, before the entries themselves. */
	sendFiles?(entries: Entry[]): Promise<void>;
	/** Runs the work when no other window of the app does. */
	alone?<T>(work: () => Promise<T>): Promise<T>;
	/** Tells the other windows what was written. */
	tell?(change: Change): void;
};

const FIRST_JOURNAL: Journal = {
	id: "journal",
	name: "Journal",
	colour: "clay",
	order: 0,
	removed: false,
};

/** Newest first. The id decides between two of the same minute, so the order never changes. */
export const newestFirst = (a: Entry, b: Entry) =>
	a.at === b.at ? (a.id < b.id ? 1 : -1) : a.at < b.at ? 1 : -1;

/**
 * Every entry, saved on the phone first and then sent to the server. What is in memory is what
 * the screen shows, so nothing waits for either.
 */
export function createStore({
	disk,
	send,
	sendFiles = async () => {},
	alone = (work) => work(),
	tell = () => {},
}: Parts) {
	const entries = new Map<string, Held>();
	const journals = new Map<string, Journal>([[FIRST_JOURNAL.id, FIRST_JOURNAL]]);
	const unsent = new Map<string, Unsent>();
	const unsentJournals = new Set<string>();
	const refused = new Set<string>();
	/** `seen` is the entry as the open screen knows it. */
	const editing = new Set<{ id: string; rev: number; seen: Entry | null }>();
	/** What is not on the phone yet, oldest first. A failed change stays here until it works. */
	const waiting: Change[] = [];
	let heard: Heard | null = null;
	let loaded = false;
	let notSaved = false;
	let server: Snapshot["server"] = "unknown";
	let bothKept = 0;
	let snapshot = look();
	const listeners = new Set<() => void>();
	let saving: Promise<boolean> | null = null;
	let running: Promise<void> | null = null;
	let again = false;

	function look(): Snapshot {
		const all = [...entries.values()].map((held) => held.entry);
		const oldest = Date.now() - KEEP_DELETED;
		return {
			ready: loaded,
			entries: all.filter((entry) => entry.deleted === null).sort(newestFirst),
			deleted: all
				.filter((entry) => entry.deleted !== null && entry.deleted > oldest)
				.sort((a, b) => (b.deleted ?? 0) - (a.deleted ?? 0)),
			journals: [...journals.values()]
				.filter((journal) => !journal.removed)
				.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1)),
			unsent: new Set(unsent.keys()),
			refused: new Set(refused),
			fresh: heard === null,
			notSaved,
			server,
			bothKept,
		};
	}
	function changed() {
		snapshot = look();
		for (const listener of listeners) listener();
	}
	function storageFails(fails: boolean) {
		if (notSaved === fails) return;
		notSaved = fails;
		changed();
	}

	/** Takes what was written into memory. */
	function learn(change: Change) {
		for (const id of change.gone ?? []) entries.delete(id);
		for (const held of change.entries ?? []) entries.set(held.entry.id, held);
		for (const journal of change.journals ?? []) journals.set(journal.id, journal);
		for (const id of change.sent ?? []) unsent.delete(id);
		for (const one of change.unsent ?? []) unsent.set(one.id, one);
		for (const id of change.sentJournals ?? []) unsentJournals.delete(id);
		for (const id of change.unsentJournals ?? []) unsentJournals.add(id);
		if (change.heard !== undefined) heard = change.heard;
		// The server starts over: the revisions of open entries mean nothing to it now either.
		if (change.heard === null) for (const one of editing) one.rev = 0;
	}

	async function load() {
		if (loaded) return;
		try {
			const saved = await disk.load();
			// What was written while it loaded is newer.
			for (const held of saved.entries)
				if (!entries.has(held.entry.id)) entries.set(held.entry.id, held);
			for (const journal of saved.journals)
				if (!unsentJournals.has(journal.id)) journals.set(journal.id, journal);
			for (const one of saved.unsent) if (!unsent.has(one.id)) unsent.set(one.id, one);
			for (const id of saved.unsentJournals) unsentJournals.add(id);
			heard ??= saved.heard;
			loaded = true;
			notSaved = waiting.length > 0;
			changed();
		} catch {
			storageFails(true);
		}
	}
	/** Writes everything that waits, in order. False when the phone refuses. */
	function save(): Promise<boolean> {
		if (!waiting.length) return Promise.resolve(true);
		saving ??= (async () => {
			try {
				for (let next = waiting[0]; next; next = waiting[0]) {
					await disk.write(next);
					waiting.shift();
					tell(next);
				}
				if (loaded) storageFails(false);
				return true;
			} catch {
				storageFails(true);
				return false;
			} finally {
				saving = null;
			}
		})();
		return saving;
	}
	/** Into memory at once, and onto the phone as soon as it can. */
	function write(change: Change) {
		learn(change);
		waiting.push(change);
		return save();
	}

	/** As many of the unsent as fit in one request. */
	function nextBatch(held: ReadonlySet<string>): Unsent[] {
		const batch: Unsent[] = [];
		let bytes = 0;
		for (const one of unsent.values()) {
			if (refused.has(one.id) || held.has(one.id)) continue;
			const { length } = one.gone ? "" : JSON.stringify(entries.get(one.id)?.entry ?? "");
			if (length > MAX_ENTRY_LETTERS) {
				refused.add(one.id);
				continue;
			}
			// A letter is at most three bytes.
			bytes += 3 * length;
			if (batch.length && (batch.length === MAX_RECORDS || bytes > MAX_SYNC_BYTES - 100_000)) break;
			batch.push(one);
		}
		return batch;
	}

	/**
	 * Where the text of `id` is now, for an entry that is open. `was` is what this phone had. A
	 * screen that knew something older stays at its old revision, so that both are kept.
	 */
	function follow(id: string, held: Held, was: Entry) {
		for (const one of editing)
			if (one.id === id && same(one.seen, was))
				Object.assign(one, {
					id: held.entry.id,
					rev: held.rev,
					seen: entries.get(held.entry.id)?.entry ?? held.entry,
				});
	}

	function take(answer: SyncAnswer, sentJournals: Journal[]) {
		const change: Required<Omit<Change, "heard">> & { heard: Heard | null } = {
			entries: [],
			gone: [],
			journals: [],
			unsent: [],
			sent: [],
			unsentJournals: [],
			sentJournals: [],
			heard: answer.heard,
		};
		/** What the phone holds for an id, with what this answer has changed already. */
		const mine = (id: string) => entries.get(id)?.entry ?? null;
		const step = (part: Change) => {
			learn(part);
			for (const [name, list] of Object.entries(part))
				(change[name as "gone"] as unknown[]).push(...(list as unknown[]));
		};

		for (const { id, rev } of answer.saved) {
			const one = unsent.get(id);
			const entry = mine(id);
			// Removed while it was on its way.
			if (one?.gone) step({ unsent: [{ ...one, base: rev }] });
			if (!one || !entry) continue;
			step({ entries: [{ rev, entry }] });
			follow(id, { rev, entry }, entry);
			// Changed again while it was on its way: that change is made from this revision.
			if (same(entry, one.doubt)) step({ sent: [id] });
			else step({ unsent: [{ id, base: rev, doubt: null }] });
		}
		for (const { id, copy, now } of answer.kept) {
			const one = unsent.get(id);
			const entry = mine(id);
			if (!one || !entry) {
				step({ entries: [now, copy], sent: [id] });
				continue;
			}
			const moved = { ...entry, id: copy.entry.id };
			const later = !same(entry, one.doubt);
			step({ entries: [now, { rev: copy.rev, entry: later ? moved : copy.entry }], sent: [id] });
			if (later) step({ unsent: [{ id: moved.id, base: copy.rev, doubt: null }] });
			follow(id, copy, entry);
			bothKept++;
		}
		for (const id of answer.refused)
			if (same(mine(id), unsent.get(id)?.doubt ?? null)) refused.add(id);

		for (const { rev, entry } of answer.entries) {
			const { id } = entry;
			const one = unsent.get(id);
			const known = entries.get(id);
			if (!one) {
				// The same object when nothing is new, so that nothing is drawn again.
				step({
					entries: [{ rev, entry: known && same(known.entry, entry) ? known.entry : entry }],
				});
				continue;
			}
			if (rev <= one.base) continue;
			if (known && same(entry, known.entry)) {
				step({ entries: [{ rev, entry: known.entry }], sent: [id] });
				follow(id, { rev, entry }, known.entry);
			} else if (known && same(entry, one.doubt)) {
				// It did arrive that time. What was written after it is made from it.
				step({ entries: [{ rev, entry: known.entry }], unsent: [{ id, base: rev, doubt: null }] });
				follow(id, { rev, entry }, known.entry);
			}
			// Else it was changed somewhere else too. The server keeps both when this one is sent.
			else if (one.gone) step({ entries: [{ rev, entry }], sent: [id] });
		}
		for (const id of answer.gone) {
			const one = unsent.get(id);
			if (!one) step({ gone: [id] });
			else if (one.gone) step({ gone: [id], sent: [id] });
		}
		for (const journal of sentJournals)
			if (journals.get(journal.id) === journal) step({ sentJournals: [journal.id] });
		for (const journal of answer.journals)
			if (!unsentJournals.has(journal.id)) step({ journals: [journal] });

		heard = answer.heard;
		return change;
	}

	async function exchange() {
		/** Entries whose photos or sound didn't get there. They wait, and the others go on. */
		const held = new Set<string>();
		for (;;) {
			// After a send without an answer, first hear what became of it. Sending on top of it would
			// look like a change from another phone.
			const settling = [...unsent.values()].some((one) => one.doubt);
			const batch = settling ? [] : nextBatch(held);
			let slow = false;
			for (const { id, gone } of batch) {
				const entry = entries.get(id)?.entry;
				if (gone || !entry) continue;
				// One file that takes too long is enough waiting before the words go.
				if (slow && entry.media.length) {
					held.add(id);
					continue;
				}
				try {
					await sendFiles([entry]);
				} catch (error) {
					if (error instanceof Refusal && error.status === 403) throw error;
					slow ||= error instanceof Error && error.name === "TimeoutError";
					held.add(id);
				}
			}
			const changes = batch.filter((one) => !one.gone && !held.has(one.id));
			const sending = changes.flatMap(({ id }) => {
				const [one, held] = [unsent.get(id), entries.get(id)];
				return one && held ? [{ base: one.base, entry: held.entry }] : [];
			});
			if (sending.length)
				await write({
					unsent: sending.map(({ base, entry }) => ({ id: entry.id, base, doubt: entry })),
				});
			const sentJournals = [...unsentJournals].flatMap((id) => journals.get(id) ?? []);
			const gone = batch.filter((one) => one.gone).map(({ id, base }) => ({ id, base }));
			const request = { since: heard, entries: sending, gone, journals: sentJournals };
			const answer = await send(request);
			server = "ok";
			if (answer.reset) {
				// The numbers from before mean nothing to it now: another phone may have been behind.
				// So nothing takes the place of anything, and where two differ both are kept.
				await write({
					heard: null,
					unsent: [
						...[...entries.keys()].map((id) => ({ id, base: 0, doubt: null })),
						...[...unsent.values()].filter((one) => one.gone).map((one) => ({ ...one, base: 0 })),
					],
					unsentJournals: [...journals.keys()].filter((id) => id !== FIRST_JOURNAL.id),
				});
				changed();
				continue;
			}
			const change = take(answer, sentJournals);
			// The server had nothing to remove: it never got that entry, or it is gone already.
			for (const { id } of gone)
				if (unsent.get(id)?.gone) {
					unsent.delete(id);
					change.sent.push(id);
				}
			if (settling && !answer.more)
				for (const one of [...unsent.values()].filter((one) => one.doubt)) {
					const settled = { ...one, doubt: null };
					unsent.set(one.id, settled);
					change.unsent.push(settled);
				}
			waiting.push(change);
			await save();
			changed();
			if (!answer.more && !unsentJournals.size && !nextBatch(held).length) return;
		}
	}

	/** Never fails: what didn't work is tried again the next time something happens. */
	function sync(): Promise<void> {
		again = running !== null;
		running ??= (async () => {
			try {
				do {
					again = false;
					await load();
					if (!loaded) return;
					await save();
					await alone(exchange);
				} while (again);
			} catch (error) {
				const now = error instanceof Refusal && error.status === 403 ? "closed" : "away";
				if (server !== now) {
					server = now;
					changed();
				}
			} finally {
				running = null;
			}
		})();
		return running;
	}

	/** Saves an entry that was changed from revision `rev`. */
	function put(entry: Entry, rev: number) {
		const clean = readEntry(entry);
		const { id } = entry;
		// Too big for the server or unknown to it: still never lose it.
		const next = clean ?? entry;
		if (same(entries.get(id)?.entry ?? null, next)) return;
		refused.delete(id);
		const before = unsent.get(id);
		void write({
			entries: [{ rev, entry: next }],
			unsent: [{ id, base: before?.base ?? rev, doubt: before?.doubt ?? null }],
		});
		changed();
	}
	function remove(id: string) {
		const held = entries.get(id);
		if (!held) return;
		refused.delete(id);
		const base = unsent.get(id)?.base ?? held.rev;
		void write({ gone: [id], unsent: [{ id, base, doubt: null, gone: true }] });
		changed();
	}

	return {
		get: () => snapshot,
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		load,
		sync,
		save,
		entry: (id: string) => entries.get(id)?.entry ?? null,
		/** Opens an entry to write in it. What is saved is based on how it was now. */
		edit(id: string): Editing {
			const now = entries.get(id);
			const open = { id, rev: now?.rev ?? 0, seen: now?.entry ?? null };
			editing.add(open);
			return {
				get id() {
					return open.id;
				},
				put(entry) {
					const other = entries.get(open.id)?.entry ?? null;
					// Another window wrote in it, and the server can't keep both when it hasn't seen that.
					if (other && unsent.has(open.id) && !same(other, open.seen)) {
						Object.assign(open, { id: crypto.randomUUID(), rev: 0 });
						bothKept++;
					}
					put({ ...entry, id: open.id }, open.rev);
					open.seen = entries.get(open.id)?.entry ?? null;
				},
				close: () => void editing.delete(open),
			};
		},
		/** A small change, such as a star, to an entry that isn't open. */
		change(id: string, about: Partial<Omit<Entry, "id">>) {
			const held = entries.get(id);
			if (!held) return;
			put({ ...held.entry, ...about }, held.rev);
			void sync();
		},
		/** Removes an entry for good. */
		remove(id: string) {
			remove(id);
			void sync();
		},
		putJournal(journal: Journal) {
			void write({ journals: [journal], unsentJournals: [journal.id] });
			changed();
			void sync();
		},
		/** What another window of the app has written. */
		hear(change: Change) {
			learn(change);
			changed();
		},
	};
}
