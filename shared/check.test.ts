import { expect, test } from "bun:test";
import { isMoment, readDoc, readEntry, readJournal } from "./check.ts";
import type { Doc } from "./entry.ts";
import { anEntry, words } from "./fixtures.ts";

test("everything the writer can make is taken", () => {
	const text = (value: string, ...marks: string[]) => ({
		type: "text",
		text: value,
		...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}),
	});
	const p = (...content: Doc[]): Doc => ({ type: "paragraph", content });
	const doc: Doc = {
		type: "doc",
		content: [
			{ type: "heading", attrs: { level: 2 }, content: [text("A day")] },
			p(text("so "), text("good", "bold", "italic"), { type: "hardBreak" }, text("!", "underline")),
			{ type: "bulletList", content: [{ type: "listItem", content: [p(text("one", "strike"))] }] },
			{
				type: "orderedList",
				attrs: { start: 3 },
				content: [{ type: "listItem", content: [p(text("three"))] }],
			},
			{ type: "blockquote", content: [p(text("said"))] },
			{ type: "paragraph" },
		],
	};
	expect(readDoc(doc)).toEqual(doc);
});

test("the same text is the same bytes, whatever order it came in", () => {
	const marks = (...types: string[]) => ({
		type: "doc",
		content: [
			{
				type: "paragraph",
				content: [{ marks: types.map((type) => ({ type })), text: "a", type: "text" }],
			},
		],
	});
	expect(JSON.stringify(readDoc(marks("italic", "bold")))).toBe(
		JSON.stringify(readDoc(marks("bold", "italic"))),
	);
	const list = { type: "doc", content: [{ type: "orderedList", attrs: { type: null, start: 1 } }] };
	expect(readDoc(list)?.content?.[0]?.attrs).toEqual({ start: 1 });
});

test("a document with anything else in it is refused", () => {
	const inside = (node: unknown) => readDoc({ type: "doc", content: [node] });
	const marked = (mark: unknown) =>
		inside({ type: "paragraph", content: [{ type: "text", text: "a", marks: [mark] }] });
	expect(inside({ type: "image", attrs: { src: "https://example.com/x.png" } })).toBeNull();
	expect(marked({ type: "link", attrs: { href: "javascript:alert(1)" } })).toBeNull();
	expect(marked(null)).toBeNull();
	expect(inside({ type: "text", text: "loose" })).toBeNull();
	expect(inside({ type: "heading", attrs: { level: 9 } })).toBeNull();
	expect(inside({ type: "paragraph", content: [{ type: "text", text: 5 }] })).toBeNull();
	expect(inside({ type: "paragraph", content: "a" })).toBeNull();
	expect(inside({ type: "listItem" })).toBeNull();
	expect(readDoc({ type: "paragraph" })).toBeNull();
	for (const bad of [null, "doc", [], {}, { type: "__proto__" }]) expect(readDoc(bad)).toBeNull();
});

test("a document that is too deep or has too many parts is refused", () => {
	const deep = (levels: number) => {
		let node: Doc = { type: "paragraph" };
		for (let i = 0; i < levels; i++) node = { type: "blockquote", content: [node] };
		return { type: "doc", content: [node] };
	};
	expect(readDoc(deep(30))).not.toBeNull();
	expect(readDoc(deep(50))).toBeNull();
	expect(readDoc(words(...Array(50_000).fill("")))).toBeNull();
});

test("an entry that is wrong or too big is refused", () => {
	const entry = anEntry("a", {
		mood: -2,
		media: [{ id: "p", kind: "photo", type: "image/jpeg", width: 4, height: 3 }],
	});
	expect(readEntry(entry)).toEqual(entry);
	expect(readEntry({ ...entry, extra: 1 })).toEqual(entry);
	const wrong = [
		{ id: "../a" },
		{ id: "" },
		{ at: "2027-02-30T10:00" },
		{ at: "2027-01-04" },
		{ mood: 4 },
		{ mood: 0.5 },
		{ title: "x".repeat(501) },
		{ starred: "yes" },
		{ deleted: "now" },
		{ media: [{ id: "p", kind: "photo", type: "text/html" }] },
		{ media: [{ id: "../p", kind: "photo", type: "image/jpeg" }] },
		{ doc: words("x".repeat(2_000_000)) },
	];
	for (const change of wrong) expect(readEntry({ ...entry, ...change })).toBeNull();
	expect(readEntry(null)).toBeNull();
});

test("moments and journals", () => {
	expect(isMoment("2028-02-29T00:00")).toBe(true);
	expect(isMoment("2027-02-29T00:00")).toBe(false);
	expect(isMoment("2027-01-01T24:00")).toBe(false);
	const journal = { id: "a", name: "Work", colour: "clay", order: 1, removed: false };
	expect(readJournal(journal)).toEqual(journal);
	expect(readJournal({ ...journal, name: 1 })).toBeNull();
});

test("a strange number at the start of a list is no reason to refuse the words", () => {
	const list = (start: unknown) =>
		readDoc({ type: "doc", content: [{ type: "orderedList", attrs: { start } }] })?.content?.[0]
			?.attrs?.start;
	expect([20261230, 46701234567, -1, 1.5, "7", "x", 1e300].map(list)).toEqual([
		20261230,
		46701234567,
		0,
		1,
		7,
		0,
		Number.MAX_SAFE_INTEGER,
	]);
});
