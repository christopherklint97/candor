import { useState } from "react";
import type { Mood } from "../shared/entry.ts";
import { MOODS, moodName } from "../shared/moods.ts";
import { Button, Sheet, useClose } from "./ui.tsx";

export const moodColour = (mood: number) => `var(--mood-${Math.round(mood) + 4})`;
export const MoodDot = ({ mood }: { mood: Mood }) => (
	<span className="block size-3 rounded-full" style={{ background: moodColour(mood) }} />
);

type Props = { mood: Mood | null; onMood(mood: Mood | null): void; onClosed(): void };
export function MoodSheet({ onClosed, ...rest }: Props) {
	return (
		<Sheet title="How does it feel?" onClosed={onClosed}>
			<MoodPicker {...rest} />
		</Sheet>
	);
}

/** A flower with more and rounder petals the more pleasant it is. */
function flower(mood: number): string {
	const petals = 6;
	const depth = 5 + (mood + 3) * 0.6;
	const points = Array.from({ length: 120 }, (_, i) => {
		const angle = (i / 120) * 2 * Math.PI;
		// Unpleasant is pointed and pleasant is round.
		const wave = Math.cos(petals * angle);
		const sharp = mood < 0 ? Math.sign(wave) * Math.abs(wave) ** (1 - mood * 0.5) : wave;
		const radius = 38 + depth * sharp;
		return `${(50 + radius * Math.sin(angle)).toFixed(1)} ${(50 - radius * Math.cos(angle)).toFixed(1)}`;
	});
	return `M${points.join("L")}Z`;
}

function MoodPicker({ mood, onMood }: Omit<Props, "onClosed">) {
	const close = useClose();
	const [value, setValue] = useState<Mood>(mood ?? 0);
	return (
		<div className="flex flex-col items-center">
			<svg viewBox="0 0 100 100" className="mt-1 size-40" aria-hidden="true">
				<g style={{ fill: moodColour(value), transition: "fill 0.3s" }}>
					<path d={flower(value)} opacity="0.3" />
					<path
						d={flower(value)}
						opacity="0.5"
						transform="translate(50 50) scale(0.76) rotate(30) translate(-50 -50)"
					/>
					<path d={flower(value)} transform="translate(50 50) scale(0.5) translate(-50 -50)" />
				</g>
			</svg>
			<p className="mt-3 text-[1.35rem] font-bold" aria-hidden="true">
				{moodName(value)}
			</p>
			<input
				type="range"
				min={-3}
				max={3}
				step={1}
				value={value}
				aria-label="How pleasant"
				aria-valuetext={moodName(value)}
				onChange={(event) => setValue(MOODS.find((one) => one === Number(event.target.value)) ?? 0)}
				className="mood-range mt-4 w-full"
			/>
			<div className="mb-5 flex w-full justify-between text-[0.8rem] font-medium text-quiet">
				<span>Very unpleasant</span>
				<span>Very pleasant</span>
			</div>
			<Button onClick={() => close(() => onMood(value))}>Save</Button>
			{mood !== null && (
				<Button look="other" className="mt-2" onClick={() => close(() => onMood(null))}>
					Remove
				</Button>
			)}
		</div>
	);
}
