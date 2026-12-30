import { expect, test } from "bun:test";
import type { CoachState, Message, Piece } from "../../shared/coach.ts";
import { createCoachClient, localDay } from "./client.ts";

const STATE: CoachState = {
	ready: true,
	on: true,
	auto: true,
	goals: "",
	messages: [],
	reviews: [],
	patterns: [],
	making: false,
	answering: [],
	quiet: [],
	spent: 0,
	limit: 5,
};
const message = (from: Message["from"], text: string): Message => ({
	id: text,
	entry: "e",
	from,
	text,
	at: 1,
	help: false,
});
const stream = (pieces: Piece[], size: number, breaks = false) => {
	const bytes = new TextEncoder().encode(pieces.map((one) => `${JSON.stringify(one)}\n`).join(""));
	let at = 0;
	return new Response(
		new ReadableStream({
			pull(controller) {
				const from = at;
				at += size;
				if (from < bytes.length) controller.enqueue(bytes.slice(from, at));
				else if (breaks) controller.error(new Error("gone"));
				else controller.close();
			},
		}),
	);
};

function setup(answers: (Response | Error)[], state: () => CoachState = () => STATE) {
	const sent: string[] = [];
	const client = createCoachClient(async (_: string, init?: RequestInit) => {
		if (init?.method !== "POST") return Response.json(state());
		sent.push(String(init.body));
		const next = answers.shift();
		if (!next || next instanceof Error) throw next;
		return next;
	});
	const texts: string[] = [];
	client.subscribe(() => texts.push(client.get().live.e?.text ?? ""));
	return { client, sent, texts };
}

test("the answer grows while it is written, and then comes from the server", async () => {
	const done = message("coach", "Så här: gör det.");
	const pieces: Piece[] = [
		{ type: "help" },
		{ type: "text", text: "Så här" },
		{ type: "text", text: ": gör det." },
		{ type: "done", message: done },
	];
	// Cut in the middle of letters and lines.
	for (const size of [1, 7, 1000]) {
		const { client, texts } = setup([stream(pieces, size)], () => ({ ...STATE, messages: [done] }));
		await client.answer("e");
		expect(texts).toContain("Så här");
		expect(texts).toContain("Så här: gör det.");
		expect(client.get().live.e).toBeUndefined();
		expect(client.get().state?.messages).toEqual([done]);
	}
});

test("without a network the words are kept and sent the next time", async () => {
	const { client, sent } = setup([
		new Error("offline"),
		Response.json({ error: "limit" }, { status: 409 }),
	]);
	await client.answer("e", "Four pages");
	expect(client.get().live.e).toMatchObject({ failed: "away", said: "Four pages" });
	await client.answer("e");
	expect(sent).toEqual(['{"text":"Four pages"}', '{"text":"Four pages"}']);
	expect(client.get().live.e?.failed).toBe("limit");
});

test("a broken line: the answer the server kept is shown", async () => {
	const kept = message("coach", "Whole.");
	const half: Piece[] = [{ type: "text", text: "Who" }];
	const good = setup([stream(half, 9, true)], () => ({ ...STATE, messages: [kept] }));
	await good.client.answer("e");
	expect(good.client.get().live.e).toBeUndefined();

	const bad = setup([stream(half, 9, true)], () => ({ ...STATE, messages: [message("me", "Hi")] }));
	await bad.client.answer("e", "Hi");
	expect(bad.client.get().live.e?.failed).toBe("failed");
	// The server has the words, so they aren't sent twice.
	await bad.client.answer("e");
	expect(bad.sent[1]).toBe("{}");
});

test("one answer at a time", async () => {
	const { client, sent } = setup([stream([], 1), stream([], 1)]);
	await Promise.all([client.answer("e"), client.answer("e")]);
	expect(sent).toHaveLength(1);
});

test("an answer that is written for another window is waited for, not asked for again", async () => {
	const busy = () => Response.json({ error: "busy" }, { status: 409 });
	const { client, sent } = setup([busy(), busy()], () => ({ ...STATE, answering: ["e"] }));
	client.begin("e");
	client.begin("e");
	await Bun.sleep(5);
	expect(sent).toHaveLength(1);
	expect(client.get().live.e).toBeUndefined();
	expect(client.get().state?.answering).toEqual(["e"]);
	// Words are never lost to it.
	await client.answer("e", "Four pages");
	expect(client.get().live.e).toMatchObject({ failed: "away", said: "Four pages" });
});

test("the line breaks while the server goes on: wait for it", async () => {
	const half: Piece[] = [{ type: "text", text: "Who" }];
	const { client } = setup([stream(half, 9, true)], () => ({ ...STATE, answering: ["e"] }));
	await client.answer("e");
	expect(client.get().live.e).toBeUndefined();
});

test("a reply without a network is kept, also when the coach spoke last", async () => {
	const state = { ...STATE, messages: [message("coach", "How many pages?")] };
	let up = true;
	const client = createCoachClient(async (_, init) => {
		if (!up || init?.method === "POST") throw new Error("offline");
		return Response.json(state);
	});
	await client.load();
	up = false;
	await client.answer("e", "Four");
	expect(client.get().live.e).toMatchObject({ failed: "away", said: "Four" });
	// Back again, but the reply still doesn't get there.
	up = true;
	await client.answer("e");
	expect(client.get().live.e).toMatchObject({ failed: "away", said: "Four" });
});

test("a reply isn't taken for sent when the conversation went on somewhere else", async () => {
	const messages = [message("coach", "How many?")];
	const client = createCoachClient(async (_, init) => {
		if (init?.method === "POST") throw new Error("offline");
		return Response.json({ ...STATE, messages: [...messages] });
	});
	await client.load();
	messages.push(message("me", "Another"), message("coach", "And then?"));
	await client.answer("e", "Four");
	expect(client.get().live.e).toMatchObject({ failed: "away", said: "Four" });
	// This time only the answer was lost on the way.
	messages.push(message("me", "Five"), message("coach", "Good."));
	const other = setup([new Error("lost")], () => ({ ...STATE, messages: messages.slice(-2) }));
	await other.client.answer("e", "Five");
	expect(other.client.get().live.e).toBeUndefined();
});

test("the day is the writer's", () => {
	expect(localDay(new Date(2027, 0, 4, 0, 5))).toBe("2027-01-04");
});
