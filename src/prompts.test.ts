import { expect, test } from "bun:test";
import { nextPrompt, PROMPTS } from "./prompts.ts";

test("a prompt comes back only after half of the others", () => {
	const seen: number[] = [];
	for (let i = 0; i < 200; i++) seen.push(nextPrompt(seen, () => (i % 7) / 7));
	const apart = Math.floor(PROMPTS.length / 2);
	for (let i = 0; i < seen.length; i++)
		expect(seen.slice(Math.max(0, i - apart), i)).not.toContain(seen[i]);
	expect(seen.every((at) => PROMPTS[at])).toBe(true);
});
