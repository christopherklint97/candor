import { afterEach, beforeEach, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { createSeal } from "../server/crypto.ts";
import { openDatabase, type Store as Server } from "../server/database.ts";
import { readSync } from "../server/requests.ts";
import type { Entry } from "../shared/entry.ts";
import { anEntry, words } from "../shared/fixtures.ts";
import type { SyncAnswer, SyncRequest } from "../shared/sync.ts";
import type { Change, Disk, Saved } from "./disk.ts";
import { createStore, Refusal, type Store } from "./store.ts";

const seal = createSeal(randomBytes(32).toString("base64"));
let server: Server;
beforeEach(() => {
	server = openDatabase(":memory:", seal);
});
afterEach(() => server.close());

/** A phone with its own storage, on a network that can be cut before or after the server hears. */
function phone(saved: Saved = nothing(), sendFiles?: (entries: Entry[]) => Promise<void>) {
	const network = { up: true, loseAnswer: false, sent: 0 };
	const storage = { works: true };
	const disk: Disk = {
		load: async () => structuredClone(saved),
		async write(change: Change) {
			if (!storage.works) throw new Error("full");
			apply(saved, structuredClone(change));
		},
	};
	const during: (() => void)[] = [];
	async function send(request: SyncRequest): Promise<SyncAnswer> {
		if (!network.up) throw new Error("no network");
		network.sent++;
		const read = readSync(JSON.parse(JSON.stringify(request)));
		if (!read) throw new Refusal(400);
		const answer = { ...server.sync(read.request), refused: read.refused };
		during.shift()?.();
		if (network.loseAnswer) throw new Error("lost");
		return structuredClone(answer);
	}
	return { store: createStore({ disk, send, sendFiles }), network, storage, saved, during };
}
const nothing = (): Saved => ({
	entries: [],
	journals: [],
	unsent: [],
	unsentJournals: [],
	heard: null,
});
function apply(saved: Saved, change: Change) {
	const without = <T>(list: T[], ids: string[], id: (one: T) => string) =>
		list.filter((one) => !ids.includes(id(one)));
	const { entries = [], unsent = [], journals = [], unsentJournals = [] } = change;
	const entryId = (held: Saved["entries"][number]) => held.entry.id;
	const id = (one: { id: string }) => one.id;
	const add = <T>(list: T[], more: T[], id: (one: T) => string) => [
		...new Map([...list, ...more].map((one) => [id(one), one])).values(),
	];
	saved.entries = add(without(saved.entries, change.gone ?? [], entryId), entries, entryId);
	saved.unsent = add(without(saved.unsent, change.sent ?? [], id), unsent, id);
	saved.journals = add(saved.journals, journals, id);
	saved.unsentJournals = add(
		without(saved.unsentJournals, change.sentJournals ?? [], String),
		unsentJournals,
		String,
	);
	if (change.heard !== undefined) saved.heard = change.heard;
}
const write = (store: Store, entry: Entry) => {
	const editing = store.edit(entry.id);
	editing.put(entry);
	return editing;
};
const titles = (store: Store) =>
	store
		.get()
		.entries.map((entry) => entry.title)
		.sort();
const titled = (id: string, title: string) => anEntry(id, { title });

test("what is written on one phone is on the other", async () => {
	const a = phone();
	const b = phone();
	write(a.store, titled("a", "One"));
	await a.store.sync();
	expect(a.store.get().unsent.size).toBe(0);
	await b.store.sync();
	expect(b.store.get()).toMatchObject({ ready: true, fresh: false, server: "ok" });
	expect(titles(b.store)).toEqual(["One"]);
});

test("without a network it is saved on the phone, also after the app was closed, and sent later", async () => {
	const a = phone();
	await a.store.sync();
	a.network.up = false;
	write(a.store, titled("a", "One"));
	await a.store.sync();
	expect(a.store.get().server).toBe("away");

	const again = phone(a.saved);
	again.network.up = false;
	await again.store.sync();
	expect(titles(again.store)).toEqual(["One"]);
	expect([...again.store.get().unsent]).toEqual(["a"]);
	again.network.up = true;
	await again.store.sync();
	expect(again.store.get().unsent.size).toBe(0);
	expect(server.entries()).toHaveLength(1);
	expect(again.saved.unsent).toEqual([]);
});

test("both changed the same entry: both versions are on both phones", async () => {
	const a = phone();
	const b = phone();
	write(a.store, titled("a", "Start"));
	await a.store.sync();
	await b.store.sync();
	write(a.store, titled("a", "From a"));
	write(b.store, titled("a", "From b"));
	await a.store.sync();
	await b.store.sync();
	await a.store.sync();
	expect(titles(a.store)).toEqual(["From a", "From b"]);
	expect(titles(b.store)).toEqual(["From a", "From b"]);
	expect(b.store.get().bothKept).toBe(1);
	expect(b.store.entry("a")?.title).toBe("From a");
	const sent = b.network.sent;
	await b.store.sync();
	expect(b.network.sent).toBe(sent + 1);
	expect(server.entries()).toHaveLength(2);
});

test("an open entry goes on in its own version after both were kept, and makes no third", async () => {
	const a = phone();
	const b = phone();
	write(a.store, titled("a", "Start"));
	await a.store.sync();
	await b.store.sync();
	const open = b.store.edit("a");
	write(a.store, titled("a", "From a"));
	await a.store.sync();
	await b.store.sync(); // the change arrives while the entry is open
	open.put(titled("a", "From b"));
	// And typing goes on while it is sent.
	b.during.push(() => open.put(titled("a", "From b, more")));
	await b.store.sync();
	expect(open.id).not.toBe("a");
	open.put(titled("a", "From b, and more"));
	await b.store.sync();
	expect(titles(b.store)).toEqual(["From a", "From b, and more"]);
	expect(
		server
			.entries()
			.map((entry) => entry.title)
			.sort(),
	).toEqual(["From a", "From b, and more"]);
});

test("typing goes on while an entry is sent: one entry, with the last text", async () => {
	const a = phone();
	const open = write(a.store, titled("a", "O"));
	a.during.push(() => open.put(titled("a", "On")));
	await a.store.sync();
	open.put(titled("a", "One"));
	await a.store.sync();
	expect(server.entries()).toEqual([titled("a", "One")]);
	expect(a.store.get().bothKept).toBe(0);
});

test("the answer got lost and the text was changed since: still one entry", async () => {
	const a = phone();
	const open = write(a.store, titled("a", "O"));
	a.network.loseAnswer = true;
	await a.store.sync();
	open.put(titled("a", "One"));
	await a.store.sync();
	a.network.loseAnswer = false;

	// The app was closed in between, too.
	const again = phone(a.saved);
	await again.store.sync();
	expect(server.entries()).toEqual([titled("a", "One")]);
	expect(again.store.get().entries).toEqual([titled("a", "One")]);
	expect(again.store.get().unsent.size).toBe(0);
});

test("an old backup was put back on the server: the phone fills it up again", async () => {
	const a = phone();
	write(a.store, titled("a", "One"));
	write(a.store, titled("b", "Two"));
	a.store.putJournal({ id: "work", name: "Work", colour: "sea", order: 1, removed: false });
	await a.store.sync();
	await a.store.sync();
	const old = server;
	server = openDatabase(":memory:", seal);
	server.sync({
		since: null,
		entries: [{ base: 0, entry: titled("a", "Older") }],
		gone: [],
		journals: [],
	});
	old.close();
	await a.store.sync();
	expect(
		server
			.entries()
			.map((entry) => entry.title)
			.sort(),
	).toEqual(["Older", "One", "Two"]);
	expect(server.journals().map((journal) => journal.name)).toContain("Work");
	expect(a.store.get().unsent.size).toBe(0);
	expect(titles(a.store)).toEqual(["Older", "One", "Two"]);
});

test("after an old backup a phone that was behind takes nothing away", async () => {
	const [a, b] = [phone(), phone()];
	write(a.store, titled("a", "First"));
	await a.store.sync();
	await b.store.sync();
	for (const title of ["Second", "Third"]) {
		a.store.change("a", { title });
		await a.store.sync();
	}
	b.store.remove("a"); // Not sent yet either.
	server.close();
	server = openDatabase(":memory:", seal);
	server.sync({
		since: null,
		entries: [{ base: 0, entry: titled("a", "First") }],
		gone: [],
		journals: [],
	});
	for (const { store } of [a, b, a]) await store.sync();
	expect(titles(a.store)).toEqual(["First", "Third"]);
	expect(titles(b.store)).toEqual(["First", "Third"]);
});

test("another window heard first that an old backup was put back", async () => {
	const [a, b] = [phone(), phone()];
	write(a.store, titled("a", "First")).close();
	await a.store.sync();
	for (const title of ["Second", "Third"]) {
		a.store.change("a", { title });
		await a.store.sync();
	}
	const here = a.store.edit("a");
	server.close();
	server = openDatabase(":memory:", seal);
	write(b.store, titled("a", "Newer")).close();
	await b.store.sync();
	const { entries, heard } = server.sync({ since: null, entries: [], gone: [], journals: [] });
	a.store.hear({ heard: null });
	a.store.hear({ heard, entries, sent: ["a"] });
	here.put(titled("a", "Here"));
	await a.store.sync();
	expect(titles(a.store)).toEqual(["Here", "Newer"]);
});

test("a photo that can't be sent holds up its own entry and no other", async () => {
	let works = false;
	const tried: string[] = [];
	const a = phone(nothing(), async ([entry]) => {
		tried.push(entry?.id ?? "");
		if (entry?.id === "photo" && !works) throw new Refusal(500);
	});
	write(a.store, titled("photo", "With a photo"));
	write(a.store, titled("words", "Words"));
	await a.store.sync();
	expect(server.entries().map(({ id }) => id)).toEqual(["words"]);
	expect([...a.store.get().unsent]).toEqual(["photo"]);
	expect(tried.filter((id) => id === "photo")).toHaveLength(1);
	works = true;
	await a.store.sync();
	expect(server.entries()).toHaveLength(2);
	expect(a.store.get().unsent.size).toBe(0);
});

test("two windows write in the same entry before it is sent: both are kept", async () => {
	const [a, b] = [phone(), phone()];
	const first = titled("a", "First");
	write(a.store, first).close();
	b.store.hear({
		entries: [{ rev: 0, entry: first }],
		unsent: [{ id: "a", base: 0, doubt: null }],
	});
	const here = a.store.edit("a");
	const there = b.store.edit("a");
	there.put({ ...first, title: "There" });
	a.store.hear({
		entries: [{ rev: 0, entry: { ...first, title: "There" } }],
		unsent: [{ id: "a", base: 0, doubt: null }],
	});
	here.put({ ...first, title: "Here" });
	here.put({ ...first, title: "Here, and more" });
	expect(titles(a.store)).toEqual(["Here, and more", "There"]);
	expect(a.store.get().bothKept).toBe(1);
	await a.store.sync();
	here.put({ ...first, title: "Here, and even more" }); // Its own words are no surprise to it.
	expect(titles(a.store)).toEqual(["Here, and even more", "There"]);
});

test("a window that sends what the other one wrote doesn't take it for its own", async () => {
	const [a, b] = [phone(), phone()];
	const first = titled("a", "First");
	write(a.store, first).close();
	await a.store.sync();
	const here = a.store.edit("a");
	const { rev } = server.sync({ since: null, entries: [], gone: [], journals: [] }).entries[0] ?? {
		rev: 0,
	};
	a.store.hear({
		entries: [{ rev, entry: { ...first, title: "There" } }],
		unsent: [{ id: "a", base: rev, doubt: null }],
	});
	await a.store.sync();
	here.put({ ...first, title: "Here" });
	await a.store.sync();
	await b.store.sync();
	expect(titles(b.store)).toEqual(["Here", "There"]);
});

test("a deleted entry can be brought back, or removed for good everywhere", async () => {
	const a = phone();
	const b = phone();
	write(a.store, titled("a", "One"));
	await a.store.sync();
	await b.store.sync();
	a.store.change("a", { deleted: Date.now() });
	expect(titles(a.store)).toEqual([]);
	expect(a.store.get().deleted).toHaveLength(1);
	await a.store.sync();
	a.store.change("a", { deleted: null });
	expect(titles(a.store)).toEqual(["One"]);
	await a.store.sync();
	a.store.remove("a");
	await a.store.sync();
	await b.store.sync();
	expect(server.entry("a")).toBeNull();
	expect([a, b].flatMap((one) => titles(one.store))).toEqual([]);
	expect(a.saved).toMatchObject({ entries: [], unsent: [] });
	expect(b.saved.entries).toEqual([]);
});

test("removed while it was on its way: it is gone from the server too", async () => {
	const a = phone();
	write(a.store, titled("a", "One"));
	a.during.push(() => a.store.remove("a"));
	await a.store.sync();
	await a.store.sync();
	expect(server.entries()).toEqual([]);
});

test("changed on one phone and removed on the other: the change stays", async () => {
	const a = phone();
	const b = phone();
	write(a.store, titled("a", "One"));
	await a.store.sync();
	await b.store.sync();
	write(a.store, titled("a", "Changed"));
	await a.store.sync();
	b.store.remove("a");
	await b.store.sync();
	expect(titles(b.store)).toEqual(["Changed"]);
	expect(server.entries()).toHaveLength(1);
});

test("an entry the server won't take stays on the phone and holds nothing up", async () => {
	const a = phone();
	write(a.store, anEntry("big", { doc: words("x".repeat(2_000_001)) }));
	write(a.store, { ...titled("odd", "Odd"), at: "yesterday" });
	write(a.store, titled("a", "One"));
	await a.store.sync();
	await a.store.sync();
	expect([...a.store.get().refused].sort()).toEqual(["big", "odd"]);
	expect(server.entries()).toHaveLength(1);
	expect(a.store.get().entries).toHaveLength(3);
	write(a.store, titled("odd", "Even"));
	await a.store.sync();
	expect([...a.store.get().refused]).toEqual(["big"]);
	expect(server.entries()).toHaveLength(2);
});

test("a full phone says so, keeps the text in memory and tries again", async () => {
	const a = phone();
	await a.store.sync();
	a.storage.works = false;
	write(a.store, titled("a", "One"));
	expect(await a.store.save()).toBe(false);
	expect(a.store.get().notSaved).toBe(true);
	expect(titles(a.store)).toEqual(["One"]);
	await a.store.sync();
	expect(server.entries()).toHaveLength(1); // the server has it anyway
	a.storage.works = true;
	expect(await a.store.save()).toBe(true);
	expect(a.store.get().notSaved).toBe(false);
	expect(a.saved.entries).toHaveLength(1);
});

test("more than fits in one request", async () => {
	const a = phone();
	for (let i = 0; i < 450; i++) write(a.store, titled(`e${i}`, `${i}`));
	await a.store.sync();
	expect(server.entries()).toHaveLength(450);
	const b = phone();
	await b.store.sync();
	expect(b.store.get().entries).toHaveLength(450);
});

test("a login that may not come in is told so", async () => {
	const store = createStore({
		disk: { load: async () => nothing(), write: async () => {} },
		send: () => Promise.reject(new Refusal(403)),
	});
	await store.sync();
	expect(store.get()).toMatchObject({ server: "closed", ready: true, fresh: true });
});

test("the newest first, and always in the same order", async () => {
	const a = phone();
	write(a.store, anEntry("b", { at: "2027-01-02T10:00" }));
	write(a.store, anEntry("c", { at: "2027-01-02T10:00" }));
	write(a.store, anEntry("a", { at: "2027-01-03T10:00" }));
	const ids = () => a.store.get().entries.map((entry) => entry.id);
	expect(ids()).toEqual(["a", "c", "b"]);
});
