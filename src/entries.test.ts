import { expect, test } from "bun:test";
import { anEntry, words } from "../shared/fixtures.ts";
import { around, isEmpty, search } from "./entries.ts";

const walk = anEntry("walk", {
	doc: words("A long walk", "to the café by the sea"),
	place: "Harbour",
});
const work = anEntry("work", { title: "Hard day", starred: true });
const ids = (query: string, ...filters: Parameters<typeof search>[2]) =>
	search([walk, work], query, filters).map((entry) => entry.id);

test("every word has to be there, in the title, the text or the place", () => {
	expect(ids("")).toEqual(["walk", "work"]);
	expect(ids("CAFE walk")).toEqual(["walk"]);
	expect(ids("café hard")).toEqual([]);
	expect(ids("harbour")).toEqual(["walk"]);
	expect(ids("hard")).toEqual(["work"]);
	expect(ids("", "starred")).toEqual(["work"]);
	expect(ids("", "photo")).toEqual([]);
});

test("the piece that is shown has the word in it", () => {
	const long = anEntry("long", {
		doc: words(`${"blah ".repeat(100)}lantern ${"end ".repeat(200)}`),
	});
	expect(around(long, "lantern")).toStartWith("…");
	expect(around(long, "lantern").slice(0, 80)).toContain("lantern");
	expect(around(long, "Hard").length).toBe(400);
});

test("an entry with nothing in it is empty", () => {
	const nothing = { doc: words("", " ") };
	expect(isEmpty(anEntry("a", nothing))).toBe(true);
	expect(isEmpty(anEntry("a", { ...nothing, mood: 0 }))).toBe(false);
	expect(isEmpty(anEntry("a"))).toBe(false);
});
