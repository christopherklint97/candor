import { useSyncExternalStore } from "react";
import { getFile, putFile, sendSync } from "./api.ts";
import type { Change } from "./disk.ts";
import { openDisk } from "./disk.ts";
import { createFiles } from "./files.ts";
import { createStore } from "./store.ts";

/** The journal on this phone: its entries and its files. */
const disk = openDisk();
const windows = "BroadcastChannel" in window ? new BroadcastChannel("candor") : null;

export const files = createFiles({ disk: disk.files, put: putFile, get: getFile });
export const store = createStore({
	disk,
	send: sendSync,
	sendFiles: files.sendFor,
	alone: (work) =>
		// Two windows that send at the same time would both send the same.
		navigator.locks ? navigator.locks.request("candor-sync", work) : work(),
	tell: (change) => windows?.postMessage(change),
});
windows?.addEventListener("message", (event: MessageEvent<Change>) => store.hear(event.data));

export const useJournal = () => useSyncExternalStore(store.subscribe, store.get);

let busy = false;
/** Sends and gets what is new, then the big files and the little pictures. */
export async function catchUp() {
	await store.sync();
	if (busy || store.get().server !== "ok") return;
	busy = true;
	try {
		const { entries, deleted } = store.get();
		await files.sendRest([...entries, ...deleted]).catch(() => {});
		await files.getSmall(entries);
	} catch {
		// No network. The next time something happens it goes on.
	} finally {
		busy = false;
	}
}

let soon: ReturnType<typeof setTimeout> | undefined;
/** After a moment of quiet, so that not every word is sent alone. */
export function catchUpSoon() {
	clearTimeout(soon);
	soon = setTimeout(() => void catchUp(), 2500);
}

/** Tries until what the phone has can be read. An empty journal would look as if all was lost. */
export async function openJournal() {
	for (let wait = 300; !store.get().ready; wait = Math.min(2 * wait, 10_000)) {
		await store.load();
		if (!store.get().ready) await new Promise((done) => setTimeout(done, wait));
	}
	const { entries, deleted } = store.get();
	await files.tidy([...entries, ...deleted]).catch(() => {});
	await catchUp();
}
