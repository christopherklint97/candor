import { useState } from "react";
import type { Pattern, Review } from "../../shared/coach.ts";
import { show } from "../days.ts";
import { Button, Group, Row, say } from "../ui.tsx";
import { Goals } from "./Goals.tsx";
import { coach, useCoach } from "./here.ts";
import { Quotes } from "./parts.tsx";

/** The coach's reviews, the patterns it sees and the writer's goals. */
export function CoachInsights() {
	const { state } = useCoach();
	const [older, setOlder] = useState(false);
	const [goals, setGoals] = useState(false);
	if (!state?.ready || (!state.on && !state.reviews.length && !state.patterns.length)) return null;
	const reviews = state.reviews.toSorted((a, b) => b.to.localeCompare(a.to) || b.at - a.at);
	const patterns = state.patterns.filter((pattern) => pattern.verdict !== "wrong");
	return (
		<>
			<Group title="Who I want to become">
				<Row label={state.goals || "Write your goals"} onClick={() => setGoals(true)} />
			</Group>
			{goals && <Goals onClosed={() => setGoals(false)} />}
			<section className="mb-7">
				<h2 className="mb-2 px-4 text-[0.9rem] font-semibold text-quiet">Reviews</h2>
				{state.making && (
					<p role="status" className="mb-3 animate-pulse-soft px-4 text-quiet">
						The coach is reading your entries…
					</p>
				)}
				{reviews.slice(0, older ? undefined : 1).map((review) => (
					<ReviewCard key={review.id} review={review} />
				))}
				{!reviews.length && !state.making && (
					<p className="px-4 text-quiet">
						The first one comes after a week with at least two entries.
					</p>
				)}
				{reviews.length > 1 && !older && (
					<Button look="other" onClick={() => setOlder(true)}>
						Earlier reviews ({reviews.length - 1})
					</Button>
				)}
			</section>
			{patterns.length > 0 && (
				<section className="mb-7">
					<h2 className="mb-2 px-4 text-[0.9rem] font-semibold text-quiet">Patterns</h2>
					{patterns.map((pattern) => (
						<PatternCard key={pattern.id} pattern={pattern} />
					))}
				</section>
			)}
			{state.on && (
				<Button
					look="other"
					disabled={state.making}
					className="mb-7"
					onClick={async () => {
						if (!(await coach.readAll()))
							say("Couldn’t start. Are there enough entries, and a network?");
					}}
				>
					Read everything now
				</Button>
			)}
		</>
	);
}

const card = "mb-3 rounded-[22px] bg-card p-4 shadow-card";

function ReviewCard({ review }: { review: Review }) {
	return (
		<article className={card}>
			<h3 className="font-semibold">
				{review.kind === "week" ? "Week" : "Everything"}, {show("short", review.from)} –{" "}
				{show("short", review.to)}
			</h3>
			<p className="words mt-2 whitespace-pre-wrap">{review.text}</p>
			<Quotes proof={review.proof} />
		</article>
	);
}

function PatternCard({ pattern }: { pattern: Pattern }) {
	const judge = async (verdict: Pattern["verdict"]) => {
		if (!(await coach.judge(pattern.id, verdict))) return say("Couldn’t save. Is there a network?");
		if (verdict === "wrong")
			say("The coach won’t claim it again.", {
				label: "Undo",
				run: () => void coach.judge(pattern.id, "none"),
			});
	};
	const right = pattern.verdict === "right";
	return (
		<article className={card}>
			<p className="words">{pattern.text}</p>
			<Quotes proof={pattern.proof} />
			<div className="mt-3 flex gap-2">
				<Button
					look={right ? "main" : "other"}
					aria-pressed={right}
					onClick={() => void judge(right ? "none" : "right")}
				>
					That’s right
				</Button>
				<Button look="other" onClick={() => void judge("wrong")}>
					That’s wrong
				</Button>
			</div>
		</article>
	);
}
