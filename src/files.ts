import type { Entry, Media } from "../shared/entry.ts";
import type { FileDisk, KeptFile } from "./disk.ts";

export type Files = ReturnType<typeof createFiles>;
/** "no" when the server won't take it. Without a network it throws. */
type Put = (name: string, file: KeptFile) => Promise<"ok" | "no">;
/** Null when the server doesn't have it. Without a network it throws. */
type Get = (name: string) => Promise<KeptFile | null>;

export const smallOf = (id: string) => `${id}/small`;
export const addressOf = (name: string) => `/api/media/${name}`;

/** So many files that aren't on the screen stay ready to be shown again. */
const READY = 60;

/**
 * The photos, sound and video on this phone. What was made here stays whole until the server has
 * it. The little pictures of all entries stay for good, so the journal looks the same offline.
 */
export function createFiles({ disk, put, get }: { disk: FileDisk; put: Put; get: Get }) {
	const here = new Set<string>();
	const unsent = new Set<string>();
	/** Not on the server either, so not asked for again until the app is opened again. */
	const missing = new Set<string>();
	const urls = new Map<string, { url: string; users: number }>();
	const listeners = new Set<() => void>();
	let version = 0;
	let loading: Promise<void> | null = null;

	function changed() {
		version++;
		for (const listener of listeners) listener();
	}
	function load(): Promise<void> {
		loading ??= disk.names().then(
			(names) => {
				for (const name of names.here) here.add(name);
				for (const name of names.unsent) unsent.add(name);
				changed();
			},
			(error) => {
				loading = null;
				throw error;
			},
		);
		return loading;
	}
	async function send(name: string) {
		const file = await disk.read(name);
		// The server won't take it, or the phone lost it: trying again changes nothing.
		if (file && (await put(name, file)) === "no") {
			unsent.delete(name);
			changed();
			return;
		}
		// The little picture stays. The whole one is on the server now.
		const forget = !name.endsWith("/small");
		await disk.sent(name, forget && Boolean(file));
		unsent.delete(name);
		if (forget) here.delete(name);
		changed();
	}
	const namesOf = ({ id, kind }: Media) => (kind === "sound" ? [id] : [id, smallOf(id)]);

	return {
		load,
		get: () => version,
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		isHere: (name: string) => here.has(name),
		isUnsent: (name: string) => unsent.has(name),
		/** Saves what was made on this phone. */
		async add(name: string, blob: Blob, type: string) {
			await disk.save(name, { type, bytes: await blob.arrayBuffer() }, true);
			here.add(name);
			unsent.add(name);
			changed();
		},
		/** The files of these entries that go before the entries: all but video, which can take long. */
		async sendFor(entries: Entry[]) {
			await load();
			for (const media of entries.flatMap((entry) => entry.media))
				for (const name of namesOf(media))
					if (unsent.has(name) && (media.kind !== "video" || name !== media.id)) await send(name);
		},
		/** Everything else that an entry uses. */
		async sendRest(entries: Entry[]) {
			await load();
			let failed: unknown = null;
			for (const name of entries.flatMap((entry) => entry.media).flatMap(namesOf)) {
				if (!unsent.has(name)) continue;
				// One that fails doesn't hold up the others.
				await send(name).catch((error) => {
					failed = error;
				});
			}
			if (failed) throw failed;
		},
		/** Gets the little pictures that aren't on this phone. */
		async getSmall(entries: Entry[]) {
			await load();
			for (const { id, kind } of entries.flatMap((entry) => entry.media)) {
				const name = smallOf(id);
				if (kind === "sound" || here.has(name) || missing.has(name)) continue;
				const file = await get(name);
				if (!file) {
					missing.add(name);
					continue;
				}
				await disk.save(name, file, false);
				here.add(name);
			}
		},
		/** Clears what no entry on this phone uses. Only right after the app opened. */
		async tidy(entries: Entry[]) {
			await load();
			const used = new Set(entries.flatMap((entry) => entry.media).flatMap(namesOf));
			const loose = [...here].filter((name) => !used.has(name));
			if (!loose.length) return;
			await disk.forget(loose);
			for (const name of loose) {
				here.delete(name);
				unsent.delete(name);
			}
		},
		/** An address for a file on this phone. Each one that is taken must be let go. */
		async take(name: string): Promise<string | null> {
			const ready = urls.get(name);
			if (ready) {
				ready.users++;
				return ready.url;
			}
			const file = await disk.read(name).catch(() => undefined);
			if (!file) return null;
			const other = urls.get(name);
			if (other) {
				other.users++;
				return other.url;
			}
			const url = URL.createObjectURL(new Blob([file.bytes], { type: file.type }));
			urls.set(name, { url, users: 1 });
			return url;
		},
		letGo(name: string) {
			const one = urls.get(name);
			if (!one) return;
			one.users--;
			const idle = [...urls].filter(([, one]) => one.users < 1);
			for (const [name, { url }] of idle.slice(0, Math.max(0, idle.length - READY))) {
				URL.revokeObjectURL(url);
				urls.delete(name);
			}
		},
		/** The address if it is ready now, so that a picture that was on the screen never blinks. */
		ready: (name: string) => urls.get(name)?.url ?? null,
	};
}
