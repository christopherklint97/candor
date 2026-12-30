import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Entry } from "../shared/entry.ts";
import { dayFrom, dayNumber, dayOf, show, showDay, today, weekday } from "./days.ts";
import { textOf } from "./entries.ts";
import { useJournal } from "./here.ts";
import { Icon } from "./icons.tsx";
import { back, go } from "./nav.ts";
import { Button, column, Sheet, TopBar, useClose } from "./ui.tsx";

const LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

/** Every month from the first entry to this one, or the last entry when that is later. */
function monthsOf(entries: Entry[], thisMonth: string): string[] {
	const all = [thisMonth, ...entries.map((entry) => entry.at.slice(0, 7))].sort();
	const [first = thisMonth] = all;
	const last = all.at(-1) ?? thisMonth;
	const months: string[] = [];
	// A year typed wrong must not make a list of thousands.
	for (let month = last; month >= first && months.length < 600; ) {
		months.unshift(month);
		month = dayFrom(dayNumber(`${month}-01`) - 1).slice(0, 7);
	}
	return months;
}

export function CalendarPage() {
	const { entries } = useJournal();
	const now = today();
	const end = useRef<HTMLDivElement>(null);
	const [chosen, setChosen] = useState<string | null>(null);
	const days = useMemo(() => Map.groupBy(entries, (entry) => dayOf(entry.at)), [entries]);
	const months = useMemo(() => monthsOf(entries, now.slice(0, 7)), [entries, now]);
	useLayoutEffect(() => {
		const screen = end.current?.closest(".screen");
		screen?.scrollTo({ top: screen.scrollHeight, behavior: "instant" });
	}, []);
	const open = useCallback(
		(day: string) => {
			const [only, ...more] = days.get(day) ?? [];
			if (only && !more.length) go(`entry/${only.id}`);
			else setChosen(day);
		},
		[days],
	);
	return (
		<>
			<TopBar scrolled title="Calendar" onBack={() => back()} />
			<h1 className="sr-only" tabIndex={-1} data-first>
				Calendar
			</h1>
			<div className={`${column} pb-[calc(2rem+var(--safe-bottom))]`}>
				{months.map((month) => (
					<Month
						key={month}
						month={month}
						written={[...days.keys()].filter((day) => day.startsWith(month)).join()}
						now={now}
						onOpen={open}
					/>
				))}
				<div ref={end} />
			</div>
			{chosen && (
				<Sheet title={showDay(chosen, now)} onClosed={() => setChosen(null)}>
					<Day day={chosen} entries={days.get(chosen) ?? []} />
				</Sheet>
			)}
		</>
	);
}

type MonthProps = { month: string; written: string; now: string; onOpen(day: string): void };
const Month = memo(function Month({ month, written, now, onOpen }: MonthProps) {
	const first = `${month}-01`;
	const start = dayNumber(first);
	const days: string[] = [];
	for (let i = 0; i < 31; i++) {
		const day = dayFrom(start + i);
		if (day.startsWith(month)) days.push(day);
	}
	const has = new Set(written.split(","));
	return (
		<section className="mb-6 [contain-intrinsic-size:auto_330px] [content-visibility:auto]">
			<h2 className="mb-2 px-1 text-[1.2rem] font-bold">{show("monthYear", first)}</h2>
			<div className="rounded-[24px] bg-card px-2 py-3 shadow-card">
				<div
					className="grid grid-cols-7 text-center text-[0.75rem] font-semibold text-quiet"
					aria-hidden="true"
				>
					{LETTERS.map((letter, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: the days of the week never move
						<span key={i}>{letter}</span>
					))}
				</div>
				<div className="mt-1 grid grid-cols-7">
					{days.map((day, i) => {
						const filled = has.has(day);
						const isToday = day === now;
						return (
							<button
								key={day}
								type="button"
								disabled={day > now && !filled}
								aria-label={`${show("full", day)}${filled ? ", written" : ""}`}
								aria-current={isToday ? "date" : undefined}
								onClick={() => onOpen(day)}
								style={i === 0 ? { gridColumnStart: weekday(day) + 1 } : undefined}
								className="flex h-[46px] items-center justify-center active:opacity-60 disabled:text-quiet/60"
							>
								<span
									className={`flex size-[38px] items-center justify-center rounded-full tabular-nums ${filled ? "bg-accent font-semibold text-accent-ink" : ""} ${isToday ? "ring-2 ring-accent ring-offset-2 ring-offset-card" : ""}`}
								>
									{Number(day.slice(8))}
								</span>
							</button>
						);
					})}
				</div>
			</div>
		</section>
	);
});

function Day({ day, entries }: { day: string; entries: Entry[] }) {
	const close = useClose();
	return (
		<>
			{entries.length > 0 ? (
				<div className="mb-3 divide-y divide-line overflow-hidden rounded-[22px] bg-card">
					{entries.map((entry) => (
						<button
							key={entry.id}
							type="button"
							onClick={() => close(() => go(`entry/${entry.id}`))}
							className="flex min-h-[56px] w-full items-center gap-3 px-4 py-2.5 text-left active:bg-fill"
						>
							<span className="min-w-0 flex-1">
								<span className="line-clamp-2 font-medium break-words">
									{entry.title || textOf(entry).slice(0, 120) || "Without words"}
								</span>
								<span className="text-[0.85rem] text-quiet">{show("time", entry.at)}</span>
							</span>
							<Icon name="forward" className="size-4 text-quiet" />
						</button>
					))}
				</div>
			) : (
				<p className="mb-4 text-center text-quiet">Nothing written about this day.</p>
			)}
			<Button onClick={() => close(() => go(`write/${crypto.randomUUID()}/${day}`))}>
				Write about this day
			</Button>
		</>
	);
}
