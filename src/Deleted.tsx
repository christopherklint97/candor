import { useState } from "react";
import type { Entry } from "../shared/entry.ts";
import { KEEP_DELETED } from "../shared/sync.ts";
import { show } from "./days.ts";
import { textOf } from "./entries.ts";
import { store, useJournal } from "./here.ts";
import { back, go } from "./nav.ts";
import { Ask, Page } from "./ui.tsx";

const daysLeft = ({ deleted }: Entry) =>
	Math.max(1, Math.ceil(((deleted ?? 0) + KEEP_DELETED - Date.now()) / 86_400_000));

export function DeletedPage() {
	const { deleted } = useJournal();
	const [asked, setAsked] = useState<Entry[] | null>(null);
	return (
		<Page
			title="Recently Deleted"
			onBack={() => back()}
			about={
				<p className="mb-5 text-[0.95rem] text-quiet">
					{deleted.length
						? "Entries stay here for 30 days. After that they are gone for good."
						: "Nothing here. What you delete stays here for 30 days."}
				</p>
			}
		>
			<div className="flex flex-col gap-3">
				{deleted.map((entry) => (
					<article key={entry.id} className="rounded-[22px] bg-card p-4 shadow-card">
						<button
							type="button"
							className="block w-full text-left"
							onClick={() => go(`entry/${entry.id}`)}
						>
							<span className="line-clamp-2 font-semibold break-words">
								{entry.title || textOf(entry).slice(0, 200) || "Without words"}
							</span>
							<span className="mt-1 block text-[0.9rem] text-quiet">
								{show("short", entry.at)} · {daysLeft(entry)}{" "}
								{daysLeft(entry) === 1 ? "day" : "days"} left
							</span>
						</button>
						<div className="mt-3 flex gap-2">
							<button
								type="button"
								onClick={() => store.change(entry.id, { deleted: null })}
								className="min-h-[44px] flex-1 rounded-2xl bg-fill font-semibold"
							>
								Put back
							</button>
							<button
								type="button"
								onClick={() => setAsked([entry])}
								className="min-h-[44px] flex-1 rounded-2xl bg-fill font-semibold text-problem"
							>
								Delete
							</button>
						</div>
					</article>
				))}
			</div>
			{deleted.length > 1 && (
				<button
					type="button"
					onClick={() => setAsked(deleted)}
					className="mt-5 min-h-[44px] w-full font-semibold text-problem"
				>
					Delete all
				</button>
			)}
			{asked && (
				<Ask
					title={
						asked.length === 1 ? "Delete for good?" : `Delete ${asked.length} entries for good?`
					}
					text="This can’t be undone."
					action="Delete"
					onAction={() => {
						for (const entry of asked) store.remove(entry.id);
					}}
					onClosed={() => setAsked(null)}
				/>
			)}
		</Page>
	);
}
