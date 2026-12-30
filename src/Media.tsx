import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Media } from "../shared/entry.ts";
import { addressOf, smallOf } from "./files.ts";
import { files } from "./here.ts";
import { Icon } from "./icons.tsx";
import { FullScreen, IconButton, useClose } from "./ui.tsx";

export const useFiles = () => useSyncExternalStore(files.subscribe, files.get);

/** Where to get a file: from this phone when it is here, else from the server. */
function useAddress(name: string): string | null {
	useFiles();
	const here = files.isHere(name);
	const [mine, setMine] = useState<{ name: string; url: string } | null>(() => {
		const url = files.ready(name);
		return url ? { name, url } : null;
	});
	useEffect(() => {
		if (!here) return;
		let gone = false;
		let taken = false;
		void files.take(name).then((url) => {
			if (!url) return;
			if (gone) return files.letGo(name);
			taken = true;
			setMine({ name, url });
		});
		return () => {
			gone = true;
			if (taken) files.letGo(name);
		};
	}, [name, here]);
	// What is on the screen stays when the phone lets go of its copy after sending it.
	if (mine?.name === name) return mine.url;
	return here ? null : addressOf(name);
}

/** Counts up when the network is back, to try again what failed. */
function useOnline() {
	const [tries, setTries] = useState(0);
	useEffect(() => {
		const again = () => setTries((tries) => tries + 1);
		window.addEventListener("online", again);
		return () => window.removeEventListener("online", again);
	}, []);
	return tries;
}

const NotHere = ({ small }: { small?: boolean }) => (
	<span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-fill p-2 text-center text-[0.8rem] leading-tight text-quiet">
		<Icon name="photo" className="size-6" />
		{!small && "Waiting for the network"}
	</span>
);

export const lengthOf = (seconds: number) =>
	`${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** The little picture of a photo or video. Falls back to the whole photo. */
export function Small({ media, fit = "cover" }: { media: Media; fit?: "cover" | "contain" }) {
	const small = useAddress(smallOf(media.id));
	const whole = useAddress(media.id);
	const online = useOnline();
	const [failed, setFailed] = useState({ online: -1, times: 0 });
	const times = failed.online === online ? failed.times : 0;
	const canBeWhole = media.kind === "photo";
	const src = times === 0 ? small : times === 1 && canBeWhole ? whole : null;
	return (
		<>
			{src && (
				<img
					key={`${src}${online}`}
					src={src}
					alt={media.kind === "photo" ? "" : "Video"}
					decoding="async"
					draggable={false}
					onError={() => setFailed({ online, times: times + 1 })}
					className={`absolute inset-0 size-full ${fit === "cover" ? "object-cover" : "object-contain"}`}
				/>
			)}
			{times > (canBeWhole ? 1 : 0) && <NotHere />}
			{media.kind === "video" && (
				<span className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-black/60 py-1 pr-2.5 pl-2 text-[0.75rem] font-semibold text-white">
					<Icon name="play" className="size-3.5" />
					{media.seconds ? lengthOf(media.seconds) : "Video"}
				</span>
			)}
			{media.kind === "video" && files.isUnsent(media.id) && (
				<span className="absolute top-2 left-2 rounded-full bg-black/60 px-2.5 py-1 text-[0.75rem] font-semibold text-white">
					Not sent yet
				</span>
			)}
		</>
	);
}

/** Up to five pictures in one block, with the first the biggest. */
const LAYOUTS: { [count: number]: { box: string; tiles: string[] } } = {
	2: { box: "aspect-[2/1] grid-cols-2", tiles: [] },
	3: { box: "aspect-[3/2] grid-cols-3 grid-rows-2", tiles: ["col-span-2 row-span-2"] },
	4: {
		box: "aspect-[3/2] grid-cols-4 grid-rows-2",
		tiles: ["col-span-2 row-span-2", "col-span-2"],
	},
	5: { box: "aspect-[2/1] grid-cols-4 grid-rows-2", tiles: ["col-span-2 row-span-2"] },
};

/** `onOpen` makes each picture a button. Without it the block is only to look at. */
export function Mosaic({ media, onOpen }: { media: Media[]; onOpen?: (id: string) => void }) {
	const pictures = media.filter((one) => one.kind !== "sound");
	const [first] = pictures;
	if (!first) return null;
	const shown = pictures.slice(0, 5);
	const layout = LAYOUTS[shown.length];
	const tile = (one: Media, i: number, className: string) => {
		const more = i === 4 ? pictures.length - 5 : 0;
		const inside = (
			<>
				<Small media={one} />
				{more > 0 && (
					<span className="absolute inset-0 flex items-center justify-center bg-black/45 text-[1.3rem] font-semibold text-white">
						+{more}
					</span>
				)}
			</>
		);
		const look = `relative overflow-hidden bg-fill ${className}`;
		if (!onOpen)
			return (
				<div key={one.id} className={look}>
					{inside}
				</div>
			);
		return (
			<button
				key={one.id}
				type="button"
				aria-label={`Open ${one.kind} ${i + 1} of ${pictures.length}`}
				onClick={(event) => {
					event.stopPropagation();
					onOpen(one.id);
				}}
				className={look}
			>
				{inside}
			</button>
		);
	};
	if (!layout) {
		// One alone keeps its own shape, within reason: a tall photo would fill the whole screen.
		const shape = Math.min(
			2,
			Math.max(onOpen ? 0.8 : 1.15, (first.width || 3) / (first.height || 2)),
		);
		return (
			<div className="overflow-hidden rounded-[16px]" style={{ aspectRatio: shape }}>
				{tile(first, 0, "block size-full")}
			</div>
		);
	}
	return (
		<div className={`grid gap-[3px] overflow-hidden rounded-[16px] ${layout.box}`}>
			{shown.map((one, i) => tile(one, i, layout.tiles[i] ?? ""))}
		</div>
	);
}

/** One at a time: starting a sound stops the one before. */
let playing: HTMLAudioElement | null = null;

export function Sound({ media, onRemove }: { media: Media; onRemove?: () => void }) {
	const src = useAddress(media.id);
	const online = useOnline();
	const audio = useRef<HTMLAudioElement>(null);
	const [state, setState] = useState<"still" | "playing" | "failed">("still");
	const [at, setAt] = useState(0);
	const length = media.seconds ?? 0;
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new network is a new chance
	useEffect(() => setState((state) => (state === "failed" ? "still" : state)), [online]);
	useEffect(() => {
		const { current } = audio;
		return () => {
			current?.pause();
			if (playing === current) playing = null;
		};
	}, []);
	async function toggle() {
		const { current } = audio;
		if (!current || !src) return;
		if (state === "playing") return current.pause();
		playing?.pause();
		playing = current;
		if (state === "failed") current.load();
		try {
			await current.play();
		} catch (error) {
			// Stopped again before it began: not a failure.
			if (!(error instanceof DOMException && error.name === "AbortError")) setState("failed");
		}
	}
	return (
		<div className="flex min-h-[58px] items-center gap-3 rounded-[16px] bg-fill px-2.5 py-1.5">
			{src && (
				// biome-ignore lint/a11y/useMediaCaption: a recording of the writer has no captions
				<audio
					ref={audio}
					src={src}
					preload="none"
					onPlay={() => setState("playing")}
					onPause={() => setState("still")}
					onEnded={() => setAt(0)}
					onError={() => setState("failed")}
					onTimeUpdate={(event) => setAt(event.currentTarget.currentTime)}
				/>
			)}
			<button
				type="button"
				aria-label={state === "playing" ? "Pause" : "Play recording"}
				onClick={(event) => {
					event.stopPropagation();
					void toggle();
				}}
				className="flex size-[44px] flex-none items-center justify-center rounded-full bg-accent text-accent-ink active:opacity-70"
			>
				<Icon name={state === "playing" ? "pause" : "play"} className="size-5" />
			</button>
			{state === "failed" ? (
				<p className="flex-1 text-[0.9rem] text-quiet">Waiting for the network</p>
			) : (
				<div className="h-[5px] flex-1 overflow-hidden rounded-full bg-quiet/25">
					<div
						className="h-full rounded-full bg-accent"
						style={{ width: `${length ? Math.min(100, (100 * at) / length) : 0}%` }}
					/>
				</div>
			)}
			<span className="text-[0.9rem] text-quiet tabular-nums">
				{lengthOf(state === "playing" || at ? at : length)}
			</span>
			{onRemove && (
				<IconButton
					icon="close"
					label="Remove recording"
					look="plain"
					className="-mr-2 -ml-2 text-quiet"
					onClick={onRemove}
				/>
			)}
		</div>
	);
}

/** The pictures of an entry, one on each screen. */
export function Viewer({
	media,
	first,
	onClosed,
}: {
	media: Media[];
	first: string;
	onClosed(): void;
}) {
	return (
		<FullScreen label="Photos and videos" onClosed={onClosed}>
			<ViewerRow pictures={media.filter((one) => one.kind !== "sound")} first={first} />
		</FullScreen>
	);
}
function ViewerRow({ pictures, first }: { pictures: Media[]; first: string }) {
	const close = useClose();
	const row = useRef<HTMLDivElement>(null);
	const [at, setAt] = useState(() =>
		Math.max(
			0,
			pictures.findIndex((one) => one.id === first),
		),
	);
	const start = useRef(at);
	useLayoutEffect(() => {
		row.current?.scrollTo({ left: start.current * row.current.clientWidth, behavior: "instant" });
	}, []);
	return (
		<>
			<div
				ref={row}
				onScroll={({ currentTarget }) =>
					setAt(Math.round(currentTarget.scrollLeft / currentTarget.clientWidth))
				}
				className="flex size-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden [scrollbar-width:none]"
			>
				{pictures.map((one, i) => (
					<div key={one.id} className="relative size-full flex-none snap-center">
						{Math.abs(i - at) < 2 && <Whole media={one} shown={i === at} />}
					</div>
				))}
			</div>
			<div className="pt-safe pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between px-3">
				<span className="w-[44px]" />
				{pictures.length > 1 && (
					<span className="rounded-full bg-black/50 px-3 py-1 text-[0.9rem] tabular-nums">
						{at + 1} of {pictures.length}
					</span>
				)}
				<IconButton
					icon="close"
					label="Close"
					look="plain"
					className="pointer-events-auto bg-black/50"
					onClick={() => close()}
				/>
			</div>
		</>
	);
}
function Whole({ media, shown }: { media: Media; shown: boolean }) {
	const src = useAddress(media.id);
	const online = useOnline();
	const [ready, setReady] = useState(false);
	const [failed, setFailed] = useState(-1);
	const video = useRef<HTMLVideoElement>(null);
	useEffect(() => {
		if (!shown) video.current?.pause();
	}, [shown]);
	const bad = failed === online;
	if (media.kind === "video")
		return (
			<div className="absolute inset-x-0 inset-y-[calc(var(--safe-top)+4rem)]">
				{src && !bad && (
					// biome-ignore lint/a11y/useMediaCaption: a video of the writer has no captions
					<video
						ref={video}
						key={online}
						src={src}
						controls
						playsInline
						preload="metadata"
						onError={() => setFailed(online)}
						className="size-full object-contain"
					/>
				)}
				{bad && (
					<>
						<Small media={media} fit="contain" />
						<p className="absolute inset-0 m-auto h-fit w-fit rounded-full bg-black/70 px-4 py-2">
							Waiting for the network
						</p>
					</>
				)}
			</div>
		);
	return (
		<>
			{!ready && <Small media={media} fit="contain" />}
			{src && !bad && (
				<img
					key={online}
					src={src}
					alt=""
					draggable={false}
					onLoad={() => setReady(true)}
					onError={() => setFailed(online)}
					className={`absolute inset-0 size-full object-contain ${ready ? "" : "opacity-0"}`}
				/>
			)}
		</>
	);
}
