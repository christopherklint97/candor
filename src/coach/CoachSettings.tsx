import { useState } from "react";
import type { CoachState } from "../../shared/coach.ts";
import { Group, Row, Switch, say } from "../ui.tsx";
import { Goals } from "./Goals.tsx";
import { coach, useCoach } from "./here.ts";
import { NoCoach, TurnOn } from "./parts.tsx";

const dollars = (amount: number) => `$${amount.toFixed(2)}`;

/** Turning the coach on and off, and what it may spend. */
export function CoachSettings() {
	const { state } = useCoach();
	const [open, setOpen] = useState<"terms" | "goals" | null>(null);
	if (!state) return null;
	if (!state.ready) return <NoCoach />;
	const { on, auto, goals, spent, limit } = state;
	const save = async (next: Partial<CoachState>) => {
		if (!(await coach.save({ on, auto, goals, ...next })))
			say("Couldn't save. Is there a network?");
	};
	return (
		<>
			<Group
				title="Coach"
				note={
					on
						? `${dollars(spent)} used this month, of at most ${dollars(limit)}. The text of entries is sent with their day and mood, never photos, sound, video or places.`
						: "It answers what you write, and reviews your weeks and months. Nothing is sent while it is off."
				}
			>
				<Switch
					label="Coach"
					on={on}
					onChange={(next) => (next ? setOpen("terms") : void save({ on: false }))}
				/>
				{on && (
					<>
						<Switch
							label="Answer new entries by itself"
							on={auto}
							onChange={(next) => void save({ auto: next })}
						/>
						<Row label="Who I want to become" onClick={() => setOpen("goals")} />
					</>
				)}
			</Group>
			{open === "terms" && <TurnOn onClosed={() => setOpen(null)} />}
			{open === "goals" && <Goals onClosed={() => setOpen(null)} />}
		</>
	);
}
