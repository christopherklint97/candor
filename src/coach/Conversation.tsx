import { useEffect, useRef, useState } from "react";
import { type Entry, plainText } from "../../shared/entry.ts";
import { dayNumber, dayOf, today } from "../days.ts";
import { useJournal } from "../here.ts";
import { useShown } from "../nav.ts";
import { Ask, Button, IconButton, say } from "../ui.tsx";
import { coach, useCoach } from "./here.ts";
import { Help, TurnOn } from "./parts.tsx";

const WHY = {
	limit: "The coach has used what it may this month. It is back on the first.",
	off: "The coach is off.",
	failed: "The coach couldn’t finish its answer.",
	away: "Couldn’t reach the coach.",
};
/** The coach answers by itself only what was just lived, not old entries that are opened again. */
const FRESH_DAYS = 2;

/** The coach's answer to an entry and the conversation about it. */
export function Coach({ entry }: { entry: Entry }) {
	const { state, live } = useCoach();
	const { unsent, refused } = useJournal();
	// Under the writing screen the entry isn't finished yet.
	const reading = useShown().screens.at(-1) === `entry/${entry.id}`;
	const [asking, setAsking] = useState<"terms" | "forget" | null>(null);
	const messages = state?.messages.filter((message) => message.entry === entry.id) ?? [];
	const now = live[entry.id];
	const elsewhere = !now && !!state?.answering.includes(entry.id);
	const waiting = unsent.has(entry.id);
	const words = plainText(entry.doc);
	const wanted =
		reading &&
		state?.ready &&
		state.on &&
		state.auto &&
		!messages.length &&
		!now &&
		!elsewhere &&
		!state.quiet.includes(entry.id) &&
		!coach.hasBegun(entry.id) &&
		!waiting &&
		words &&
		!entry.deleted &&
		dayNumber(today()) - dayNumber(dayOf(entry.at)) <= FRESH_DAYS;
	useEffect(() => {
		if (wanted) coach.begin(entry.id);
	}, [wanted, entry.id]);

	if (!state?.ready || entry.deleted || refused.has(entry.id)) return null;
	if (!messages.length && !now && !elsewhere) {
		if (!words || wanted) return null;
		return (
			<section aria-label="Coach">
				<Button
					look="other"
					disabled={state.on && waiting}
					onClick={() => (state.on ? void coach.answer(entry.id) : setAsking("terms"))}
				>
					{state.on && waiting ? "The coach can answer when this is synced" : "Ask the coach"}
				</Button>
				{asking === "terms" && (
					<TurnOn onClosed={() => setAsking(null)} onDone={() => void coach.answer(entry.id)} />
				)}
			</section>
		);
	}
	// What was just said is in `messages` too, once the server has it.
	const last = messages.at(-1);
	const saidKept = last?.from === "me" && last.text === now?.said;
	return (
		<section aria-label="Coach" className="border-t border-line pt-5">
			{(now?.help || messages.some((message) => message.help)) && <Help />}
			<div className="space-y-4">
				{messages.map((message) => (
					<Said key={message.id} from={message.from} text={message.text} />
				))}
				{now?.said && !saidKept && <Said from="me" text={now.said} />}
				{(elsewhere || (now && !now.failed)) && (
					<div aria-live="polite" aria-busy="true">
						{now?.text ? (
							<Said from="coach" text={now.text} />
						) : (
							<p className="animate-pulse-soft text-quiet">The coach is reading…</p>
						)}
					</div>
				)}
			</div>
			{now?.failed && (
				<div role="status" className="mt-4">
					<p className="mb-2 text-quiet">{WHY[now.failed]}</p>
					{(now.failed === "failed" || now.failed === "away") && (
						<Button look="other" onClick={() => void coach.answer(entry.id)}>
							Try again
						</Button>
					)}
				</div>
			)}
			{state.on && last?.from === "coach" && !now && !elsewhere && <Answer entry={entry.id} />}
			{state.on && last?.from === "me" && !now && !elsewhere && (
				<Button look="other" className="mt-4" onClick={() => void coach.answer(entry.id)}>
					Ask the coach
				</Button>
			)}
			{!now && !elsewhere && (
				<button
					type="button"
					onClick={() => setAsking("forget")}
					className="mt-1 min-h-[44px] text-[0.9rem] text-quiet underline underline-offset-4"
				>
					Remove this conversation
				</button>
			)}
			{asking === "forget" && (
				<Ask
					title="Remove this conversation?"
					text="The entry stays. The coach forgets what was said here."
					action="Remove"
					onAction={async () => {
						if (!(await coach.forget(entry.id))) say("Couldn’t remove it. Is there a network?");
					}}
					onClosed={() => setAsking(null)}
				/>
			)}
		</section>
	);
}

function Said({ from, text }: { from: "coach" | "me"; text: string }) {
	const mine = from === "me";
	return (
		<div className={mine ? "flex justify-end" : ""}>
			<span className="sr-only">{mine ? "You: " : "Coach: "}</span>
			<p
				className={`words whitespace-pre-wrap ${mine ? "max-w-[85%] rounded-[22px] bg-accent-soft px-4 py-2.5" : ""}`}
			>
				{text}
			</p>
		</div>
	);
}

function Answer({ entry }: { entry: string }) {
	const [text, setText] = useState("");
	const field = useRef<HTMLTextAreaElement>(null);
	const send = () => {
		const said = text.trim();
		if (!said) return;
		void coach.answer(entry, said);
		setText("");
		field.current?.blur();
	};
	return (
		<div className="mt-4 flex items-end gap-2">
			<textarea
				ref={field}
				value={text}
				onChange={(event) => setText(event.target.value)}
				rows={1}
				maxLength={4000}
				aria-label="Answer the coach"
				placeholder="Answer"
				className="field-sizing-content max-h-[12rem] min-h-[44px] flex-1 resize-none rounded-[22px] bg-fill px-4 py-2.5 placeholder:text-quiet"
			/>
			<IconButton
				icon="send"
				label="Send"
				look="plain"
				disabled={!text.trim()}
				// Else the keyboard goes away first, the page moves, and the tap misses.
				onPointerDown={(event) => event.preventDefault()}
				onClick={send}
				className="bg-accent text-accent-ink"
			/>
		</div>
	);
}
