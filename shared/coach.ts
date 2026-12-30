/** What the coach's part of the server sends to the page. */

export type Message = {
	id: string;
	entry: string;
	from: "coach" | "me";
	text: string;
	at: number;
	/** The entry may be about being in danger: show where to get help. */
	help: boolean;
};

/** A claim about the writer, and the writer's own words that show it. */
export type Proof = { entry: string; day: string; quote: string };
export type Pattern = {
	id: string;
	text: string;
	proof: Proof[];
	/** The writer decides. A wrong one is never claimed again. */
	verdict: "none" | "right" | "wrong";
};

export type Review = {
	id: string;
	kind: "week" | "month";
	/** The first and last day it is about. */
	from: string;
	to: string;
	text: string;
	proof: Proof[];
	at: number;
};

export type CoachState = {
	/** Whether the server has a key at all. */
	ready: boolean;
	on: boolean;
	/** Answer every new entry without being asked. */
	auto: boolean;
	/** Who the writer wants to become, in their own words. */
	goals: string;
	messages: Message[];
	reviews: Review[];
	patterns: Pattern[];
	/** A review is being written right now. Ask again in a few seconds. */
	making: boolean;
	/** Entries whose answer is being written right now, for this window or another. */
	answering: string[];
	/** Entries whose conversation was removed: not answered again without being asked. */
	quiet: string[];
	/** US dollars this calendar month, and the most it may be. */
	spent: number;
	limit: number;
};

/** One line of the answer to POST /api/coach/entries/:id, as JSON. */
export type Piece =
	| { type: "text"; text: string }
	/** The entry may be about being in danger: show where to get help, first. */
	| { type: "help" }
	| { type: "done"; message: Message }
	| { type: "error"; reason: "limit" | "off" | "failed" };
