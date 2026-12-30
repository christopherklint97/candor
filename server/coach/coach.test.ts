import { afterEach, describe, expect, spyOn, test } from "bun:test";
import type { CoachState, Piece } from "../../shared/coach.ts";
import type { Entry } from "../../shared/entry.ts";
import { entry, fakeJournal, GOALS, JOURNAL } from "../fixtures/journal.ts";
import { createCoach, readMark } from "./index.ts";
import { type Ask, AskError, openRouter, type Question } from "./openrouter.ts";
import { HELP, REPLY } from "./prompt.ts";
import { checkProof } from "./proof.ts";
import { due, monday } from "./reviews.ts";

const quiet = spyOn(console, "error").mockImplementation(() => {});
afterEach(() => quiet.mockClear());

const NOW = Date.UTC(2026, 11, 2, 9);
const LAST = JOURNAL.at(-1) as Entry;
type Say = string | Error | ((question: Question) => string | Promise<string>);

/** The coach over made-up entries. `says` are the model's answers, one after the other. */
function setup(entries: Entry[], says: Say[] = [], limit = 5, cost = 0.01) {
	const asked: Question[] = [];
	const ask: Ask = async (question) => {
		asked.push(question);
		const say = says.shift();
		if (say === undefined) throw new Error("nothing left to say");
		if (say instanceof Error) throw say;
		const text = typeof say === "function" ? await say(question) : say;
		for (const piece of text.match(/[\s\S]{1,3}/g) ?? []) question.onText?.(piece);
		return { text, cost };
	};
	const journal = fakeJournal(entries);
	const clock = { now: NOW };
	let ids = 0;
	const parts = { journal, limit, now: () => clock.now, newId: () => `id-${++ids}` };
	const handle = createCoach({ ...parts, ask });
	const call = async (method: string, path: string, body?: unknown) => {
		const response = await handle(
			new Request(`http://x${path}`, {
				method,
				headers: body === undefined ? {} : { "content-type": "application/json" },
				body: body === undefined ? undefined : JSON.stringify(body),
			}),
			path.split("?")[0] as string,
		);
		if (!response) throw new Error("not a coach path");
		return response;
	};
	const state = async (today = ""): Promise<CoachState> =>
		(await call("GET", `/api/coach?today=${today}`)).json();
	const settled = async () => {
		for (let i = 0; i < 100; i++) {
			const now = await state();
			if (!now.making) return now;
			await Bun.sleep(1);
		}
		throw new Error("still making");
	};
	const on = (goals = GOALS) => call("PUT", "/api/coach/settings", { on: true, auto: true, goals });
	const say = async (id: string, text?: string) => {
		const response = await call("POST", `/api/coach/entries/${id}`, text ? { text } : {});
		if (!response.ok) return { status: response.status, ...(await response.json()) };
		const pieces = (await response.text())
			.trim()
			.split("\n")
			.map((line): Piece => JSON.parse(line));
		return { status: 200, pieces };
	};
	return { asked, call, clock, handle, journal, on, parts, say, settled, state };
}

const said = (pieces: Piece[]) =>
	pieces.map((piece) => (piece.type === "text" ? piece.text : "")).join("");

describe("quotes", () => {
	const shown = [
		entry("2026-10-01T10:00", "I said “never again”  to the\nphone — and meant it."),
		entry("2026-10-02T10:00", "Rang Jonas and walked round the lake."),
	];
	test("only what is really there, whatever quotation marks and spaces", () => {
		const kept = checkProof(
			[
				{ n: 1, quote: 'I said "never again" to the phone - and meant it' },
				{ n: 2, quote: "I love my phone more than people" },
				{ n: 2, quote: "Rang" },
				{ n: 2 },
				null,
			],
			shown,
		);
		expect(kept.map(({ entry }) => entry)).toEqual([shown[0]?.id as string]);
	});
	test("a wrong number still finds the right entry, and the same quote counts once", () => {
		const quote = "walked round the lake";
		expect(
			checkProof(
				[
					{ n: 1, quote },
					{ n: 9, quote },
				],
				shown,
			),
		).toEqual([{ entry: shown[1]?.id as string, day: "2026-10-02", quote }]);
		expect(checkProof("walked round the lake", shown)).toEqual([]);
	});
});

describe("the mark for danger", () => {
	const read = (whole: string, size: number) => {
		const pieces: Piece[] = [];
		const mark = readMark((piece) => pieces.push(piece));
		for (let i = 0; i < whole.length; i += size) mark.more(whole.slice(i, i + size));
		return { pieces, end: mark.end(whole), helps: pieces.filter((one) => one.type === "help") };
	};
	test("comes first, once, and is never shown, however the text is cut up", () => {
		for (let size = 1; size <= 30; size++) {
			const { pieces, end, helps } = read(`${HELP}\nPlease call someone now.`, size);
			expect(pieces[0]).toEqual({ type: "help" });
			expect(helps).toHaveLength(1);
			expect(said(pieces)).toBe("Please call someone now.");
			expect(end).toEqual({ help: true, rest: "Please call someone now." });
		}
	});
	test("an answer without it is passed on whole", () => {
		for (let size = 1; size <= 12; size++) {
			const { pieces, end, helps } = read("[He] said no. And you?", size);
			expect(helps).toHaveLength(0);
			expect(said(pieces)).toBe("[He] said no. And you?");
			expect(end.help).toBe(false);
		}
	});
	test("in the wrong place it still counts", () => {
		const { end, helps } = read(`Stay with me. ${HELP} Call now.`, 5);
		expect(helps).toHaveLength(1);
		expect(end.help).toBe(true);
		expect(end.rest).not.toContain(HELP);
	});
});

describe("answers", () => {
	test("nothing is sent until the writer has said yes", async () => {
		const { asked, say, state } = setup(JOURNAL, ["Hello"]);
		expect(await say(LAST.id)).toEqual({ status: 409, error: "off" });
		await state("2026-12-02");
		expect(asked).toHaveLength(0);
		expect(await state()).toMatchObject({ on: false, making: false, ready: true });
	});

	test("the first answer, a reply, and what the model gets to read", async () => {
		const { asked, on, say, state } = setup(JOURNAL, ["So how many pages?", "Then write one."]);
		await on();
		const first = await say(LAST.id);
		expect(said(first.pieces)).toBe("So how many pages?");
		expect(first.pieces.at(-1)).toMatchObject({ type: "done", message: { from: "coach" } });

		const [question] = asked as [Question];
		expect(question.system).toBe(REPLY);
		const text = question.turns[0]?.text ?? "";
		expect(text).toContain(GOALS);
		expect(text).toContain("you're not kind when you're hungry");
		expect(text).not.toContain("Starting this journal"); // More than four weeks before.
		expect(text.trimEnd().endsWith("</entry>")).toBe(true);

		// Never two answers in a row; a reply gets one.
		expect(await say(LAST.id)).toEqual({ status: 409, error: "answered" });
		await say(LAST.id, "  Four. ");
		expect(asked[1]?.turns.slice(1)).toEqual([
			{ role: "assistant", text: "So how many pages?" },
			{ role: "user", text: "Four." },
		]);
		const now = await state();
		expect(now.messages.map(({ from, text }) => `${from}: ${text}`)).toEqual([
			"coach: So how many pages?",
			"me: Four.",
			"coach: Then write one.",
		]);
		expect(now.spent).toBeCloseTo(0.02);
	});

	test("danger is marked in the stream and stays marked", async () => {
		const { asked, on, say, state } = setup([LAST], [`${HELP}\nCall now.`, "Good."]);
		await on();
		expect((await say(LAST.id)).pieces[0]).toEqual({ type: "help" });
		expect((await state()).messages[0]).toMatchObject({ help: true, text: "Call now." });
		await say(LAST.id, "I did");
		expect(asked[1]?.turns[1]?.text).toBe(`${HELP}\nCall now.`);
	});

	test("a failed answer costs what it cost and can be asked for again", async () => {
		const { on, say, state } = setup([LAST], [new AskError("status 502", 0.5), "Here I am."]);
		await on();
		expect((await say(LAST.id, "Well?")).pieces).toEqual([{ type: "error", reason: "failed" }]);
		expect(await state()).toMatchObject({ spent: 0.5, messages: [{ from: "me", text: "Well?" }] });
		expect(said((await say(LAST.id)).pieces)).toBe("Here I am.");
		expect((await state()).messages).toHaveLength(2);
	});

	test("two at once for one entry: the second waits its turn", async () => {
		let release = () => {};
		const wait = new Promise<void>((done) => {
			release = done;
		});
		const { call, on, say, state } = setup([LAST], [() => wait.then(() => "One.")]);
		await on();
		const first = say(LAST.id);
		await Bun.sleep(1);
		expect(await say(LAST.id)).toEqual({ status: 409, error: "busy" });
		expect((await call("DELETE", `/api/coach/entries/${LAST.id}`)).status).toBe(409);
		expect((await state()).answering).toEqual([LAST.id]);
		release();
		expect(said((await first).pieces)).toBe("One.");
		expect((await state()).answering).toEqual([]);
	});

	test("a removed conversation is gone, and isn't begun again unasked", async () => {
		const { call, on, say, state } = setup([LAST], ["One.", "Two."]);
		await on();
		await say(LAST.id);
		expect((await state()).quiet).toEqual([]);
		await call("DELETE", `/api/coach/entries/${LAST.id}`);
		expect(await state()).toMatchObject({ messages: [], quiet: [LAST.id] });
		expect(said((await say(LAST.id)).pieces)).toBe("Two."); // Asked for.
	});

	test("the phone goes to sleep: the answer is kept", async () => {
		let release = () => {};
		const wait = new Promise<void>((done) => {
			release = done;
		});
		const { call, on, state } = setup([LAST], [() => wait.then(() => "Still here.")]);
		await on();
		await (await call("POST", `/api/coach/entries/${LAST.id}`, {})).body?.cancel();
		release();
		await Bun.sleep(5);
		expect((await state()).messages.map(({ text }) => text)).toEqual(["Still here."]);
	});

	test("an entry that is removed while it is answered leaves nothing behind", async () => {
		const entries = [LAST];
		const { journal, on, say } = setup(entries, [
			() => {
				entries.length = 0;
				return "Too late.";
			},
		]);
		await on();
		await say(LAST.id);
		expect(journal.db.query("select id from coach_messages").all()).toEqual([]);
	});

	test("the month's limit stops everything, and a new month starts from nothing", async () => {
		const { asked, clock, on, say, state } = setup(JOURNAL, ["One.", "Two."], 1, 1);
		await on();
		await say(LAST.id);
		expect(await say(LAST.id, "More")).toEqual({ status: 409, error: "limit" });
		expect((await state()).messages).toHaveLength(1); // What was refused isn't kept.
		expect((await state("2026-12-02")).making).toBe(false);
		expect(asked).toHaveLength(1);
		clock.now = Date.UTC(2027, 0, 1, 1);
		expect((await state()).spent).toBe(0);
		expect((await say(LAST.id, "More")).status).toBe(200);
	});

	test("empty, unknown, too long, and not as JSON", async () => {
		const blank = entry("2026-11-30T10:00", "");
		const { handle, on, say } = setup([LAST, blank]);
		await on();
		expect((await say(blank.id)).error).toBe("empty");
		expect((await say("e-1")).status).toBe(404);
		expect((await say(LAST.id, "x".repeat(4001))).status).toBe(413);
		const path = `/api/coach/entries/${LAST.id}`;
		const plain = new Request(`http://x${path}`, { method: "POST", body: "{}" });
		expect((await handle(plain, path))?.status).toBe(415);
		expect(await handle(new Request("http://x/api/entries"), "/api/entries")).toBeNull();
	});
});

test("a review's first try counts, also when the second one fails", async () => {
	const { asked, on, settled, state } = setup(JOURNAL, ["not JSON", new AskError("x", 0.5)]);
	await on();
	await state("2026-12-02");
	expect((await settled()).spent).toBeCloseTo(0.51);
	expect(asked).toHaveLength(2);
});

describe("what it costs", () => {
	const question: Question = { system: "S", turns: [], maxTokens: 6000, effort: "low" };
	const line = (part: unknown) => `data: ${JSON.stringify(part)}\n\n`;
	const words = line({ choices: [{ delta: { content: "Hi" }, finish_reason: "stop" }] });
	async function costOf(body: string, status = 200) {
		const real = globalThis.fetch;
		globalThis.fetch = (async () => new Response(body, { status })) as unknown as typeof fetch;
		try {
			return (await openRouter("k")(question)).cost;
		} catch (error) {
			return (error as AskError).cost;
		} finally {
			globalThis.fetch = real;
		}
	}
	test("the price that was given, or a high guess when the line broke before it came", async () => {
		expect(await costOf(words + line({ usage: { cost: 0.004 } }))).toBe(0.004);
		expect(await costOf(words)).toBeCloseTo(0.06);
		expect(await costOf(line({ choices: [{ delta: { content: "H" } }] }))).toBeCloseTo(0.06);
		expect(await costOf("no", 502)).toBe(0);
	});
});

describe("reviews", () => {
	const TODAY = "2026-12-02"; // A Wednesday.
	const HUNGRY = [
		{ n: 5, quote: "came home shaky and shouted at Mika" },
		{ n: 15, quote: "you're not kind when you're hungry" },
	];
	const week = JSON.stringify({
		text: "A week of outlines.",
		proof: [{ n: 1, quote: "Didn't write any text this week" }],
	});
	const month = (patterns: unknown[]) => JSON.stringify({ text: "November.", proof: [], patterns });

	test("last week and last month, when there is enough and no review yet", () => {
		expect(["2026-11-30", "2026-12-02", "2026-12-06"].map(monday)).toEqual(
			Array(3).fill("2026-11-30"),
		);
		const both = due(TODAY, JOURNAL, []);
		expect(both).toEqual([
			{ kind: "week", from: "2026-11-23", to: "2026-11-29" },
			{ kind: "month", from: "2026-11-01", to: "2026-11-30" },
		]);
		const have = both.map((period) => ({ ...period, id: "r", text: "", proof: [], at: 0 }));
		expect(due(TODAY, JOURNAL, have)).toEqual([]);
		// One made in the middle of the month doesn't count for the whole of it.
		expect(due(TODAY, JOURNAL, [{ ...have[1], to: "2026-11-20" } as never])).toHaveLength(2);
		expect(due(TODAY, [LAST], [])).toEqual([]);
		expect(due("2027-01-01", JOURNAL, [])).toEqual([]);
	});

	test("opening the app starts what is due, once", async () => {
		const { asked, on, settled, state } = setup(JOURNAL, [week, month([])]);
		await on();
		expect((await state(TODAY)).making).toBe(true);
		await state(TODAY);
		const now = await settled();
		expect(now.reviews.map(({ kind, text }) => [kind, text])).toEqual([
			["month", "November."],
			["week", "A week of outlines."],
		]);
		expect(now.reviews[1]?.proof).toHaveLength(1);
		await state(TODAY);
		await settled();
		expect(asked).toHaveLength(2);
	});

	test("a pattern needs two entries that show it, and no is remembered", async () => {
		const { asked, call, on, settled } = setup(JOURNAL, [
			month([
				{ text: "You snap when you haven't eaten.", proof: HUNGRY },
				{ text: "You are a genius.", proof: [HUNGRY[0]] },
				{ text: "You hate cycling.", proof: [{ n: 1, quote: "I hate cycling so much" }] },
			]),
			month([{ id: "p1", text: "Hunger, again.", proof: HUNGRY }]),
		]);
		await on();
		expect((await call("POST", "/api/coach/read", { today: TODAY })).status).toBe(202);
		const { patterns } = await settled();
		expect(patterns.map(({ text }) => text)).toEqual(["You snap when you haven't eaten."]);

		const path = `/api/coach/patterns/${patterns[0]?.id}`;
		expect((await call("PUT", path, { verdict: "maybe" })).status).toBe(400);
		expect((await (await call("PUT", path, { verdict: "wrong" })).json()).patterns).toEqual([]);
		await call("POST", "/api/coach/read", { today: TODAY });
		expect((await settled()).patterns).toEqual([]);
		expect(asked[1]?.turns[0]?.text).toContain("they say this is WRONG");
	});

	test("words the writer agreed with stay as they were", async () => {
		const { call, on, settled } = setup(JOURNAL, [
			month([{ text: "You snap when hungry.", proof: HUNGRY }]),
			month([{ id: "p1", text: "Something else.", proof: HUNGRY }]),
		]);
		await on();
		await call("POST", "/api/coach/read", { today: TODAY });
		const id = (await settled()).patterns[0]?.id;
		await call("PUT", `/api/coach/patterns/${id}`, { verdict: "right" });
		await call("POST", "/api/coach/read", { today: TODAY });
		expect((await settled()).patterns).toMatchObject([
			{ id, text: "You snap when hungry.", verdict: "right" },
		]);
	});

	test("what is said about a deleted or changed entry goes with it", async () => {
		const entries = structuredClone(JOURNAL);
		const { call, on, settled, state } = setup(entries, [
			month([{ text: "You snap when hungry.", proof: HUNGRY }]),
		]);
		await on();
		await call("POST", "/api/coach/read", { today: TODAY });
		expect((await settled()).patterns[0]?.proof).toHaveLength(2);
		(entries[4] as Entry).doc = entry("2026-10-16T23:35", "Fine.").doc;
		expect((await state()).patterns[0]?.proof).toHaveLength(1);
		entries.splice(14, 1);
		expect((await state()).patterns).toEqual([]);
	});

	test("nonsense is tried once more, then left alone for half an hour", async () => {
		const { asked, clock, on, settled, state } = setup(
			JOURNAL.slice(-2),
			["I can't do that.", "{}", `Here:\n${week}`],
			5,
			0.1,
		);
		await on();
		await state(TODAY);
		expect(await settled()).toMatchObject({ reviews: [], spent: 0.2 });
		expect(String(quiet.mock.calls)).not.toContain("can't do that");
		await state(TODAY);
		await settled();
		expect(asked).toHaveLength(2);
		clock.now += 31 * 60_000;
		await state(TODAY);
		expect((await settled()).reviews).toHaveLength(1);
	});

	test("nothing to read, and not a day", async () => {
		const { call, on } = setup([], []);
		expect((await call("POST", "/api/coach/read", { today: TODAY })).status).toBe(409);
		await on();
		const response = await call("POST", "/api/coach/read", { today: TODAY });
		expect(await response.json()).toEqual({ error: "empty" });
		expect((await call("POST", "/api/coach/read", { today: "2026-13-40" })).status).toBe(400);
	});
});

test("without a key the page is told so", async () => {
	const { parts } = setup(JOURNAL);
	const handle = createCoach({ ...parts, ask: null });
	const response = await handle(new Request("http://x/api/coach"), "/api/coach");
	expect(await response?.json()).toMatchObject({ ready: false, on: false });
});
