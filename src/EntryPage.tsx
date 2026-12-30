import { useState } from "react";
import type { Entry } from "../shared/entry.ts";
import { moodName } from "../shared/moods.ts";
import { Coach } from "./coach/Conversation.tsx";
import { colourOf } from "./colours.ts";
import { DocView } from "./DocView.tsx";
import { show, showDay } from "./days.ts";
import { journalOf, textOf } from "./entries.ts";
import { store, useJournal } from "./here.ts";
import { Icon } from "./icons.tsx";
import { Mosaic, Sound, Viewer } from "./Media.tsx";
import { MoodDot } from "./Moods.tsx";
import { back, go } from "./nav.ts";
import { Button, column, IconButton, MoreMenu, say, TopBar } from "./ui.tsx";

export function EntryPage({ id }: { id: string }) {
	useJournal();
	const entry = store.entry(id);
	if (entry) return <Read entry={entry} />;
	return (
		<>
			<TopBar scrolled={false} onBack={() => back()} />
			<p className={`${column} pt-10 text-center text-quiet`}>This entry is gone.</p>
		</>
	);
}

export function deleteEntry({ id }: Entry) {
	store.change(id, { deleted: Date.now() });
	say("Moved to Recently Deleted", {
		label: "Undo",
		run: () => store.change(id, { deleted: null }),
	});
}

function Read({ entry }: { entry: Entry }) {
	const { journals, refused } = useJournal();
	const [viewed, setViewed] = useState<string | null>(null);
	const { id, title, media, place, mood, starred, deleted } = entry;
	const journal = journalOf(entry, journals);
	const edit = () => go(`write/${id}`);
	return (
		<>
			<TopBar scrolled onBack={() => back()}>
				{deleted === null && (
					<>
						<IconButton icon="pencil" label="Edit" onClick={edit} />
						<MoreMenu
							label="More about this entry"
							groups={[
								journals.length > 1
									? journals.map((one) => ({
											label: one.name,
											chosen: one === journal,
											onChoose: () => store.change(id, { journal: one.id }),
										}))
									: [],
								[
									{
										label: starred ? "Remove star" : "Star",
										icon: starred ? "starred" : "star",
										onChoose: () => store.change(id, { starred: !starred }),
									},
									{
										label: "Delete",
										icon: "trash",
										danger: true,
										onChoose: () => {
											deleteEntry(entry);
											back();
										},
									},
								],
							]}
						/>
					</>
				)}
			</TopBar>
			<div className={`${column} pb-[calc(3rem+var(--safe-bottom))]`}>
				<article>
					<Mosaic media={media} onOpen={setViewed} />
					<header className="pt-4">
						<h1
							tabIndex={-1}
							data-first
							className={
								title
									? "text-[1.75rem] leading-tight font-bold text-balance break-words"
									: "sr-only"
							}
						>
							{title || `Entry of ${showDay(entry.at)}`}
						</h1>
						<p className="mt-1.5 text-[0.95rem] text-quiet">
							{showDay(entry.at)}, {show("time", entry.at)}
						</p>
						<div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[0.95rem] text-quiet empty:hidden">
							{journals.length > 1 && journal && (
								<span className="flex items-center gap-2">
									<span className="size-3 rounded-full" style={{ background: colourOf(journal) }} />
									{journal.name}
								</span>
							)}
							{place && (
								<span className="flex items-center gap-1.5">
									<Icon name="pin" className="size-4 text-accent" />
									{place}
								</span>
							)}
							{mood !== null && (
								<span className="flex items-center gap-2">
									<MoodDot mood={mood} />
									{moodName(mood)}
								</span>
							)}
							{starred && (
								<span className="flex">
									<Icon name="starred" className="size-4 text-star" />
									<span className="sr-only">Starred</span>
								</span>
							)}
						</div>
					</header>
					<div className="mt-4 flex flex-col gap-2 empty:hidden">
						{media
							.filter((one) => one.kind === "sound")
							.map((one) => (
								<Sound key={one.id} media={one} />
							))}
					</div>
					{textOf(entry) && (
						// The pencil at the top does the same for a keyboard and a screen reader.
						// biome-ignore lint/a11y/noStaticElementInteractions: see above
						// biome-ignore lint/a11y/useKeyWithClickEvents: see above
						<div
							className="mt-4 cursor-text"
							onClick={() => {
								// Marking words to copy them is not a wish to write.
								if (deleted === null && !getSelection()?.toString()) edit();
							}}
						>
							<DocView doc={entry.doc} />
						</div>
					)}
				</article>
				{refused.has(id) && (
					<p role="alert" className="mt-6 rounded-[18px] bg-accent-soft px-4 py-3 text-[0.95rem]">
						The server can’t take this entry, so it is only on this phone. It is too big, or has too
						many quotes and lists inside each other. Split it in two.
					</p>
				)}
				{deleted === null ? (
					<section className="mt-8">
						{/* The coach's answer and the conversation. Everything here is in src/coach/. */}
						<Coach entry={entry} />
					</section>
				) : (
					<Button
						className="mt-8"
						onClick={() => {
							store.change(id, { deleted: null });
							back();
						}}
					>
						Put back
					</Button>
				)}
			</div>
			{viewed && <Viewer media={media} first={viewed} onClosed={() => setViewed(null)} />}
		</>
	);
}
