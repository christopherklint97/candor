import { memo, useEffect, useRef, useState } from "react";
import type { Entry, Journal } from "../shared/entry.ts";
import { moodName } from "../shared/moods.ts";
import { colourOf } from "./colours.ts";
import { show, showDay, showMonth } from "./days.ts";
import { around, journalOf, search, textOf } from "./entries.ts";
import { useJournal } from "./here.ts";
import { Icon } from "./icons.tsx";
import { Mosaic, Sound } from "./Media.tsx";
import { MoodDot } from "./Moods.tsx";
import { go } from "./nav.ts";
import { IconButton, type Item, MoreMenu, Page } from "./ui.tsx";
import { useChosenJournal } from "./useChosenJournal.ts";

export function JournalPage() {
	const { entries, journals, fresh, server, notSaved } = useJournal();
	const [chosen, choose] = useChosenJournal();
	const shown = chosen ? entries.filter((entry) => journalOf(entry, journals) === chosen) : entries;
	const groups: Item[][] = [
		journals.length > 1
			? [
					{ label: "All entries", chosen: !chosen, onChoose: () => choose(null) },
					...journals.map((journal) => ({
						label: journal.name,
						chosen: journal === chosen,
						onChoose: () => choose(journal),
					})),
				]
			: [],
		[
			{ label: "Calendar", icon: "calendar", onChoose: () => go("calendar") },
			{ label: "Starred", icon: "star", onChoose: () => go("starred") },
			{ label: "Recently Deleted", icon: "trash", onChoose: () => go("deleted") },
		],
	];
	return (
		<Page
			title={chosen?.name ?? "Journal"}
			actions={
				<>
					<IconButton icon="search" label="Search" onClick={() => go("search")} />
					<MoreMenu label="More" groups={groups} />
				</>
			}
		>
			{server === "closed" && (
				<Notice>
					The server doesn’t let this login in. What you write stays on this phone. Open Candor with
					the Tailscale account it was set up for.
				</Notice>
			)}
			{notSaved && (
				<Notice>
					This phone can’t save right now. Keep the app open until this message is gone. Perhaps the
					phone is full.
				</Notice>
			)}
			{shown.length ? (
				<EntryList entries={shown} />
			) : fresh && server === "unknown" ? (
				<p className="pt-20 text-center text-quiet">Getting your journal…</p>
			) : (
				<Empty />
			)}
			{fresh && server === "away" && (
				<p className="pt-6 text-center text-[0.95rem] text-balance text-quiet">
					The server doesn’t answer. You can write; older entries come when it does.
				</p>
			)}
		</Page>
	);
}

const Notice = ({ children }: { children: string }) => (
	<p role="alert" className="mb-4 rounded-[18px] bg-accent-soft px-4 py-3 text-[0.95rem]">
		{children}
	</p>
);

function Empty() {
	return (
		<div className="flex min-h-[62dvh] flex-col items-center justify-center text-center">
			<svg viewBox="0 0 120 100" className="mb-6 w-36" aria-hidden="true">
				<rect
					x="22"
					y="20"
					width="62"
					height="70"
					rx="10"
					fill="var(--accent-soft)"
					transform="rotate(-8 53 55)"
				/>
				<rect
					x="36"
					y="14"
					width="62"
					height="70"
					rx="10"
					fill="var(--card)"
					stroke="var(--line)"
					strokeWidth="1.5"
					transform="rotate(5 67 49)"
				/>
				<g transform="rotate(5 67 49)" stroke="var(--line)" strokeWidth="4" strokeLinecap="round">
					<path d="M47 30h22" stroke="var(--accent)" />
					<path d="M47 43h40M47 54h36M47 65h24" />
				</g>
			</svg>
			<h2 className="text-[1.35rem] font-bold">Begin with today</h2>
			<p className="mt-2 max-w-[19rem] text-balance text-quiet">
				A few words are enough. Tap ＋ to write, add a photo or say it out loud.
			</p>
		</div>
	);
}

/** The first ones, and more when the end comes near. */
const STEP = 24;
export function EntryList({ entries, query }: { entries: Entry[]; query?: string }) {
	const { journals } = useJournal();
	const [count, setCount] = useState(STEP);
	const end = useRef<HTMLDivElement>(null);
	const more = count < entries.length;
	// biome-ignore lint/correctness/useExhaustiveDependencies: each new step looks again
	useEffect(() => {
		const { current } = end;
		if (!current) return;
		const watch = new IntersectionObserver(
			([seen]) => seen?.isIntersecting && setCount((count) => count + STEP),
			{ root: current.closest(".screen"), rootMargin: "1200px" },
		);
		watch.observe(current);
		return () => watch.disconnect();
	}, [count, more]);
	const months: { month: string; entries: Entry[] }[] = [];
	for (const entry of entries.slice(0, count)) {
		const month = entry.at.slice(0, 7);
		const last = months.at(-1);
		if (last?.month === month) last.entries.push(entry);
		else months.push({ month, entries: [entry] });
	}
	return (
		<>
			{months.map(({ month, entries }) => (
				<section key={month} className="mb-7">
					<h2 className="mb-2.5 px-1 text-[1.2rem] font-bold">{showMonth(month)}</h2>
					<div className="flex flex-col gap-4">
						{entries.map((entry) => (
							<EntryCard
								key={entry.id}
								entry={entry}
								journal={journals.length > 1 ? journalOf(entry, journals) : undefined}
								query={query}
							/>
						))}
					</div>
				</section>
			))}
			{more && <div ref={end} className="h-10" />}
		</>
	);
}

const EntryCard = memo(function EntryCard({
	entry,
	journal,
	query,
}: {
	entry: Entry;
	journal?: Journal;
	query?: string;
}) {
	const text = query ? around(entry, query) : textOf(entry).slice(0, 500);
	const sounds = entry.media.filter((media) => media.kind === "sound");
	const [firstLine = ""] = text.split("\n");
	return (
		<article className="relative rounded-[24px] bg-card p-2.5 shadow-card has-[>a:active]:opacity-80">
			{/* The link lies over the whole card, under what can be tapped by itself. */}
			<a
				href={`#entry/${entry.id}`}
				onClick={(event) => {
					if (event.metaKey || event.ctrlKey) return;
					event.preventDefault();
					go(`entry/${entry.id}`);
				}}
				className="absolute inset-0 rounded-[24px]"
			>
				<span className="sr-only">
					{entry.title || firstLine.slice(0, 80) || "Entry"}, {showDay(entry.at)}
				</span>
			</a>
			<div className="flex flex-col gap-2 empty:hidden">
				<div className="pointer-events-none empty:hidden">
					<Mosaic media={entry.media} />
				</div>
				{sounds.slice(0, 2).map((media) => (
					<div key={media.id} className="relative">
						<Sound media={media} />
					</div>
				))}
			</div>
			<div className="px-2 pt-2.5 empty:hidden">
				{entry.title && (
					<h3 className="mb-0.5 line-clamp-2 text-[1.12rem] leading-snug font-bold break-words">
						<Marked text={entry.title} query={query} />
					</h3>
				)}
				{text && (
					<p className="line-clamp-5 leading-[1.45] break-words whitespace-pre-line">
						<Marked text={text} query={query} />
					</p>
				)}
			</div>
			<div className="mx-2 mt-3 flex items-center gap-1.5 border-t border-line pt-2.5 pb-1 text-[0.86rem] text-quiet">
				<span className="flex-none">{show("short", entry.at)}</span>
				{journal && (
					<>
						<Dot />
						<span className="flex min-w-0 items-center gap-1.5">
							<span
								className="size-2.5 flex-none rounded-full"
								style={{ background: colourOf(journal) }}
							/>
							<span className="truncate max-[359px]:sr-only">{journal.name}</span>
						</span>
					</>
				)}
				{entry.place && (
					<>
						<Dot />
						<span className="min-w-0 truncate">
							<Marked text={entry.place} query={query} />
						</span>
					</>
				)}
				<span className="ml-auto flex flex-none items-center gap-2 pl-1">
					{entry.mood !== null && (
						<span role="img" aria-label={moodName(entry.mood)}>
							<MoodDot mood={entry.mood} />
						</span>
					)}
					{entry.starred && (
						<span role="img" aria-label="Starred">
							<Icon name="starred" className="size-4 text-star" />
						</span>
					)}
				</span>
			</div>
		</article>
	);
});
const Dot = () => <span aria-hidden="true">·</span>;

function Marked({ text, query }: { text: string; query?: string }) {
	const words = (query ?? "").split(/\s+/).filter(Boolean);
	if (!words.length) return text;
	const any = new RegExp(
		`(${words.map((word) => word.replace(/[^\p{L}\p{N}]/gu, "\\$&")).join("|")})`,
		"giu",
	);
	return text.split(any).map((piece, i) =>
		i % 2 ? (
			// biome-ignore lint/suspicious/noArrayIndexKey: the pieces never move
			<mark key={i} className="rounded-[3px] bg-accent-soft text-ink">
				{piece}
			</mark>
		) : (
			piece
		),
	);
}

export function StarredPage({ onBack }: { onBack(): void }) {
	const { entries } = useJournal();
	const starred = search(entries, "", ["starred"]);
	return (
		<Page title="Starred" onBack={onBack}>
			{starred.length ? (
				<EntryList entries={starred} />
			) : (
				<p className="text-quiet">Star an entry from its “…” menu and you find it here.</p>
			)}
		</Page>
	);
}
