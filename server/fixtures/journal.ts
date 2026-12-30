/** A made-up person's journal, for tests and for trying the coach. Nobody here is real. */
import { Database } from "bun:sqlite";
import type { Entry, Mood } from "../../shared/entry.ts";
import { COACH_TABLES, type Journal } from "../coach/store.ts";

export const entry = (at: string, text: string, rest: Partial<Entry> = {}): Entry => ({
	id: `e-${at.replace(/\D/g, "")}`,
	journal: "main",
	title: "",
	doc: {
		type: "doc",
		content: text
			.split("\n")
			.map((line) => ({ type: "paragraph", content: line ? [{ type: "text", text: line }] : [] })),
	},
	at,
	mood: null,
	place: "",
	starred: false,
	media: [],
	deleted: null,
	...rest,
});

/** The coach's tables in memory, beside entries that are only a list. */
export function fakeJournal(entries: Entry[]): Journal {
	const db = new Database(":memory:", { strict: true });
	db.run("pragma foreign_keys = on");
	db.run("create table entries (id text primary key) strict");
	for (const { id } of entries) db.query("insert into entries values (?)").run(id);
	db.run(COACH_TABLES);
	return {
		db,
		seal: {
			seal: (_, __, text) => new TextEncoder().encode(text),
			open: (_, __, bytes) => new TextDecoder().decode(bytes),
		},
		entries: (from = "0000-01-01", to = "9999-12-31") =>
			entries.filter(({ at }) => at.slice(0, 10) >= from && at.slice(0, 10) <= to),
	};
}

export const GOALS =
	"Finish the first draft of my novel by the end of March. Be patient with Mika. Stop living in my phone.";

const lines: [string, Mood | null, string][] = [
	[
		"2026-10-05T21:40",
		1,
		"Starting this journal. I'm going to finish the novel by the end of March. 500 words a day, how hard can it be. Told Mika about it and she smiled in that way.",
	],
	[
		"2026-10-07T23:50",
		-1,
		"No lunch again, three meetings in a row. Snapped at Mika about the dishwasher when I got home. Then lay on the sofa with my phone until now. No writing.",
	],
	[
		"2026-10-10T10:15",
		2,
		"Wrote 700 words before breakfast, with the phone in the hall. It just came. I like the scene on the ferry a lot.",
	],
	[
		"2026-10-13T22:30",
		0,
		"Looked at writing software all evening. The new one has a corkboard and you can move scenes around. Set it all up. Feels like real progress.",
	],
	[
		"2026-10-16T23:35",
		-2,
		"Terrible evening. Skipped lunch to finish the report, came home shaky and shouted at Mika for asking what's for dinner. She went to her sister's. Scrolled until my eyes hurt.",
	],
	[
		"2026-10-17T18:00",
		1,
		"Rang Jonas and walked round the lake with him. Said out loud that I was unfair to Mika. Went home and apologised without a 'but'. We cooked together. Good evening.",
	],
	[
		"2026-10-21T21:10",
		0,
		"Made a character spreadsheet. Eye colours, birthdays, everything. No new words but this will pay off.",
	],
	[
		"2026-10-25T09:50",
		2,
		"Sunday, phone in the hall again. 900 words before the others were up. Why don't I do this every day?",
	],
	[
		"2026-10-29T23:20",
		-1,
		"Work is mad. Ate a biscuit for lunch. Mika asked if I'd called the plumber and I said something nasty. She's too sensitive though. Phone until late.",
	],
	[
		"2026-11-02T20:30",
		0,
		"Read a book about how to write books. Took twelve pages of notes. The author says routine is everything. Will start a routine in the new year when things calm down.",
	],
	[
		"2026-11-06T22:00",
		-1,
		"My boss didn't say hello in the corridor. He must be planning to take me off the project. I've been useless this autumn, everybody can see it.",
	],
	[
		"2026-11-08T17:40",
		1,
		"Felt low so I rang Jonas. We fixed his bike for two hours. Boss thing feels smaller now. He was probably just late for something.",
	],
	[
		"2026-11-12T21:00",
		1,
		"Boss asked me to lead the spring project. So much for being taken off it. Had a proper lunch too, with Sara from finance.",
	],
	[
		"2026-11-15T09:30",
		2,
		"Phone in the hall, 800 words. Mika read the ferry scene and cried in the good way.",
	],
	[
		"2026-11-19T23:55",
		-2,
		"No lunch, deadline. Came home and Mika had moved my papers. I yelled. She said 'you're not kind when you're hungry' and I hated that she was right. Phone, phone, phone.",
	],
	[
		"2026-11-24T22:15",
		0,
		"Redid the outline from scratch with a new method, three acts and forty cards. Didn't write any text this week but the foundation is getting really strong.",
	],
	[
		"2026-11-28T12:20",
		1,
		"Long walk with Jonas. Told him the novel is going well. He asked how many pages. I said it's more about structure right now.",
	],
];

export const JOURNAL = lines.map(([at, mood, text]) => entry(at, text, { mood }));
