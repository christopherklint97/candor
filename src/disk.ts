import { type IDBPDatabase, openDB } from "idb";
import type { Entry, Journal } from "../shared/entry.ts";
import type { Heard, Held } from "../shared/sync.ts";

/** A change the server hasn't confirmed yet. */
export type Unsent = {
	id: string;
	/** The revision it was made from. */
	base: number;
	/** What was sent without hearing whether it arrived. */
	doubt: Entry | null;
	/** The entry is to be removed for good. */
	gone?: boolean;
};
export type Saved = {
	entries: Held[];
	journals: Journal[];
	unsent: Unsent[];
	/** The ids of the journals the server hasn't confirmed yet. */
	unsentJournals: string[];
	heard: Heard | null;
};
/** What to write, all of it or nothing. */
export type Change = {
	entries?: Held[];
	gone?: string[];
	journals?: Journal[];
	unsent?: Unsent[];
	sent?: string[];
	unsentJournals?: string[];
	sentJournals?: string[];
	heard?: Heard | null;
};
export type Disk = {
	load(): Promise<Saved>;
	write(change: Change): Promise<void>;
};

/** A file on the phone. Bytes, since Safari sometimes loses a Blob it was given to keep. */
export type KeptFile = { type: string; bytes: ArrayBuffer };
export type FileDisk = {
	/** The names of the files here, and which of them the server doesn't have yet. */
	names(): Promise<{ here: string[]; unsent: string[] }>;
	read(name: string): Promise<KeptFile | undefined>;
	/** `unsent` is for what was made on this phone. */
	save(name: string, file: KeptFile, unsent: boolean): Promise<void>;
	sent(name: string, forget: boolean): Promise<void>;
	forget(names: string[]): Promise<void>;
};

const TABLES = ["entries", "journals", "unsent", "unsentJournals", "about"] as const;

/** Everything that is written, readable, on the phone in IndexedDB. */
export function openDisk(): Disk & { files: FileDisk } {
	let opening: Promise<IDBPDatabase> | undefined;
	const open = () => {
		opening ??= openDB("candor", 1, {
			upgrade(db) {
				db.createObjectStore("entries");
				db.createObjectStore("journals", { keyPath: "id" });
				db.createObjectStore("unsent", { keyPath: "id" });
				db.createObjectStore("unsentJournals");
				db.createObjectStore("about");
				db.createObjectStore("files");
				db.createObjectStore("unsentFiles");
			},
			// Safari sometimes closes it while the app sleeps. The next use opens it again.
			terminated() {
				opening = undefined;
			},
		});
		return opening;
	};
	/** After any failure the connection is let go, since Safari may keep a dead one. */
	async function use<T>(work: (db: IDBPDatabase) => Promise<T>): Promise<T> {
		const mine = open();
		try {
			return await work(await mine);
		} catch (error) {
			if (opening === mine) opening = undefined;
			void mine.then((db) => db.close()).catch(() => {});
			throw error;
		}
	}
	return {
		load: () =>
			use(async (db) => {
				const tx = db.transaction(TABLES);
				const [entries, journals, unsent, unsentJournals, heard] = await Promise.all([
					tx.objectStore("entries").getAll(),
					tx.objectStore("journals").getAll(),
					tx.objectStore("unsent").getAll(),
					tx.objectStore("unsentJournals").getAllKeys(),
					tx.objectStore("about").get("heard"),
				]);
				return {
					entries,
					journals,
					unsent,
					unsentJournals: unsentJournals.map(String),
					heard: heard ?? null,
				};
			}),
		write: (change) =>
			use(async (db) => {
				const tx = db.transaction(TABLES, "readwrite", { durability: "strict" });
				const table = (name: (typeof TABLES)[number]) => tx.objectStore(name);
				await Promise.all([
					...(change.gone ?? []).map((id) => table("entries").delete(id)),
					...(change.entries ?? []).map((held) => table("entries").put(held, held.entry.id)),
					...(change.journals ?? []).map((journal) => table("journals").put(journal)),
					...(change.sent ?? []).map((id) => table("unsent").delete(id)),
					...(change.unsent ?? []).map((unsent) => table("unsent").put(unsent)),
					...(change.sentJournals ?? []).map((id) => table("unsentJournals").delete(id)),
					...(change.unsentJournals ?? []).map((id) => table("unsentJournals").put(true, id)),
					...(change.heard === undefined ? [] : [table("about").put(change.heard, "heard")]),
					tx.done,
				]);
			}),
		files: {
			names: () =>
				use(async (db) => {
					const tx = db.transaction(["files", "unsentFiles"]);
					const [here, unsent] = await Promise.all([
						tx.objectStore("files").getAllKeys(),
						tx.objectStore("unsentFiles").getAllKeys(),
					]);
					return { here: here.map(String), unsent: unsent.map(String) };
				}),
			read: (name) => use((db) => db.get("files", name)),
			save: (name, file, unsent) =>
				use(async (db) => {
					const tx = db.transaction(["files", "unsentFiles"], "readwrite");
					await Promise.all([
						tx.objectStore("files").put(file, name),
						...(unsent ? [tx.objectStore("unsentFiles").put(true, name)] : []),
						tx.done,
					]);
				}),
			sent: (name, forget) =>
				use(async (db) => {
					const tx = db.transaction(["files", "unsentFiles"], "readwrite");
					await Promise.all([
						tx.objectStore("unsentFiles").delete(name),
						...(forget ? [tx.objectStore("files").delete(name)] : []),
						tx.done,
					]);
				}),
			forget: (names) =>
				use(async (db) => {
					const tx = db.transaction(["files", "unsentFiles"], "readwrite");
					await Promise.all([
						...names.flatMap((name) => [
							tx.objectStore("files").delete(name),
							tx.objectStore("unsentFiles").delete(name),
						]),
						tx.done,
					]);
				}),
		},
	};
}
