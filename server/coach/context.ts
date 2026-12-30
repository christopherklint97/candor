import type { Message, Pattern, Review } from "../../shared/coach.ts";
import { type Entry, plainText } from "../../shared/entry.ts";

/** What the coach may see of the writer besides the entry itself. */
export type Known = { goals: string; patterns: Pattern[]; reviews: Review[] };

const MOODS = ["very unpleasant", "unpleasant", "slightly unpleasant", "neutral"];
const PLEASANT = ["slightly pleasant", "pleasant", "very pleasant"];
const mood = (entry: Entry) =>
	entry.mood === null ? "" : `, mood: ${[...MOODS, ...PLEASANT][entry.mood + 3]}`;

export const words = (entry: Entry) =>
	[entry.title, plainText(entry.doc)].filter(Boolean).join("\n");
export const dayOf = (entry: Entry) => entry.at.slice(0, 10);

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const weekday = (day: string) => WEEKDAYS[new Date(`${day}T12:00Z`).getUTCDay()];

export const addDays = (day: string, days: number) =>
	new Date(Date.parse(`${day}T12:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export function showEntry(entry: Entry, number?: number): string {
	const day = dayOf(entry);
	const head = `${weekday(day)} ${day} ${entry.at.slice(11, 16)}${mood(entry)}`;
	return `<entry${number ? ` n="${number}"` : ""} written="${head}">\n${words(entry)}\n</entry>`;
}

/** The newest that fit in `size` characters, oldest first. */
export function newest<T>(items: T[], show: (item: T) => string, size: number): T[] {
	let left = size;
	let from = items.length;
	while (from > 0) {
		left -= show(items[from - 1] as T).length;
		if (left < 0) break;
		from--;
	}
	return items.slice(from);
}

export function showKnown({ goals, patterns, reviews }: Known, wrongToo = false): string {
	const parts = [
		`Who they want to become, in their words:\n${goals.trim() || "(They haven't written this yet.)"}`,
	];
	const kept = patterns.filter(({ verdict }) => wrongToo || verdict !== "wrong");
	if (kept.length) {
		const said = { none: "", right: " (they agree)", wrong: " (they say this is WRONG)" };
		const lines = kept.map(
			({ id, text, verdict }) => `- ${wrongToo ? `${id}: ` : ""}${text}${said[verdict]}`,
		);
		parts.push(`Patterns you found earlier:\n${lines.join("\n")}`);
	}
	for (const [kind, count] of [
		["month", 6],
		["week", 3],
	] as const)
		for (const review of reviews.filter((one) => one.kind === kind).slice(-count))
			parts.push(`Your review of the ${kind} ${review.from} to ${review.to}:\n${review.text}`);
	return parts.join("\n\n");
}

export const showTalk = (messages: Message[]) =>
	messages.map(({ from, text }) => `${from === "me" ? "They" : "You"}: ${text}`).join("\n");

/** Earlier entries with what was said about them. */
export function showEarlier(entries: Entry[], messages: Message[], size: number): string {
	const show = (entry: Entry) => {
		const talk = messages.filter((message) => message.entry === entry.id);
		return showEntry(entry) + (talk.length ? `\n<said>\n${showTalk(talk)}\n</said>` : "");
	};
	return newest(entries, show, size).map(show).join("\n\n");
}
