import { useState } from "react";
import { Button, Sheet, say, useClose } from "../ui.tsx";
import { coach } from "./here.ts";

/** Who the writer wants to become. The coach holds what they write against it. */
export const Goals = ({ onClosed }: { onClosed(): void }) => (
	<Sheet title="Who I want to become" onClosed={onClosed}>
		<Field />
	</Sheet>
);

function Field() {
	const close = useClose();
	const [goals, setGoals] = useState(coach.get().state?.goals ?? "");
	const save = async () => {
		const { state } = coach.get();
		if (state && (await coach.save({ on: state.on, auto: state.auto, goals: goals.trim() })))
			close();
		else say("Couldn't save. Is there a network?");
	};
	return (
		<>
			<p className="mb-3 text-quiet">
				In your own words. What do you want more of, what do you want to stop, and why does it
				matter?
			</p>
			<textarea
				data-wants-focus
				value={goals}
				onChange={(event) => setGoals(event.target.value)}
				rows={6}
				maxLength={4000}
				aria-label="Who I want to become"
				className="mb-3 w-full resize-none rounded-2xl bg-card p-4"
			/>
			<Button onClick={save}>Save</Button>
		</>
	);
}
