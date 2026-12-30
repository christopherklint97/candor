import type { Entry, Journal } from "../shared/entry.ts";
import { plainText } from "../shared/entry.ts";

/** The words of an entry, worked out once for each version of it. */
const texts = new WeakMap<Entry, string>();
export function textOf(entry: Entry): string {
	let text = texts.get(entry);
	if (text === undefined) {
		text = plainText(entry.doc);
		texts.set(entry, text);
	}
	return text;
}
export const isEmpty = (entry: Entry) =>
	!entry.title.trim() &&
	!textOf(entry) &&
	!entry.media.length &&
	entry.mood === null &&
	!entry.place.trim();

/** The journal of an entry. One that was removed on another phone falls back to the first. */
export const journalOf = (entry: Entry, journals: Journal[]) =>
	journals.find((journal) => journal.id === entry.journal) ?? journals[0];

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const folded = new WeakMap<Entry, string>();
export type Filter = "photo" | "video" | "sound" | "starred";
/** The entries with every word of `query` somewhere in them, whatever the accents and capitals. */
export function search(entries: Entry[], query: string, filters: Filter[]): Entry[] {
	const words = fold(query).split(/\s+/).filter(Boolean);
	return entries.filter((entry) => {
		for (const filter of filters) {
			const has =
				filter === "starred" ? entry.starred : entry.media.some((media) => media.kind === filter);
			if (!has) return false;
		}
		let text = folded.get(entry);
		if (text === undefined) {
			text = fold(`${entry.title}\n${entry.place}\n${textOf(entry)}`);
			folded.set(entry, text);
		}
		return words.every((word) => text.includes(word));
	});
}

/** A piece of the text around the first word that was found, for a list. */
export function around(entry: Entry, query: string): string {
	const text = textOf(entry);
	const words = query.split(/\s+/).filter(Boolean);
	const lower = text.toLowerCase();
	const found = words.map((word) => lower.indexOf(word.toLowerCase())).filter((at) => at >= 0);
	const first = Math.min(...found);
	if (!found.length || first < 90) return text.slice(0, 400);
	const start = text.indexOf(" ", first - 60);
	return `…${text.slice(start, start + 400)}`;
}
