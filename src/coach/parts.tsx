import type { Proof } from "../../shared/coach.ts";
import { show } from "../days.ts";
import { go } from "../nav.ts";
import { Button, Group, Sheet, say, useClose } from "../ui.tsx";
import { coach } from "./here.ts";

/** Where to get help from people. Shown before anything the coach says. */
export function Help() {
	return (
		<aside
			aria-label="Get help now"
			className="mb-4 rounded-[22px] border border-problem/40 bg-card p-4 shadow-card"
		>
			<h3 className="font-semibold">You don’t have to be alone with this</h3>
			<p className="mt-1">
				If you or somebody else may be in danger right now, call{" "}
				<a href="tel:112" className="font-semibold text-accent underline underline-offset-4">
					112
				</a>{" "}
				or the emergency number where you are.
			</p>
			<p className="mt-2">
				In Sweden, Självmordslinjen answers day and night:{" "}
				<a href="tel:90101" className="font-semibold text-accent underline underline-offset-4">
					90101
				</a>
				. In other countries,{" "}
				<a
					href="https://findahelpline.com"
					target="_blank"
					rel="noreferrer"
					className="font-semibold text-accent underline underline-offset-4"
				>
					findahelpline.com
				</a>{" "}
				shows who to call.
			</p>
		</aside>
	);
}

/** The writer's own words that a claim rests on. Each one opens its entry. */
export function Quotes({ proof }: { proof: Proof[] }) {
	return (
		<ul className="mt-2 space-y-1">
			{proof.map(({ entry, day, quote }) => (
				<li key={`${entry} ${quote}`}>
					<button
						type="button"
						onClick={() => go(`entry/${entry}`)}
						className="min-h-[44px] w-full border-l-[3px] border-accent py-1 pl-3 text-left active:opacity-60"
					>
						<span className="block break-words">“{quote}”</span>
						<span className="block text-[0.85rem] text-quiet">{show("short", day)}</span>
					</button>
				</li>
			))}
		</ul>
	);
}

/** What the coach is and what is sent, before it is turned on. */
export function TurnOn({ onClosed, onDone }: { onClosed(): void; onDone?: () => void }) {
	return (
		<Sheet title="The coach" onClosed={onClosed}>
			<Terms onDone={onDone} />
		</Sheet>
	);
}
function Terms({ onDone }: { onDone?: () => void }) {
	const close = useClose();
	const turnOn = async () => {
		const { state } = coach.get();
		if (state && (await coach.save({ on: true, auto: true, goals: state.goals }))) close(onDone);
		else say("Couldn’t turn it on. Is there a network?");
	};
	return (
		<>
			<div className="mb-5 space-y-3">
				<p>
					It answers what you write, and it is honest before it is kind: it says what it sees, with
					your own words as proof, and backs you when you are right.
				</p>
				<p>
					<strong>What is sent:</strong> the text of your entries with their day and mood, and your
					goals, to an AI service that is told to keep nothing. Photos, sound, video and places
					never are.
				</p>
				<p>
					<strong>What it isn’t:</strong> a therapist or a doctor. It can be wrong. It gives no
					diagnosis and is no help in an emergency.
				</p>
			</div>
			<Button onClick={turnOn}>Turn on the coach</Button>
		</>
	);
}

export const NoCoach = () => (
	<Group>
		<p className="p-4 text-quiet">
			There is no key for the coach on the server, so it is off. Everything else works.
		</p>
	</Group>
);
