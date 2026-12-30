import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

/**
 * Where the reader is: a tab, and the screens that lie on top of it. The top one is in the
 * address, so the phone's own way back works and a reload opens the same screens.
 */
export const TABS = ["", "insights", "settings"];
type Place = { stack: string[]; pushed: number };
export type Shown = {
	tab: string;
	screens: string[];
	/** The screen that is sliding away. Only after our own back button: the phone's swipe has shown
	 * its own animation already. */
	leaving: string | null;
};

const LEAVE = 320;
const listeners = new Set<() => void>();
/** What had the focus on each screen when another one came on top of it. */
const focused: (Element | null)[] = [];
let place = read();
let closing = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let shown: Shown = look(null);

function read(): Place {
	const kept = history.state as Partial<Place> | null;
	const top = location.hash.slice(1);
	if (Array.isArray(kept?.stack) && (kept.stack.at(-1) ?? "") === top)
		return { stack: kept.stack, pushed: kept.pushed ?? 0 };
	return { stack: TABS.includes(top) ? [top] : ["", top], pushed: 0 };
}
function look(leaving: string | null): Shown {
	const [tab = "", ...screens] = place.stack;
	return { tab, screens, leaving };
}
function moved(leaving: string | null = null) {
	clearTimeout(timer);
	if (leaving !== null) timer = setTimeout(() => moved(), LEAVE);
	shown = look(leaving);
	for (const listener of listeners) listener();
}
const address = () => `#${place.stack.at(-1) ?? ""}`;

/**
 * Opens a screen on top. It is drawn before this returns: the iPhone shows its keyboard only when
 * a text field gets the focus during the tap itself.
 */
export function go(to: string) {
	focused[place.stack.length] = document.activeElement;
	place = { stack: [...place.stack, to], pushed: place.pushed + 1 };
	history.pushState(place, "", address());
	flushSync(() => moved());
}
/** Another screen in the place of the top one. */
export function swap(to: string) {
	place = { ...place, stack: [...place.stack.slice(0, -1), to] };
	history.replaceState(place, "", address());
	moved();
}
export function goTab(tab: string) {
	place = { stack: [tab], pushed: place.pushed };
	history.replaceState(place, "", address());
	moved();
}
/** Closes the top screens. */
export function back(count = 1) {
	const closes = Math.min(count, place.stack.length - 1);
	if (!closes || closing) return;
	if (place.pushed >= closes) {
		closing = true;
		history.go(-closes);
		return;
	}
	const leaving = place.stack.at(-1) ?? null;
	place = { stack: place.stack.slice(0, -closes), pushed: 0 };
	history.replaceState(place, "", address());
	moved(leaving);
}
window.addEventListener("popstate", () => {
	const top = place.stack.at(-1) ?? null;
	const deep = place.stack.length;
	place = read();
	const ours = closing && place.stack.length < deep;
	closing = false;
	moved(ours ? top : null);
});
history.replaceState(place, "", address());

/** What to give the focus back to when the screen at this depth is on top again. */
export const lastFocused = (depth: number) => focused[depth] ?? null;

export const useShown = () =>
	useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		() => shown,
	);
