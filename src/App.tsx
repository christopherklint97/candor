import { type ReactNode, useEffect, useRef } from "react";
import { CalendarPage } from "./Calendar.tsx";
import { DeletedPage } from "./Deleted.tsx";
import { EntryPage } from "./EntryPage.tsx";
import { useJournal } from "./here.ts";
import { InsightsPage } from "./Insights.tsx";
import { Icon, type IconName } from "./icons.tsx";
import { JournalPage, StarredPage } from "./JournalPage.tsx";
import { JournalsPage } from "./Journals.tsx";
import { LockScreen } from "./LockScreen.tsx";
import { useLocked } from "./lock.ts";
import { back, go, goTab, lastFocused, useShown } from "./nav.ts";
import { SearchPage } from "./Search.tsx";
import { SettingsPage } from "./Settings.tsx";
import { Said, say } from "./ui.tsx";
import { Write } from "./Write.tsx";

export function App() {
	const locked = useLocked();
	// Once open, the journal stays as it is behind the lock: a half-written line, an open photo.
	const opened = useRef(!locked);
	if (!locked) opened.current = true;
	return (
		<>
			{opened.current && <Journal />}
			{locked && <LockScreen />}
		</>
	);
}

function Journal() {
	const { ready, notSaved, bothKept } = useJournal();
	const { tab, screens, leaving } = useShown();
	useEffect(() => {
		if (bothKept) say("An entry was also changed on another device. Both versions are here.");
	}, [bothKept]);
	useEffect(() => {
		const close = (event: KeyboardEvent) => {
			// It closes a sheet by itself, and then not what is under it too.
			if (document.querySelector("dialog[open]")) return;
			if (event.key === "Escape" && !event.defaultPrevented) back();
		};
		window.addEventListener("keydown", close);
		return () => window.removeEventListener("keydown", close);
	}, []);
	if (!ready)
		return notSaved ? (
			<p role="alert" className="p-8 pt-[30dvh] text-center">
				This phone can’t open what it saved. Trying again.
			</p>
		) : null;
	const all = leaving === null ? screens : [...screens, leaving];
	const top = screens.length;
	return (
		<>
			{/* The journal stays where it was scrolled to while another tab is open. */}
			<Screen depth={0} top={top} aside={tab !== ""}>
				<JournalPage />
			</Screen>
			{tab !== "" && (
				<Screen key={tab} depth={0} top={top}>
					{tab === "insights" ? <InsightsPage /> : <SettingsPage />}
				</Screen>
			)}
			<Tabs tab={tab} under={top > 0} />
			{all.map((place, i) => (
				<Screen
					// biome-ignore lint/suspicious/noArrayIndexKey: how deep it lies is what it is
					key={`${i}${place}`}
					depth={i + 1}
					top={top}
					over={place.startsWith("write/") || place === "search" ? "cover" : "push"}
				>
					<Place place={place} />
				</Screen>
			))}
			<Said />
		</>
	);
}

function Place({ place }: { place: string }) {
	const [page, id = "", day] = place.split("/");
	switch (page) {
		case "entry":
			return <EntryPage id={id} />;
		case "write":
			return <Write id={id} day={day} />;
		case "search":
			return <SearchPage />;
		case "calendar":
			return <CalendarPage />;
		case "starred":
			return <StarredPage onBack={() => back()} />;
		case "deleted":
			return <DeletedPage />;
		case "journals":
			return <JournalsPage />;
		default:
			// An address that means nothing.
			return <EntryPage id="" />;
	}
}

type ScreenProps = {
	depth: number;
	top: number;
	over?: "push" | "cover";
	/** Another tab is open. */
	aside?: boolean;
	children: ReactNode;
};
function Screen({ depth, top, over, aside = false, children }: ScreenProps) {
	const screen = useRef<HTMLDivElement>(null);
	const isTop = depth === top && !aside;
	const wasUnder = useRef(false);
	useEffect(() => {
		const { current } = screen;
		if (!isTop) {
			wasUnder.current = depth < top;
			return;
		}
		if (!current || current.contains(document.activeElement)) return;
		const before = wasUnder.current ? lastFocused(depth + 1) : null;
		// Back from the screen on top: to the button that opened it. Never into a text field, which
		// would bring the keyboard.
		const target =
			before instanceof HTMLElement && current.contains(before) && !before.matches("input,textarea")
				? before
				: current.querySelector<HTMLElement>("[data-first]");
		if (over || wasUnder.current) target?.focus({ preventScroll: true });
	}, [isTop, depth, top, over]);
	return (
		<div
			ref={screen}
			className="screen"
			data-over={over}
			data-aside={aside || undefined}
			data-under={depth < top || undefined}
			data-leaving={depth > top || undefined}
			inert={!isTop}
		>
			{children}
		</div>
	);
}

const TABS: [string, string, IconName][] = [
	["", "Journal", "journal"],
	["insights", "Insights", "insights"],
	["settings", "Settings", "settings"],
];
function Tabs({ tab, under }: { tab: string; under: boolean }) {
	return (
		<div
			inert={under}
			className="pointer-events-none fixed inset-x-0 bottom-0 flex items-center justify-center gap-3 bg-linear-to-t from-page to-transparent px-4 pt-6 pb-[max(0.75rem,calc(var(--safe-bottom)-0.4rem))] *:pointer-events-auto"
		>
			<nav aria-label="Main" className="glass flex rounded-[31px] p-[4px]">
				{TABS.map(([id, name, icon]) => (
					<button
						key={id}
						type="button"
						aria-current={id === tab ? "page" : undefined}
						onClick={() => {
							if (id === tab)
								document
									.querySelector(".screen:not([data-aside])")
									?.scrollTo({ top: 0, behavior: "smooth" });
							else goTab(id);
						}}
						className={`flex h-[52px] w-[70px] flex-col items-center justify-center gap-0.5 rounded-[27px] text-[0.68rem] font-semibold min-[360px]:w-[80px] ${id === tab ? "bg-accent-soft text-accent" : ""}`}
					>
						<Icon name={icon} className="size-[23px]" />
						{name}
					</button>
				))}
			</nav>
			{/* On every tab, so that the tabs never move under the thumb. */}
			<button
				type="button"
				aria-label="New entry"
				onClick={() => go(`write/${crypto.randomUUID()}`)}
				className="flex size-[60px] flex-none items-center justify-center rounded-full bg-accent text-accent-ink shadow-float active:opacity-80"
			>
				<Icon name="plus" className="size-7" />
			</button>
		</div>
	);
}
