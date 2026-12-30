import type { Proof } from "../../shared/coach.ts";
import type { Entry } from "../../shared/entry.ts";
import { dayOf, words } from "./context.ts";

/** The same words, whatever kind of quotation marks, dashes and spaces they were written with. */
const plain = (text: string) =>
	text
		.normalize("NFKC")
		.replace(/[\u2018\u2019\u201b]/g, "'")
		.replace(/[\u201c\u201d\u201e\u00ab\u00bb]/g, '"')
		.replace(/[\u2010-\u2015]/g, "-")
		.replace(/\s+/g, " ")
		.trim()
		.toLowerCase();

const MIN = 8;
const MAX = 300;

export const isIn = (entry: Entry, quote: string) => {
	const wanted = plain(quote);
	return wanted.length >= MIN && wanted.length <= MAX && plain(words(entry)).includes(wanted);
};

/** Only the quotes that are really there, one of each. `n` counts from 1 in the entries shown. */
export function checkProof(proof: unknown, shown: Entry[]): Proof[] {
	if (!Array.isArray(proof)) return [];
	const kept = new Map<string, Proof>();
	for (const item of proof) {
		const { n, quote } = (item ?? {}) as { n?: unknown; quote?: unknown };
		if (typeof quote !== "string") continue;
		// The words count more than the number: a quote with the wrong number is still found.
		const numbered = shown[Number(n) - 1];
		const entry =
			numbered && isIn(numbered, quote) ? numbered : shown.find((one) => isIn(one, quote));
		if (entry)
			kept.set(`${entry.id} ${plain(quote)}`, {
				entry: entry.id,
				day: dayOf(entry),
				quote: quote.trim(),
			});
	}
	return [...kept.values()];
}
