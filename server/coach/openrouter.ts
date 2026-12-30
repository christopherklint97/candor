export const MODEL = "anthropic/claude-sonnet-5.6";
/** US dollars for a million tokens, only for when the price of an answer never arrives. */
const PRICE = { read: 2, written: 10 };

export type Turn = { role: "user" | "assistant"; text: string };
export type Question = {
	/** Sent first and unchanged for a while, so the host can remember it for a tenth of the price. */
	system: string;
	turns: Turn[];
	maxTokens: number;
	effort: "low" | "medium" | "high";
	onText?: (text: string) => void;
};
export type Answer = { text: string; cost: number };
export type Ask = (question: Question) => Promise<Answer>;

/** `cost` is what the failed try cost all the same. The message never holds text from entries. */
export class AskError extends Error {
	constructor(
		message: string,
		readonly cost = 0,
	) {
		super(message);
	}
}

/** Two minutes without a sign of life is a dead line. A long answer may take longer than that. */
const SILENCE = 120_000;

export function openRouter(key: string, model = MODEL): Ask {
	return async ({ system, turns, maxTokens, effort, onText }) => {
		const stop = new AbortController();
		let timer = setTimeout(() => stop.abort(), SILENCE);
		const remember = { cache_control: { type: "ephemeral" } };
		let text = "";
		let cost: number | null = null;
		/** Rather too much than too little, so that the limit holds. */
		let guess = 0;
		try {
			const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
				method: "POST",
				signal: stop.signal,
				headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
				body: JSON.stringify({
					model,
					stream: true,
					usage: { include: true },
					max_tokens: maxTokens,
					reasoning: { effort },
					// Only hosts that keep nothing, neither to train on nor for a while.
					provider: { zdr: true, data_collection: "deny" },
					messages: [
						{ role: "system", content: [{ type: "text", text: system, ...remember }] },
						...turns.map(({ role, text }, i) => ({
							role,
							content: [{ type: "text", text, ...(i === 0 ? remember : {}) }],
						})),
					],
				}),
			});
			if (!response.ok || !response.body) throw new AskError(`status ${response.status}`);
			const letters = turns.reduce((sum, turn) => sum + turn.text.length, system.length);
			guess = ((letters / 3) * PRICE.read + maxTokens * PRICE.written) / 1e6;
			let finish = "";
			for await (const line of lines(response.body)) {
				clearTimeout(timer);
				timer = setTimeout(() => stop.abort(), SILENCE);
				if (!line.startsWith("data: ") || line === "data: [DONE]") continue;
				const part = JSON.parse(line.slice(6));
				if (part.usage?.cost) cost = part.usage.cost;
				if (part.error) throw new AskError(`error ${part.error.code}`);
				const choice = part.choices?.[0];
				if (choice?.finish_reason) finish = choice.finish_reason;
				const more = choice?.delta?.content;
				if (!more) continue;
				text += more;
				onText?.(more);
			}
			if (finish !== "stop") throw new AskError(`ended with ${finish || "nothing"}`);
			if (!text.trim()) throw new AskError("empty answer");
			return { text: text.trim(), cost: cost ?? guess };
		} catch (error) {
			if (error instanceof AskError) throw new AskError(error.message, cost ?? guess);
			throw new AskError(error instanceof Error ? error.name : "unknown", cost ?? guess);
		} finally {
			clearTimeout(timer);
			stop.abort();
		}
	};
}

async function* lines(body: ReadableStream<Uint8Array>) {
	const decoder = new TextDecoder();
	let rest = "";
	for await (const bytes of body) {
		rest += decoder.decode(bytes, { stream: true });
		const whole = rest.split("\n");
		rest = whole.pop() ?? "";
		yield* whole.map((line) => line.trim());
	}
	if (rest.trim()) yield rest.trim();
}
