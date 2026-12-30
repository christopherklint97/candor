import type { Entry } from "../shared/entry.ts";
import { dayFrom, dayNumber, dayOf } from "./days.ts";

export type MoodPoint = {
	/** The first day it is about, and how far that is from the start of the time shown. */
	day: string;
	at: number;
	mood: number;
	count: number;
};

/** The average mood of each day, or of each `step` days, over the last `length` days. */
export function moodsOver(
	entries: Entry[],
	today: string,
	length: number,
	step: number,
): MoodPoint[] {
	const first = dayNumber(today) - length + 1;
	const sums = new Map<number, { sum: number; count: number }>();
	for (const { at, mood } of entries) {
		const place = dayNumber(dayOf(at)) - first;
		if (mood === null || place < 0 || place >= length) continue;
		// Counted from today backwards, so that the last piece is always whole.
		const piece = Math.floor((length - 1 - place) / step);
		const sum = sums.get(piece) ?? { sum: 0, count: 0 };
		sums.set(piece, { sum: sum.sum + mood, count: sum.count + 1 });
	}
	return [...sums]
		.map(([piece, { sum, count }]) => {
			const at = Math.max(0, length - (piece + 1) * step);
			return { day: dayFrom(first + at), at, mood: sum / count, count };
		})
		.sort((a, b) => a.at - b.at);
}
