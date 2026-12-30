import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
/** What couldn't be saved, as in private browsing: it lasts until the app is closed. */
const unsaved = new Map<string, string>();

export function readSetting(name: string): string | null {
	const kept = unsaved.get(name);
	if (kept !== undefined) return kept;
	try {
		return localStorage.getItem(name);
	} catch {
		return null;
	}
}
export function writeSetting(name: string, value: string | null) {
	try {
		if (value === null) localStorage.removeItem(name);
		else localStorage.setItem(name, value);
		unsaved.delete(name);
	} catch {
		unsaved.set(name, value ?? "");
	}
	for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => void listeners.delete(listener);
};

/** A choice that stays on this phone. With `options` null it can be anything. */
export function useChoice<T extends string>(name: string, options: readonly T[] | null, usual: T) {
	const kept = useSyncExternalStore(subscribe, () => readSetting(name));
	const known = kept !== null && (!options || options.includes(kept as T));
	return [known ? (kept as T) : usual, (value: T) => writeSetting(name, value)] as const;
}
