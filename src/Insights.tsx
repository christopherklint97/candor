import { useMemo, useState } from "react";
import type { Entry } from "../shared/entry.ts";
import { MOODS, moodName } from "../shared/moods.ts";
import { CoachInsights } from "./coach/CoachInsights.tsx";
import { dayNumber, show, streaks, today } from "./days.ts";
import { useJournal } from "./here.ts";
import { moodColour } from "./Moods.tsx";
import { type MoodPoint, moodsOver } from "./moods.ts";
import { Choice, Page } from "./ui.tsx";

export function InsightsPage() {
	const { entries } = useJournal();
	const now = today();
	const { days, weeks, longestDays, longestWeeks, thisYear } = useMemo(
		() => streaks(entries, now),
		[entries, now],
	);
	return (
		<Page title="Insights">
			<div className="mb-4 grid grid-cols-2 gap-3">
				<Tile
					title="In a row"
					value={weeks}
					unit={weeks === 1 ? "week" : "weeks"}
					note={`Longest: ${longestWeeks}`}
				/>
				<Tile
					title="In a row"
					value={days}
					unit={days === 1 ? "day" : "days"}
					note={`Longest: ${longestDays}`}
				/>
				<Tile
					title="This year"
					value={thisYear}
					unit={thisYear === 1 ? "day written" : "days written"}
				/>
				<Tile
					title="In all"
					value={entries.length}
					unit={entries.length === 1 ? "entry" : "entries"}
				/>
			</div>
			<MoodOverTime entries={entries} now={now} />
			{/* The coach's reviews, patterns and goals. Everything here is in src/coach/. */}
			<CoachInsights />
		</Page>
	);
}

type TileProps = { title: string; value: number; unit: string; note?: string };
const Tile = ({ title, value, unit, note }: TileProps) => (
	<section className="flex min-h-[8.2rem] flex-col rounded-[24px] bg-card p-4 shadow-card">
		<h2 className="text-[0.9rem] font-semibold text-quiet">{title}</h2>
		<p className="mt-auto leading-tight">
			<span className="block font-rounded text-[2.3rem] leading-none font-bold">
				{value.toLocaleString("en")}
			</span>
			<span className="font-medium">{unit}</span>
		</p>
		{note && <p className="mt-0.5 text-[0.85rem] text-quiet">{note}</p>}
	</section>
);

const SPANS = { month: [30, 1], season: [91, 1], year: [364, 7] } as const;
type Span = keyof typeof SPANS;
const W = 320;
const H = 150;
const EDGE = 9;

function MoodOverTime({ entries, now }: { entries: Entry[]; now: string }) {
	const [span, setSpan] = useState<Span>("month");
	const [picked, setPicked] = useState<string | null>(null);
	const [length, step] = SPANS[span];
	const points = useMemo(() => moodsOver(entries, now, length, step), [entries, now, length, step]);
	const point = points.find((one) => one.day === picked);
	const x = (at: number) => EDGE + ((W - 2 * EDGE) * at) / (length - step);
	const y = (mood: number) => H / 2 - (mood / 3) * (H / 2 - EDGE);
	/** A line only between points that are near each other: it says nothing about a long gap. */
	const near = Math.max(step * 2, Math.ceil(length / 12));
	const line = points
		.map((one, i) => {
			const before = points[i - 1];
			const joined = before && one.at - before.at <= near;
			return `${joined ? "L" : "M"}${x(one.at).toFixed(1)} ${y(one.mood).toFixed(1)}`;
		})
		.join("");
	const about = (one: MoodPoint) =>
		`${moodName(MOODS[Math.round(one.mood) + 3] ?? 0)}, ${step === 7 ? "week from " : ""}${show("short", one.day)}`;
	function pick(clientX: number, box: DOMRect) {
		const at = ((clientX - box.left) / box.width) * W;
		const nearest = points.toSorted((a, b) => Math.abs(x(a.at) - at) - Math.abs(x(b.at) - at))[0];
		setPicked(nearest?.day ?? null);
	}
	const start = dayNumber(now) - length + 1;
	return (
		<section className="mb-7 rounded-[24px] bg-card p-4 shadow-card">
			<h2 className="font-bold">How it felt</h2>
			<p className="mb-3 min-h-[1.4em] text-[0.9rem] text-quiet" role="status">
				{point
					? about(point)
					: points.length
						? step === 7
							? "The average of each week"
							: "Tap a dot to see the day"
						: "Add how it feels to an entry and it shows here."}
			</p>
			<div className="flex gap-2">
				<div className="flex w-[4.6rem] flex-none flex-col justify-between py-0.5 text-[0.75rem] leading-tight text-quiet">
					<span>Very pleasant</span>
					<span>Neutral</span>
					<span>Very unpleasant</span>
				</div>
				<svg
					viewBox={`0 0 ${W} ${H}`}
					className="min-w-0 flex-1 touch-pan-y"
					role="img"
					aria-label={`How it felt, ${points.length} points. The same as a list follows.`}
					onPointerDown={(event) =>
						pick(event.clientX, event.currentTarget.getBoundingClientRect())
					}
					onPointerMove={(event) =>
						pick(event.clientX, event.currentTarget.getBoundingClientRect())
					}
				>
					{[-3, 0, 3].map((mood) => (
						<line
							key={mood}
							x1="0"
							x2={W}
							y1={y(mood)}
							y2={y(mood)}
							stroke="var(--line)"
							strokeWidth="1"
							strokeDasharray={mood ? undefined : "3 4"}
						/>
					))}
					{point && (
						<line
							x1={x(point.at)}
							x2={x(point.at)}
							y1="0"
							y2={H}
							stroke="var(--quiet)"
							strokeWidth="1"
						/>
					)}
					<path
						d={line}
						fill="none"
						stroke="var(--quiet)"
						strokeOpacity="0.45"
						strokeWidth="2"
						strokeLinejoin="round"
					/>
					{points.map((one) => (
						<circle
							key={one.day}
							cx={x(one.at)}
							cy={y(one.mood)}
							r={one === point ? 7.5 : length > 60 && step === 1 ? 4.5 : 5.5}
							fill={moodColour(one.mood)}
							stroke="var(--card)"
							strokeWidth="2"
						/>
					))}
				</svg>
			</div>
			<div className="mt-1 mb-4 flex justify-between pl-[5.1rem] text-[0.78rem] text-quiet">
				<span>{show("short", new Date(start * 86_400_000).toISOString().slice(0, 10))}</span>
				<span>Today</span>
			</div>
			<ul className="sr-only">
				{points.map((one) => (
					<li key={one.day}>{about(one)}</li>
				))}
			</ul>
			<Choice
				label="Time shown"
				options={[
					["month", "30 days"],
					["season", "3 months"],
					["year", "Year"],
				]}
				value={span}
				onChoose={(span) => {
					setSpan(span);
					setPicked(null);
				}}
			/>
		</section>
	);
}
