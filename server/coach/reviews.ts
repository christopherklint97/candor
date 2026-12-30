import type { Message, Pattern, Proof, Review } from "../../shared/coach.ts";
import type { Entry } from "../../shared/entry.ts";
import {
	addDays,
	dayOf,
	type Known,
	newest,
	showEarlier,
	showEntry,
	showKnown,
	showTalk,
	words,
} from "./context.ts";
import { type Ask, AskError } from "./openrouter.ts";
import { ALL, WEEK } from "./prompt.ts";
import { checkProof } from "./proof.ts";

export type Period = { kind: Review["kind"]; from: string; to: string };

/** The Monday of the week the day is in. */
export const monday = (day: string) =>
	addDays(day, -((new Date(`${day}T12:00Z`).getUTCDay() + 6) % 7));

const lastWeek = (today: string): Period => {
	const from = addDays(monday(today), -7);
	return { kind: "week", from, to: addDays(from, 6) };
};
const lastMonth = (today: string): Period => {
	const to = addDays(`${today.slice(0, 7)}-01`, -1);
	return { kind: "month", from: `${to.slice(0, 7)}-01`, to };
};
export const thisMonth = (today: string): Period => ({
	kind: "month",
	from: `${today.slice(0, 7)}-01`,
	to: today,
});

/** Fewer entries than this say too little. */
const ENOUGH = { week: 2, month: 4 };

export const within = (entries: Entry[], { from, to }: Period) =>
	entries.filter((entry) => dayOf(entry) >= from && dayOf(entry) <= to && words(entry));

/** The last whole week and month, when they have enough entries and no review yet. */
export function due(today: string, entries: Entry[], reviews: Review[]): Period[] {
	return [lastWeek(today), lastMonth(today)].filter(
		(period) =>
			within(entries, period).length >= ENOUGH[period.kind] &&
			!reviews.some(
				({ kind, from, to }) => kind === period.kind && from === period.from && to >= period.to,
			),
	);
}

/** About 150,000 tokens: some years of writing. What is older is left to the monthly reviews. */
const ALL_SIZE = 600_000;
const WEEK_SIZE = 150_000;

type Material = { entries: Entry[]; messages: Message[]; known: Known };

/** The first whole JSON object in an answer. Hosts that keep nothing can't all be made to send only that. */
function readJson(text: string): Record<string, unknown> {
	const read = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
	if (typeof read?.text !== "string" || !read.text.trim()) throw new Error("no text");
	return read;
}

export type Written = { text: string; proof: Proof[]; patterns?: Pattern[] };

export async function writeWeek(
	ask: Ask,
	period: Period,
	{ entries, messages, known }: Material,
): Promise<{ written: Written; cost: number }> {
	const week = newest(within(entries, period), showEntry, WEEK_SIZE);
	const show = (entry: Entry, i: number) => {
		const talk = messages.filter((message) => message.entry === entry.id);
		return showEntry(entry, i + 1) + (talk.length ? `\n<said>\n${showTalk(talk)}\n</said>` : "");
	};
	const before = within(entries, {
		...period,
		from: addDays(period.from, -14),
		to: addDays(period.from, -1),
	});
	const text = `${showKnown(known)}

The two weeks before, only so that you can compare:
${showEarlier(before, messages, WEEK_SIZE) || "(nothing written)"}

The week to review, ${period.from} to ${period.to}:
${week.map(show).join("\n\n")}`;
	return askForJson(ask, WEEK, text, 8000, (read) => ({
		text: String(read.text).trim(),
		proof: checkProof(read.proof, week),
	}));
}

const MOST_PATTERNS = 6;

export async function writeAll(
	ask: Ask,
	period: Period,
	{ entries, known }: Material,
	newId: () => string,
): Promise<{ written: Written; cost: number }> {
	const read = newest(
		entries.filter((entry) => dayOf(entry) <= period.to && words(entry)),
		showEntry,
		ALL_SIZE,
	);
	// Short names: the model writes "p3" without a mistake, and a long random id not always.
	const named = new Map(known.patterns.map((pattern, i) => [`p${i + 1}`, pattern]));
	const shown = [...named].map(([id, pattern]) => ({ ...pattern, id }));
	const text = `${showKnown({ ...known, patterns: shown }, true)}

The journal:
${read.map((entry, i) => showEntry(entry, i + 1)).join("\n\n")}

The month to review is ${period.from} to ${period.to}.`;
	return askForJson(ask, ALL, text, 16_000, (answer) => {
		const found: Pattern[] = [];
		for (const item of Array.isArray(answer.patterns) ? answer.patterns : []) {
			const { id, text: claim, proof } = (item ?? {}) as Record<string, unknown>;
			const old = named.get(String(id));
			if (typeof claim !== "string" || !claim.trim() || old?.verdict === "wrong") continue;
			if (old && found.some((one) => one.id === old.id)) continue;
			const quotes = checkProof(proof, read);
			// Once is not a pattern.
			if (new Set(quotes.map((quote) => quote.entry)).size < 2) continue;
			found.push({
				id: old?.id ?? newId(),
				text: claim.trim(),
				proof: quotes,
				// Yes was said to the old words. They stay, and only the quotes are new.
				...(old?.verdict === "right" ? { text: old.text } : {}),
				verdict: old?.verdict ?? "none",
			});
		}
		const patterns = [
			...found.slice(0, MOST_PATTERNS),
			...known.patterns.filter(({ verdict }) => verdict === "wrong"),
		];
		return { text: String(answer.text).trim(), proof: checkProof(answer.proof, read), patterns };
	});
}

async function askForJson(
	ask: Ask,
	system: string,
	text: string,
	maxTokens: number,
	read: (answer: Record<string, unknown>) => Written,
) {
	let cost = 0;
	for (let left = 1; ; left--) {
		const answer = await ask({
			system,
			turns: [{ role: "user", text }],
			maxTokens,
			effort: "medium",
		}).catch((error) => {
			// The first try was paid for too.
			if (error instanceof AskError) throw new AskError(error.message, cost + error.cost);
			throw error;
		});
		cost += answer.cost;
		try {
			return { written: read(readJson(answer.text)), cost };
		} catch {
			// The error could hold the writer's words, so it goes no further.
			if (!left) throw new Unreadable(cost);
		}
	}
}

export class Unreadable extends Error {
	constructor(readonly cost: number) {
		super("The review could not be read");
	}
}
