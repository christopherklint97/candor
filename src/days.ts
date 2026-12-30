import type { Entry } from "../shared/entry.ts";

/** Days are text (2027-01-04) and moments too (2027-01-04T21:30), so no time zone moves them. */
const DAY = 86_400_000;
const two = (number: number) => String(number).padStart(2, "0");

/** The day and time on this phone's clock. */
export function momentOf(date: Date): string {
	const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
	return `${day}T${two(date.getHours())}:${two(date.getMinutes())}`;
}
export const now = () => momentOf(new Date());
export const today = () => now().slice(0, 10);
export const dayOf = (moment: string) => moment.slice(0, 10);

/** Days since 1970. Counted in UTC, where every day has 24 hours. */
export const dayNumber = (day: string) => Date.parse(`${day}T00:00Z`) / DAY;
export const dayFrom = (number: number) => new Date(number * DAY).toISOString().slice(0, 10);
/** Weeks since 1970, from Monday to Sunday. 1970-01-01 was a Thursday. */
export const weekNumber = (day: string) => Math.floor((dayNumber(day) + 3) / 7);
/** Monday is 0. */
export const weekday = (day: string) => (dayNumber(day) + 3) % 7;

type Look = "day" | "short" | "shortYear" | "month" | "monthYear" | "time" | "full";
const LOOKS: { [look in Look]: Intl.DateTimeFormatOptions } = {
	day: { weekday: "long", day: "numeric", month: "long" },
	short: { weekday: "short", day: "numeric", month: "short" },
	shortYear: { day: "numeric", month: "short", year: "numeric" },
	full: { weekday: "long", day: "numeric", month: "long", year: "numeric" },
	month: { month: "long" },
	monthYear: { month: "long", year: "numeric" },
	time: { hour: "numeric", minute: "2-digit" },
};
const formats = new Map<Look, Intl.DateTimeFormat>();

/** The app is in English, but the order of day and month and the clock are the phone's. */
function format(look: Look): Intl.DateTimeFormat {
	let made = formats.get(look);
	if (!made) {
		const { language } = navigator;
		const { hourCycle } = new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions();
		made = new Intl.DateTimeFormat(language.startsWith("en") ? language : "en-GB", {
			...LOOKS[look],
			timeZone: "UTC",
			...(look === "time" ? { hourCycle } : {}),
		});
		formats.set(look, made);
	}
	return made;
}
export const show = (look: Look, moment: string) =>
	format(look).format(new Date(moment.length === 10 ? `${moment}T00:00Z` : `${moment}Z`));

/** The year only when it isn't this one. */
export const showDay = (moment: string, thisDay = today()) =>
	show(moment.slice(0, 4) === thisDay.slice(0, 4) ? "day" : "full", moment);
export const showShort = (moment: string, thisDay = today()) =>
	show(moment.slice(0, 4) === thisDay.slice(0, 4) ? "short" : "shortYear", moment);
export const showMonth = (moment: string, thisDay = today()) =>
	show(
		moment.slice(0, 4) === thisDay.slice(0, 4) ? "month" : "monthYear",
		`${moment.slice(0, 7)}-01`,
	);

/** How long in a row, up to now. Today still counts as open when nothing is written yet. */
function current(numbers: Set<number>, now: number): number {
	let last = numbers.has(now) ? now : now - 1;
	let length = 0;
	for (; numbers.has(last); last--) length++;
	return length;
}
function longest(numbers: Set<number>): number {
	let best = 0;
	for (const start of numbers) {
		if (numbers.has(start - 1)) continue;
		let end = start;
		while (numbers.has(end + 1)) end++;
		best = Math.max(best, end - start + 1);
	}
	return best;
}

/** Of the days that were written about, not of when it was done: a late entry counts too. */
export function streaks(entries: Pick<Entry, "at">[], today: string) {
	const days = new Set(entries.map((entry) => dayOf(entry.at)).filter((day) => day <= today));
	const numbers = new Set([...days].map(dayNumber));
	const weeks = new Set([...days].map(weekNumber));
	return {
		days: current(numbers, dayNumber(today)),
		weeks: current(weeks, weekNumber(today)),
		longestDays: longest(numbers),
		longestWeeks: longest(weeks),
		thisYear: [...days].filter((day) => day.slice(0, 4) === today.slice(0, 4)).length,
	};
}
