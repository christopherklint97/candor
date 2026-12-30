import type { CoachState, Message, Pattern, Piece } from "../../shared/coach.ts";

type Reason = "limit" | "off" | "failed" | "away";
/** An answer that is being written, or that didn't come. */
export type Live = { text: string; help: boolean; said: string; failed: Reason | null };
export type CoachView = {
	/** Nothing until the server has answered once. */
	state: CoachState | null;
	live: Readonly<Record<string, Live>>;
};

const POLL = 4000;

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** What the page knows of the coach. Nothing of it is kept on the phone. */
export function createCoachClient(ask: Fetch = (url, init) => fetch(url, init)) {
	let view: CoachView = { state: null, live: {} };
	let poll: ReturnType<typeof setTimeout> | undefined;
	const begun = new Set<string>();
	const listeners = new Set<() => void>();
	const show = (next: Partial<CoachView>) => {
		view = { ...view, ...next };
		for (const tell of listeners) tell();
	};
	const setLive = (entry: string, live: Live | null) => {
		const { [entry]: _, ...rest } = view.live;
		show({ live: live ? { ...rest, [entry]: live } : rest });
	};
	/** An answer is written that this window doesn't see: another one asked, or the line broke. */
	const elsewhere = (state: CoachState) => state.answering.some((entry) => !view.live[entry]);
	const take = (state: CoachState) => {
		show({ state });
		clearTimeout(poll);
		// The page asks while something is written, and only while it is looked at.
		if ((state.making || elsewhere(state)) && listeners.size)
			poll = setTimeout(() => void load(), POLL);
	};

	async function call(method: string, path: string, body?: unknown): Promise<boolean> {
		try {
			const response = await ask(`/api/coach${path}`, {
				method,
				headers: body === undefined ? {} : { "content-type": "application/json" },
				body: body === undefined ? undefined : JSON.stringify(body),
			});
			if (!response.ok) return false;
			take(await response.json());
			return true;
		} catch {
			return false;
		}
	}
	const load = () => call("GET", `?today=${localDay()}`);

	/** Asks for an answer: the first one, one to `said`, or again after one that failed. */
	async function answer(entry: string, said = "") {
		const now = view.live[entry];
		if (now && !now.failed) return;
		// What was typed is not lost when it never reached the server.
		const text = said || (now?.failed === "away" ? now.said : "");
		const messages = () => view.state?.messages.filter((message) => message.entry === entry) ?? [];
		const before = new Set(messages().map(({ id }) => id));
		let live: Live = { text: "", help: false, said: text, failed: null };
		const update = (next: Partial<Live>) => {
			live = { ...live, ...next };
			setLive(entry, live);
		};
		update({});
		let done: Message | null = null;
		let reached = false;
		try {
			const response = await ask(`/api/coach/entries/${entry}`, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(text ? { text } : {}),
			});
			if (!response.ok || !response.body) {
				const { error } = await response.json().catch(() => ({ error: "" }));
				if (error === "answered" || error === "busy") {
					// Another window asked, or the answer came while the phone slept.
					if (text) return update({ failed: "away" });
					setLive(entry, null);
					await load();
					return;
				}
				return update({ failed: error === "limit" || error === "off" ? error : "away" });
			}
			reached = true;
			for await (const piece of pieces(response.body)) {
				if (piece.type === "text") update({ text: live.text + piece.text });
				else if (piece.type === "help") update({ help: true });
				else if (piece.type === "error") {
					await load();
					return update({ failed: piece.reason });
				} else done = piece.message;
			}
		} catch {
			// The line broke. The server goes on writing, so look there first.
		}
		await load();
		if (!done && view.state?.answering.includes(entry)) {
			setLive(entry, null);
			return take(view.state);
		}
		const fresh = messages().filter(({ id }) => !before.has(id));
		// The server has what was said, so it isn't sent twice.
		const arrived =
			reached || fresh.some((one) => !text || (one.from === "me" && one.text === text.trim()));
		if (done || (arrived && fresh.at(-1)?.from === "coach")) setLive(entry, null);
		else update({ failed: arrived ? "failed" : "away" });
	}

	return {
		get: () => view,
		subscribe(tell: () => void) {
			listeners.add(tell);
			return () => {
				listeners.delete(tell);
				if (!listeners.size) clearTimeout(poll);
			};
		},
		load,
		answer,
		/** Without being asked, and only once: what fails or is removed isn't begun again and again. */
		begin(entry: string) {
			if (begun.has(entry)) return;
			begun.add(entry);
			void answer(entry);
		},
		hasBegun: (entry: string) => begun.has(entry),
		forget: (entry: string) => {
			setLive(entry, null);
			return call("DELETE", `/entries/${entry}`);
		},
		save: (settings: Pick<CoachState, "on" | "auto" | "goals">) =>
			call("PUT", "/settings", settings),
		judge: (pattern: string, verdict: Pattern["verdict"]) =>
			call("PUT", `/patterns/${pattern}`, { verdict }),
		readAll: () => call("POST", "/read", { today: localDay() }),
	};
}

/** The day where the writer is, not in Greenwich. */
export const localDay = (date = new Date()) =>
	[date.getFullYear(), date.getMonth() + 1, date.getDate()]
		.map((part) => String(part).padStart(2, "0"))
		.join("-");

async function* pieces(body: ReadableStream<Uint8Array>): AsyncGenerator<Piece> {
	const reader = body.getReader(); // Safari can't loop over a stream.
	const decoder = new TextDecoder();
	let rest = "";
	for (;;) {
		const { done, value } = await reader.read();
		rest += done ? "\n" : decoder.decode(value, { stream: true });
		const lines = rest.split("\n");
		rest = lines.pop() ?? "";
		for (const line of lines) if (line.trim()) yield JSON.parse(line);
		if (done) return;
	}
}
