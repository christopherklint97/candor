import { expect, test } from "bun:test";
import { dayFrom, dayNumber, momentOf, streaks, weekday, weekNumber } from "./days.ts";

const on = (...days: string[]) => days.map((day) => ({ at: `${day}T23:30` }));
/** Every day from the first to the last. */
const each = (from: string, to: string) =>
	on(
		...Array.from({ length: dayNumber(to) - dayNumber(from) + 1 }, (_, i) =>
			dayFrom(dayNumber(from) + i),
		),
	);

test("nothing written", () => {
	expect(streaks([], "2027-01-04")).toEqual({
		days: 0,
		weeks: 0,
		longestDays: 0,
		longestWeeks: 0,
		thisYear: 0,
	});
});

test("a day without an entry breaks it, but today isn't over yet", () => {
	const entries = on("2027-01-01", "2027-01-02", "2027-01-03", "2027-01-03");
	expect(streaks(entries, "2027-01-03").days).toBe(3);
	expect(streaks(entries, "2027-01-04").days).toBe(3);
	expect(streaks(entries, "2027-01-05")).toMatchObject({ days: 0, longestDays: 3 });
});

test("over the days when the clock changes", () => {
	// Europe 2027-03-28 and 2027-10-31, America 2027-03-14 and 2027-11-07.
	expect(streaks(each("2027-03-10", "2027-04-02"), "2027-04-02").days).toBe(24);
	expect(streaks(each("2027-10-28", "2027-11-09"), "2027-11-10").days).toBe(13);
	expect(streaks(each("2027-01-01", "2027-12-31"), "2027-12-31")).toMatchObject({
		days: 365,
		weeks: 53,
	});
});

test("over the end of a year, and of a year with 53 weeks", () => {
	const entries = each("2026-12-27", "2027-01-04");
	expect(streaks(entries, "2027-01-04")).toMatchObject({ days: 9, weeks: 3, thisYear: 4 });
	// Thursday 31 December 2026 and Friday 1 January 2027 are in the same week.
	expect(weekNumber("2026-12-31")).toBe(weekNumber("2027-01-01"));
	expect(weekNumber("2027-01-03") + 1).toBe(weekNumber("2027-01-04"));
	expect(streaks(each("2028-02-27", "2028-03-01"), "2028-03-01").days).toBe(4);
});

test("weeks run from Monday to Sunday, and this one isn't over yet", () => {
	const entries = on("2027-01-04", "2027-01-17"); // a Monday and the Sunday of the week after
	expect(weekday("2027-01-04")).toBe(0);
	expect(weekday("2027-01-17")).toBe(6);
	expect(streaks(entries, "2027-01-17").weeks).toBe(2);
	expect(streaks(entries, "2027-01-24").weeks).toBe(2);
	expect(streaks(entries, "2027-01-25").weeks).toBe(0);
});

test("a day that is still to come doesn't count", () => {
	expect(streaks(on("2027-01-04", "2027-01-05"), "2027-01-04")).toMatchObject({
		days: 1,
		longestDays: 1,
		thisYear: 1,
	});
});

test("a moment is what the clock on the wall says", () => {
	expect(momentOf(new Date(2027, 0, 4, 7, 5))).toBe("2027-01-04T07:05");
	expect(momentOf(new Date(2027, 2, 28, 23, 59))).toBe("2027-03-28T23:59");
});
