import { expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { createSeal } from "./crypto.ts";

const newKey = () => randomBytes(32).toString("base64");
const key = newKey();
const seal = createSeal(key);

test("what is sealed can be opened, and only the words are gone", () => {
	const sealed = seal.seal("entry", "a", "Åh, a long day 🌧");
	expect(seal.open("entry", "a", sealed)).toBe("Åh, a long day 🌧");
	expect(createSeal(key).open("entry", "a", sealed)).toBe("Åh, a long day 🌧");
	expect(Buffer.from(sealed).includes("long day")).toBe(false);
	expect(seal.open("entry", "a", seal.seal("entry", "a", ""))).toBe("");
});

test("the same text looks different each time", () => {
	const a = seal.seal("entry", "a", "same");
	const b = seal.seal("entry", "a", "same");
	expect(Buffer.from(a).equals(b)).toBe(false);
	expect(Buffer.from(a.subarray(0, 12)).equals(b.subarray(0, 12))).toBe(false);
});

test("one changed bit anywhere is noticed", () => {
	const sealed = seal.seal("entry", "a", "word");
	for (let i = 0; i < sealed.length; i++) {
		const changed = Uint8Array.from(sealed);
		changed[i] = (changed[i] ?? 0) ^ 1;
		expect(() => seal.open("entry", "a", changed)).toThrow();
	}
	expect(() => seal.open("entry", "a", sealed.subarray(0, -1))).toThrow();
	expect(() => seal.open("entry", "a", new Uint8Array(5))).toThrow();
});

test("a record can't be put in the place of another, or opened with another key", () => {
	const sealed = seal.seal("entry", "a", "word");
	expect(() => seal.open("entry", "b", sealed)).toThrow();
	expect(() => seal.open("journal", "a", sealed)).toThrow();
	expect(() => createSeal(newKey()).open("entry", "a", sealed)).toThrow();
});

test("a missing, short or mistyped key is refused, and isn't in the message", () => {
	const short = randomBytes(16).toString("base64");
	for (const bad of [
		undefined,
		"",
		"   ",
		"secret",
		short,
		`${key.slice(0, 20)}!${key.slice(20)}`,
	]) {
		expect(() => createSeal(bad)).toThrow("CANDOR_KEY must be 32 random bytes");
		try {
			createSeal(bad);
		} catch (error) {
			if (bad?.trim()) expect(String(error)).not.toContain(bad);
		}
	}
});

test("an id for a text is the same each time, and other with another key", () => {
	expect(seal.idFor("x")).toBe(createSeal(key).idFor("x"));
	expect(seal.idFor("x")).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
	expect(seal.idFor("x")).not.toBe(seal.idFor("y"));
	expect(seal.idFor("x")).not.toBe(createSeal(newKey()).idFor("x"));
});
