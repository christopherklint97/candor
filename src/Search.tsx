import { useDeferredValue, useLayoutEffect, useRef, useState } from "react";
import { type Filter, search } from "./entries.ts";
import { useJournal } from "./here.ts";
import { Icon, type IconName } from "./icons.tsx";
import { EntryList } from "./JournalPage.tsx";
import { back } from "./nav.ts";
import { column } from "./ui.tsx";

const FILTERS: [Filter, string, IconName][] = [
	["photo", "Photos", "photo"],
	["video", "Videos", "play"],
	["sound", "Sound", "sound"],
	["starred", "Starred", "star"],
];

export function SearchPage() {
	const { entries } = useJournal();
	const [query, setQuery] = useState("");
	const [filters, setFilters] = useState<Filter[]>([]);
	const field = useRef<HTMLInputElement>(null);
	// The typing goes first; the list may come a moment later.
	const wanted = useDeferredValue(query.trim());
	const asked = wanted !== "" || filters.length > 0;
	const found = asked ? search(entries, wanted, filters) : [];
	useLayoutEffect(() => field.current?.focus({ preventScroll: true }), []);
	return (
		<>
			<search className={`pt-safe sticky top-0 z-10 block bg-page pb-3`}>
				<div className={column}>
					<div className="flex items-center gap-1">
						<label className="flex min-h-[46px] min-w-0 flex-1 items-center gap-2 rounded-full bg-fill pr-1 pl-3.5">
							<Icon name="search" className="size-5 text-quiet" />
							<input
								ref={field}
								value={query}
								placeholder="Search your entries"
								aria-label="Search your entries"
								enterKeyHint="search"
								autoComplete="off"
								onChange={(event) => setQuery(event.target.value)}
								onKeyDown={(event) => {
									// Puts the keyboard away, to see more of what was found.
									if (event.key === "Enter") event.currentTarget.blur();
								}}
								className="min-h-[46px] min-w-0 flex-1 bg-transparent outline-none placeholder:text-quiet"
							/>
							{query && (
								<button
									type="button"
									aria-label="Clear"
									onClick={() => {
										setQuery("");
										field.current?.focus({ preventScroll: true });
									}}
									className="flex size-[44px] items-center justify-center text-quiet"
								>
									<Icon name="close" className="size-5" />
								</button>
							)}
						</label>
						<button
							type="button"
							onClick={() => back()}
							className="min-h-[44px] flex-none pl-2.5 font-semibold text-accent"
						>
							Close
						</button>
					</div>
					<div className="-mx-4 mt-2.5 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
						{FILTERS.map(([id, name, icon]) => {
							const on = filters.includes(id);
							return (
								<button
									key={id}
									type="button"
									aria-pressed={on}
									onClick={() =>
										setFilters(on ? filters.filter((one) => one !== id) : [...filters, id])
									}
									className={`flex min-h-[44px] flex-none items-center gap-1.5 rounded-full px-3.5 text-[0.92rem] font-medium ${on ? "bg-accent text-accent-ink" : "bg-card shadow-card"}`}
								>
									<Icon name={icon} className="size-4.5" />
									{name}
								</button>
							);
						})}
					</div>
				</div>
			</search>
			<div className={`${column} pt-1 pb-[calc(2rem+var(--safe-bottom)+var(--keyboard))]`}>
				<p
					role="status"
					className={asked && found.length ? "sr-only" : "pt-14 text-center text-quiet"}
				>
					{!asked
						? "Look for words, or places you wrote about."
						: found.length
							? `${found.length} found`
							: "Nothing found."}
				</p>
				{found.length > 0 && <EntryList key={wanted + filters} entries={found} query={wanted} />}
			</div>
		</>
	);
}
