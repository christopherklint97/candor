import type { CoachState, Message, Piece, Proof, Review } from "../../shared/coach.ts";
import type { Entry } from "../../shared/entry.ts";
import { addDays, dayOf, showEarlier, showEntry, showKnown, words } from "./context.ts";
import type { Ask, Turn } from "./openrouter.ts";
import { HELP, REPLY } from "./prompt.ts";
import { isIn } from "./proof.ts";
import { due, type Period, thisMonth, within, writeAll, writeWeek } from "./reviews.ts";
import { createCoachStore, type Journal } from "./store.ts";

type Parts = {
	journal: Journal;
	/** Nothing without a key. */
	ask: Ask | null;
	/** US dollars in a calendar month. */
	limit: number;
	now?: () => number;
	newId?: () => string;
};

const MAX_GOALS = 4000;
const MAX_SAID = 4000;
/** How far back entries are given word for word when one is answered. */
const RECENT_DAYS = 28;
const RECENT_SIZE = 40_000;
/** A failed review is tried again after this long, not each time the app opens. */
const REST = 30 * 60_000;

const reply = (body: unknown, status = 200) =>
	Response.json(body, { status, headers: { "cache-control": "no-store" } });
const refuse = (status: number, error: string) => reply({ error }, status);

export function createCoach({
	journal,
	ask,
	limit,
	now = Date.now,
	newId = () => crypto.randomUUID(),
}: Parts) {
	const store = createCoachStore(journal);
	const answering = new Set<string>();
	let making: Promise<void> | null = null;
	let restUntil = 0;

	const spent = () => {
		const date = new Date(now());
		return store.spentSince(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
	};
	const costOf = (error: unknown) => Number((error as { cost?: unknown })?.cost) || 0;
	/** Quotes from an entry that was deleted or changed since don't stay behind. */
	function standing(entries: Map<string, Entry>) {
		const there = (proof: Proof[]) =>
			proof.filter(({ entry, quote }) => {
				const found = entries.get(entry);
				return found && isIn(found, quote);
			});
		return {
			reviews: store.reviews().map((review) => ({ ...review, proof: there(review.proof) })),
			// One that they called wrong stays known, so that it isn't claimed again.
			patterns: store
				.patterns()
				.map((pattern) => ({ ...pattern, proof: there(pattern.proof) }))
				.filter(({ proof, verdict }) => verdict === "wrong" || proof.length > 0),
		};
	}
	const byId = () => new Map(journal.entries().map((entry) => [entry.id, entry]));
	const known = () => ({ goals: store.settings().goals, ...standing(byId()) });

	function state(): CoachState {
		const entries = byId();
		const { reviews, patterns } = standing(entries);
		return {
			ready: ask !== null,
			...store.settings(),
			messages: store.messages().filter(({ entry }) => entries.has(entry)),
			reviews,
			patterns: patterns.filter(({ verdict }) => verdict !== "wrong"),
			making: making !== null,
			answering: [...answering],
			quiet: store.quiet(),
			spent: spent(),
			limit,
		};
	}

	async function make(ask: Ask, period: Period) {
		const material = { entries: journal.entries(), messages: store.messages(), known: known() };
		const { written, cost } =
			period.kind === "week"
				? await writeWeek(ask, period, material)
				: await writeAll(ask, period, material, newId);
		store.spend(now(), cost);
		if (written.patterns) {
			// What was said about a pattern while this was being written counts.
			const said = new Map(store.patterns().map(({ id, verdict }) => [id, verdict]));
			store.savePatterns(
				written.patterns.map((one) => ({ ...one, verdict: said.get(one.id) ?? one.verdict })),
			);
		}
		const { text, proof } = written;
		store.saveReview({ id: newId(), ...period, text, proof, at: now() } satisfies Review);
	}

	/** One after the other, in the background. The page asks again until `making` is false. */
	function start(periods: Period[]) {
		if (making || !ask || !periods.length) return;
		making = (async () => {
			for (const period of periods) {
				if (spent() >= limit || !store.settings().on) break;
				await make(ask, period);
			}
		})()
			.catch((error) => {
				store.spend(now(), costOf(error));
				restUntil = now() + REST;
				console.error("coach: review failed:", error instanceof Error ? error.message : "unknown");
			})
			.finally(() => {
				making = null;
			});
	}

	function question(entry: Entry): { system: string; turns: Turn[] } {
		const from = addDays(dayOf(entry), -RECENT_DAYS);
		const earlier = journal
			.entries(from, dayOf(entry))
			.filter((one) => one.id !== entry.id && one.at <= entry.at && words(one));
		const about = `${showKnown(known())}

Their entries from the four weeks before:
${showEarlier(earlier, store.messages(), RECENT_SIZE) || "(None. This may be their first.)"}

The entry to answer:
${showEntry(entry)}`;
		const talk = store.messages(entry.id).map(
			({ from, text, help }): Turn => ({
				role: from === "me" ? "user" : "assistant",
				text: help ? `${HELP}\n${text}` : text,
			}),
		);
		return { system: REPLY, turns: [{ role: "user", text: about }, ...talk] };
	}

	function answer(ask: Ask, entry: Entry): Response {
		answering.add(entry.id);
		const encoder = new TextEncoder();
		let open = true;
		const stream = new ReadableStream<Uint8Array>({
			async start(controller) {
				const send = (piece: Piece) => {
					if (open) controller.enqueue(encoder.encode(`${JSON.stringify(piece)}\n`));
				};
				const mark = readMark(send);
				try {
					const { text, cost } = await ask({
						...question(entry),
						maxTokens: 6000,
						effort: "medium",
						onText: mark.more,
					});
					store.spend(now(), cost);
					const { help, rest } = mark.end(text);
					const message: Message = {
						id: newId(),
						entry: entry.id,
						from: "coach",
						text: rest,
						at: now(),
						help,
					};
					// It may have been removed for good in the meantime.
					if (byId().has(entry.id)) store.addMessage(message);
					send({ type: "done", message });
				} catch (error) {
					store.spend(now(), costOf(error));
					console.error(
						"coach: answer failed:",
						error instanceof Error ? error.message : "unknown",
					);
					send({ type: "error", reason: "failed" });
				} finally {
					answering.delete(entry.id);
					if (open) controller.close();
				}
			},
			// The phone went to sleep: the answer is written and saved all the same.
			cancel() {
				open = false;
			},
		});
		return new Response(stream, {
			headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" },
		});
	}

	return async function handle(request: Request, path: string): Promise<Response | null> {
		const { method } = request;
		if (method === "PUT" || method === "POST") {
			// Another website can't send this type without asking first, and nothing here says yes.
			if (request.headers.get("content-type") !== "application/json")
				return refuse(415, "not-json");
		}
		const body = async () => {
			const read = await request.json().catch(() => null);
			return (read && typeof read === "object" ? read : {}) as Record<string, unknown>;
		};

		if (path === "/api/coach" && method === "GET") {
			const today = new URL(request.url).searchParams.get("today") ?? "";
			if (isDay(today) && store.settings().on && now() >= restUntil && spent() < limit)
				start(due(today, journal.entries(), store.reviews()));
			return reply(state());
		}
		if (path === "/api/coach/settings" && method === "PUT") {
			const { on, auto, goals } = await body();
			if (typeof on !== "boolean" || typeof auto !== "boolean" || typeof goals !== "string")
				return refuse(400, "not-settings");
			if (goals.length > MAX_GOALS) return refuse(413, "too-long");
			store.saveSettings({ on, auto, goals });
			return reply(state());
		}
		// Everything written so far, now, without waiting for the month to end.
		if (path === "/api/coach/read" && method === "POST") {
			const { today } = await body();
			if (typeof today !== "string" || !isDay(today)) return refuse(400, "not-a-day");
			if (!ask || !store.settings().on) return refuse(409, "off");
			if (spent() >= limit) return refuse(409, "limit");
			const period = thisMonth(today);
			if (!within(journal.entries(), { ...period, from: "0000-01-01" }).length)
				return refuse(409, "empty");
			start([period]);
			return reply(state(), 202);
		}
		const pattern = path.match(/^\/api\/coach\/patterns\/([\w-]{1,64})$/)?.[1];
		if (pattern && method === "PUT") {
			const { verdict } = await body();
			if (verdict !== "none" && verdict !== "right" && verdict !== "wrong")
				return refuse(400, "not-a-verdict");
			const patterns = store.patterns();
			if (!patterns.some(({ id }) => id === pattern)) return refuse(404, "not-found");
			store.savePatterns(patterns.map((one) => (one.id === pattern ? { ...one, verdict } : one)));
			return reply(state());
		}
		const id = path.match(/^\/api\/coach\/entries\/([\w-]{1,64})$/)?.[1];
		if (id && method === "DELETE") {
			if (answering.has(id)) return refuse(409, "busy");
			store.removeMessages(id);
			return reply(state());
		}
		if (id && method === "POST") {
			const { text } = await body();
			if (text !== undefined && (typeof text !== "string" || !text.trim()))
				return refuse(400, "not-text");
			if (text && text.length > MAX_SAID) return refuse(413, "too-long");
			const entry = journal.entries().find((one) => one.id === id);
			if (!entry) return refuse(404, "not-found");
			if (!words(entry)) return refuse(409, "empty");
			if (!ask || !store.settings().on) return refuse(409, "off");
			if (answering.has(id)) return refuse(409, "busy");
			if (spent() >= limit) return refuse(409, "limit");
			// Without text: the first answer, or the one that failed. Never two in a row.
			if (!text && store.messages(id).at(-1)?.from === "coach") return refuse(409, "answered");
			if (text)
				store.addMessage({
					id: newId(),
					entry: id,
					from: "me",
					text: text.trim(),
					at: now(),
					help: false,
				});
			return answer(ask, entry);
		}
		return null;
	};
}

const isDay = (text: string) =>
	/^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(`${text}T12:00Z`));

/** Holds the first characters back until it is clear whether they are the mark for danger. */
export function readMark(send: (piece: Piece) => void) {
	let held: string | null = "";
	let help = false;
	return {
		more(text: string) {
			if (held === null) return send({ type: "text", text });
			held += text;
			const begun = held.trimStart();
			if (begun.length < HELP.length && HELP.startsWith(begun)) return;
			if (!help && begun.startsWith(HELP)) {
				help = true;
				send({ type: "help" });
			}
			const rest = help ? begun.slice(HELP.length).trimStart() : begun;
			// The space after the mark may come in the next piece.
			if (!rest) {
				held = help ? HELP : "";
				return;
			}
			held = null;
			send({ type: "text", text: rest });
		},
		end(whole: string) {
			const text = whole.trim();
			// Anywhere in the answer counts: too much help is better than too little.
			const marked = text.includes(HELP);
			if (marked && !help) send({ type: "help" });
			return { help: marked, rest: text.replaceAll(HELP, "").trim() };
		},
	};
}
