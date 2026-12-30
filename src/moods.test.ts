import { expect, test } from "bun:test";
import type { Mood } from "../shared/entry.ts";
import { anEntry } from "../shared/fixtures.ts";
import { moodsOver } from "./moods.ts";

const felt = (day: string, mood: Mood | null) => anEntry(day, { at: `${day}T12:00`, mood });

test("the average of each day, without the days and entries that have none", () => {
	const entries = [
		felt("2027-01-04", 3),
		felt("2027-01-04", 1),
		felt("2027-01-03", null),
		felt("2027-01-02", -2),
		felt("2026-12-01", -3),
		felt("2027-01-05", 3), // still to come
	];
	expect(moodsOver(entries, "2027-01-04", 30, 1)).toEqual([
		{ day: "2027-01-02", at: 27, mood: -2, count: 1 },
		{ day: "2027-01-04", at: 29, mood: 2, count: 2 },
	]);
});

test("by the week, with today in the last one", () => {
	const entries = [felt("2027-01-04", 2), felt("2026-12-29", 0), felt("2026-12-28", -1)];
	expect(moodsOver(entries, "2027-01-04", 364, 7)).toEqual([
		{ day: "2026-12-22", at: 350, mood: -1, count: 1 },
		{ day: "2026-12-29", at: 357, mood: 1, count: 2 },
	]);
});
