import type { Mood } from "./entry.ts";

export const MOODS: Mood[] = [-3, -2, -1, 0, 1, 2, 3];
const NAMES = [
	"Very unpleasant",
	"Unpleasant",
	"Slightly unpleasant",
	"Neutral",
	"Slightly pleasant",
	"Pleasant",
	"Very pleasant",
];
export const moodName = (mood: Mood) => NAMES[mood + 3] ?? "";
