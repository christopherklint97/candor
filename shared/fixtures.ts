import type { Doc, Entry } from "./entry.ts";

/** For tests: a document with one paragraph for each text. */
export const words = (...texts: string[]): Doc => ({
	type: "doc",
	content: texts.map((text) => ({
		type: "paragraph",
		...(text ? { content: [{ type: "text", text }] } : {}),
	})),
});

/** For tests: a whole entry, with what matters to the test filled in. */
export const anEntry = (id: string, about: Partial<Entry> = {}): Entry => ({
	id,
	journal: "journal",
	title: "",
	doc: words(`About ${id}`),
	at: "2027-01-04T21:30",
	mood: null,
	place: "",
	starred: false,
	media: [],
	deleted: null,
	...about,
});
