import type { Journal } from "../shared/entry.ts";

export const COLOURS = ["clay", "honey", "moss", "sea", "dusk", "rose"];
export const colourOf = ({ colour }: Pick<Journal, "colour">) =>
	`var(--${COLOURS.includes(colour) ? colour : "clay"})`;
