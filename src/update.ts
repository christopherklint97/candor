import type { Store } from "./store.ts";

/**
 * Keeps the page's own files on the phone, so that it opens without a network, and looks for a new
 * version each time the app comes to the front. The new one starts only on a tab and with
 * everything saved, so it never closes an entry that is open.
 */
export function keepUpToDate(store: Store) {
	const workers = navigator.serviceWorker;
	if (!workers) return;
	let running = workers.controller;
	let outdated = false;

	const onTab = () =>
		!location.hash.includes("/") &&
		document.visibilityState === "visible" &&
		!document.querySelector("dialog[open]");
	async function renew() {
		if (outdated && onTab() && (await store.save()) && onTab()) location.reload();
	}
	workers.addEventListener("controllerchange", () => {
		// The first one ever only keeps what is on the screen already.
		if (running) outdated = true;
		running = workers.controller;
		void renew();
	});
	window.addEventListener("popstate", renew);
	document.addEventListener("visibilitychange", async () => {
		if (document.visibilityState !== "visible") return;
		void renew();
		const registration = await workers.getRegistration();
		await registration?.update().catch(() => {});
	});
	void workers.register("/sw.js").catch(() => {});
}
