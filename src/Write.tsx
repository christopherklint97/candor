import { Placeholder } from "@tiptap/extension-placeholder";
import { EditorContent, Extension, useEditor, wrappingInputRule } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { MAX_MEDIA, MAX_PLACE, MAX_TITLE, readDoc } from "../shared/check.ts";
import { type Doc, type Entry, type Media, plainText } from "../shared/entry.ts";
import { moodName } from "../shared/moods.ts";
import { useCoach } from "./coach/here.ts";
import { now, show, showShort } from "./days.ts";
import { isEmpty, journalOf } from "./entries.ts";
import { catchUp, catchUpSoon, store, useJournal } from "./here.ts";
import { Icon } from "./icons.tsx";
import { Small, Sound, useFiles, Viewer } from "./Media.tsx";
import { MoodDot, MoodSheet } from "./Moods.tsx";
import { back, swap } from "./nav.ts";
import { addPicture, type Problem } from "./photos.ts";
import { nextPrompt, PROMPTS } from "./prompts.ts";
import { Recorder } from "./Recorder.tsx";
import type { Editing } from "./store.ts";
import { Button, column, MoreMenu, Sheet, say, useClose } from "./ui.tsx";
import { useChosenJournal } from "./useChosenJournal.ts";
import { FormatPanel, Tool } from "./WriteBar.tsx";

/** "1. " begins a list. A year, a date or a phone number with a full stop after it doesn't. */
const NumberedList = Extension.create({
	name: "numberedList",
	addInputRules() {
		const type = this.editor.schema.nodes.orderedList;
		if (!type) return [];
		const getAttributes = ([, start]: RegExpMatchArray) => ({ start: Number(start) });
		return [
			wrappingInputRule({
				find: /^([1-9]\d{0,2})\.\s$/,
				type,
				getAttributes,
				joinPredicate: ([, start], node) => node.childCount + node.attrs.start === Number(start),
			}),
		];
	},
});
/** Whose rules turn what is typed into something else: all but the editor's own numbered list. */
const TYPED = [
	"bold",
	"italic",
	"strike",
	"heading",
	"bulletList",
	"blockquote",
	NumberedList.name,
];
const EXTENSIONS = [
	NumberedList,
	StarterKit.configure({
		heading: { levels: [1, 2, 3] },
		link: false,
		code: false,
		codeBlock: false,
		horizontalRule: false,
		trailingNode: false,
		dropcursor: false,
		gapcursor: false,
	}),
	Placeholder.configure({ placeholder: "Start writing…" }),
];
const EMPTY: Doc = { type: "doc", content: [{ type: "paragraph" }] };
const PROBLEMS: { [problem in Problem]: string } = {
	"too-big": "A video can be at most 100 MB.",
	unreadable: "This file can’t be opened here.",
	"no-room": "There is no room left on this phone.",
};
/** What is typed is on the phone after this long, also when the typing never stops. */
const SAVE_AFTER = 400;

type Open = "format" | "sound" | "place" | "mood" | "prompt" | null;
type Draft = Omit<Entry, "id" | "doc">;

/** Writes in an entry, new or old. `day` is for a new one about another day. */
export function Write({ id, day }: { id: string; day?: string }) {
	const { journals, entries } = useJournal();
	const [chosen] = useChosenJournal();
	const [before] = useState(() => store.entry(id));
	const [draft, setDraft] = useState<Draft>(
		() =>
			before ?? {
				journal: chosen?.id ?? journals[0]?.id ?? "journal",
				title: "",
				at: day ? `${day}T${now().slice(11)}` : now(),
				mood: null,
				place: "",
				starred: false,
				media: [],
				deleted: null,
			},
	);
	const [open, setOpen] = useState<Open>(null);
	const [adding, setAdding] = useState(0);
	const [viewed, setViewed] = useState<string | null>(null);
	const latest = useRef(draft);
	const editing = useRef<Editing | null>(null);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const screen = useRef<HTMLDivElement>(null);
	const picker = useRef<HTMLInputElement>(null);

	const editor = useEditor({
		extensions: EXTENSIONS,
		content: before?.doc ?? EMPTY,
		injectCSS: false,
		enableInputRules: TYPED,
		shouldRerenderOnTransaction: false,
		onUpdate: () => touch(),
		editorProps: {
			attributes: {
				class: "words min-h-[40dvh] pb-8",
				role: "textbox",
				"aria-multiline": "true",
				"aria-label": "Text",
				autocapitalize: "sentences",
			},
			handlePaste(_, event) {
				const pasted = [...(event.clipboardData?.files ?? [])];
				if (!pasted.length) return false;
				void add(pasted);
				return true;
			},
		},
	});

	const flush = useCallback(() => {
		if (timer.current === undefined) return;
		clearTimeout(timer.current);
		timer.current = undefined;
		const open = editing.current;
		if (!open || !editor) return;
		const doc = editor.getJSON() as Doc;
		// What can't be read is kept as it is. The store never loses it, and the server says no.
		const entry = { ...latest.current, id: open.id, doc: readDoc(doc) ?? doc };
		// Nothing is made of an entry that was opened and closed again.
		if (isEmpty(entry) && !store.entry(open.id)) return;
		open.put(entry);
		catchUpSoon();
	}, [editor]);
	const touch = useCallback(() => {
		timer.current ??= setTimeout(flush, SAVE_AFTER);
	}, [flush]);
	function change(about: Partial<Draft>) {
		latest.current = { ...latest.current, ...about };
		setDraft(latest.current);
		touch();
	}

	useEffect(() => {
		const open = store.edit(id);
		editing.current = open;
		document.addEventListener("visibilitychange", flush);
		window.addEventListener("pagehide", flush);
		return () => {
			flush();
			document.removeEventListener("visibilitychange", flush);
			window.removeEventListener("pagehide", flush);
			open.close();
			const entry = store.entry(open.id);
			// Everything was taken out of it again.
			if (entry && isEmpty(entry)) store.remove(open.id);
			void catchUp();
		};
	}, [id, flush]);

	// During the tap that opened this screen, or the iPhone shows no keyboard.
	// This way of focusing never scrolls, and in Safari it also puts the caret where it should be.
	useLayoutEffect(() => {
		if (!editor) return;
		if (before) editor.commands.setTextSelection(editor.state.doc.content.size);
		editor.view.focus();
		screen.current?.scrollTo(0, 0);
	}, [editor, before]);
	// Pictures come at the top. At once: Safari gives up a smooth way there when something is put in.
	const isAdding = adding > 0;
	useLayoutEffect(() => {
		if (isAdding) screen.current?.scrollTo(0, 0);
	}, [isAdding]);
	useEffect(() => {
		const view = window.visualViewport;
		const show = () => {
			if (editor?.isFocused) editor.commands.scrollIntoView();
		};
		view?.addEventListener("resize", show);
		return () => view?.removeEventListener("resize", show);
	}, [editor]);

	async function add(chosen: File[]) {
		const room = MAX_MEDIA - latest.current.media.length;
		if (chosen.length > room) say(`An entry holds at most ${MAX_MEDIA} files.`);
		const taken = chosen.slice(0, room);
		setAdding((adding) => adding + taken.length);
		for (const file of taken) {
			const result = await addPicture(file);
			if (typeof result === "string") say(PROBLEMS[result]);
			else change({ media: [...latest.current.media, result] });
			setAdding((adding) => adding - 1);
		}
	}
	const removeMedia = (id: string) =>
		change({ media: latest.current.media.filter((media) => media.id !== id) });

	function insertPrompt(text: string) {
		if (!editor) return;
		const quote = {
			type: "blockquote",
			content: [{ type: "paragraph", content: [{ type: "text", text }] }],
		};
		const pieces = [quote, { type: "paragraph" }];
		if (editor.isEmpty) editor.commands.setContent(pieces, { emitUpdate: true });
		else editor.commands.insertContentAt(editor.state.doc.content.size, pieces);
		editor.commands.setTextSelection(editor.state.doc.content.size);
		editor.view.focus();
		editor.commands.scrollIntoView();
	}
	const { state: coach } = useCoach();
	/** To the new entry when the coach is about to answer it there. Else back to where one was. */
	function done() {
		flush();
		const entry = store.entry(editing.current?.id ?? "");
		if (!before && entry && plainText(entry.doc) && coach?.ready && coach.on && coach.auto)
			swap(`entry/${entry.id}`);
		else back();
	}
	function moveToDeleted() {
		change({ deleted: Date.now() });
		flush();
		const { id } = editing.current ?? {};
		// The entry itself may lie open under this.
		back(before ? 2 : 1);
		say("Moved to Recently Deleted", {
			label: "Undo",
			run: () => id && store.change(id, { deleted: null }),
		});
	}

	const journal = journalOf({ ...draft, id, doc: EMPTY }, journals);
	const pictures = draft.media.filter((media) => media.kind !== "sound");
	const toggle = (what: Open) => setOpen((open) => (open === what ? null : what));
	if (!editor) return null;
	return (
		<div className="fixed inset-x-0 top-[var(--free-top)] flex h-[var(--free-height)] flex-col bg-page">
			<header className={`pt-safe ${column} flex-none pb-1.5`}>
				<div className="flex min-h-[44px] items-center justify-between gap-2">
					<MoreMenu
						label="More about this entry"
						groups={[
							journals.length > 1
								? journals.map((one) => ({
										label: one.name,
										chosen: one === journal,
										onChoose: () => change({ journal: one.id }),
									}))
								: [],
							[
								{
									label: draft.starred ? "Remove star" : "Star",
									icon: draft.starred ? "starred" : "star",
									onChoose: () => change({ starred: !draft.starred }),
								},
								{ label: "Delete", icon: "trash", danger: true, onChoose: moveToDeleted },
							],
						]}
					/>
					<Moment at={draft.at} onChange={(at) => change({ at })} />
					<button
						type="button"
						onClick={done}
						className="min-h-[44px] rounded-full bg-accent px-4.5 font-semibold text-accent-ink shadow-float active:opacity-70"
					>
						Done
					</button>
				</div>
			</header>
			<div
				ref={screen}
				className="min-h-0 flex-1 overflow-y-auto overscroll-contain mask-t-from-[calc(100%-0.75rem)]"
			>
				<div className={`${column} pt-3`}>
					{(pictures.length > 0 || adding > 0) && (
						<Pictures media={pictures} adding={adding} onOpen={setViewed} onRemove={removeMedia} />
					)}
					<div className="mb-3 flex flex-col gap-2 empty:hidden">
						{draft.media
							.filter((media) => media.kind === "sound")
							.map((media) => (
								<Sound key={media.id} media={media} onRemove={() => removeMedia(media.id)} />
							))}
					</div>
					{/* Both lie in the same place, so the field grows with its text. */}
					<div className="mb-1.5 grid text-[1.45rem] leading-tight font-bold *:col-start-1 *:row-start-1">
						<span aria-hidden="true" className="invisible break-words whitespace-pre-wrap">
							{draft.title}{" "}
						</span>
						<textarea
							value={draft.title}
							rows={1}
							maxLength={MAX_TITLE}
							placeholder="Title"
							aria-label="Title"
							enterKeyHint="next"
							onChange={(event) => change({ title: event.target.value.replace(/\n/g, " ") })}
							onKeyDown={(event) => {
								if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
								event.preventDefault();
								editor.view.focus();
							}}
							className="size-full resize-none overflow-hidden bg-transparent outline-none placeholder:text-quiet"
						/>
					</div>
					{(draft.place || draft.mood !== null) && (
						<div className="mb-3 flex flex-wrap gap-2">
							{draft.place && (
								<Chip icon="pin" text={draft.place} onClick={() => setOpen("place")} />
							)}
							{draft.mood !== null && (
								<MoodChip mood={draft.mood} onClick={() => setOpen("mood")} />
							)}
						</div>
					)}
					<EditorContent editor={editor} />
				</div>
			</div>
			<div
				className={`${column} flex-none pt-1 pb-[max(0.5rem,var(--safe-bottom))] in-data-keyboard:pb-2`}
			>
				{open === "format" && <FormatPanel editor={editor} />}
				<div className="glass rounded-[29px] p-[5px]">
					{open === "sound" ? (
						<Recorder
							onSound={(media) => change({ media: [...latest.current.media, media] })}
							onClose={() => setOpen(null)}
						/>
					) : (
						<div role="toolbar" aria-label="Add" className="flex">
							<FormatButton on={open === "format"} onClick={() => toggle("format")} />
							<Tool label="Photo or video" icon="photo" onClick={() => picker.current?.click()} />
							<Tool label="Record sound" icon="sound" onClick={() => toggle("sound")} />
							<Tool
								label="Place"
								icon="place"
								mark={draft.place !== ""}
								onClick={() => toggle("place")}
							/>
							<Tool
								label="How it feels"
								icon="mood"
								mark={draft.mood !== null}
								onClick={() => toggle("mood")}
							/>
							<Tool label="Prompt" icon="prompt" onClick={() => toggle("prompt")} />
						</div>
					)}
				</div>
			</div>
			<input
				ref={picker}
				type="file"
				accept="image/*,video/*"
				multiple
				hidden
				onChange={(event) => {
					void add([...(event.target.files ?? [])]);
					// So that the same photo can be chosen again.
					event.target.value = "";
				}}
			/>
			{open === "mood" && (
				<MoodSheet
					mood={draft.mood}
					onMood={(mood) => change({ mood })}
					onClosed={() => setOpen(null)}
				/>
			)}
			{open === "place" && (
				<PlaceSheet
					place={draft.place}
					entries={entries}
					onPlace={(place) => change({ place })}
					onClosed={() => setOpen(null)}
				/>
			)}
			{open === "prompt" && <PromptSheet onUse={insertPrompt} onClosed={() => setOpen(null)} />}
			{viewed && <Viewer media={draft.media} first={viewed} onClosed={() => setViewed(null)} />}
		</div>
	);
}

const FormatButton = ({ on, onClick }: { on: boolean; onClick(): void }) => (
	<button
		type="button"
		aria-label="Format"
		aria-pressed={on}
		onMouseDown={(event) => event.preventDefault()}
		onClick={onClick}
		className={`flex h-[44px] min-w-[44px] flex-1 items-center justify-center rounded-full text-[1.15rem] font-semibold active:bg-fill ${on ? "bg-accent-soft text-accent" : ""}`}
	>
		Aa
	</button>
);

/** The day and time. The phone's own picker lies over it, unseen. */
function Moment({ at, onChange }: { at: string; onChange(at: string): void }) {
	return (
		<div className="relative flex min-h-[44px] min-w-0 flex-1 flex-col items-center justify-center rounded-2xl text-center leading-tight has-focus-visible:outline-3 has-focus-visible:outline-accent">
			<span className="max-w-full truncate font-semibold">{showShort(at)}</span>
			<span className="text-[0.82rem] text-quiet">{show("time", at)}</span>
			<input
				type="datetime-local"
				aria-label="Day and time"
				value={at}
				max="9999-12-31T23:59"
				onChange={(event) => {
					const { value } = event.target;
					if (/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(value)) onChange(value.slice(0, 16));
				}}
				onClick={(event) => {
					try {
						event.currentTarget.showPicker();
					} catch {
						// The phone shows it by itself.
					}
				}}
				className="absolute inset-0 size-full min-w-0 appearance-none opacity-0"
			/>
		</div>
	);
}

function Chip({ icon, text, onClick }: { icon: "pin"; text: string; onClick(): void }) {
	return (
		<button
			type="button"
			onClick={onClick}
			className="flex min-h-[36px] max-w-full items-center gap-1.5 rounded-full bg-fill px-3 text-[0.9rem]"
		>
			<Icon name={icon} className="size-4 text-accent" />
			<span className="truncate">{text}</span>
		</button>
	);
}
function MoodChip({ mood, onClick }: { mood: NonNullable<Entry["mood"]>; onClick(): void }) {
	return (
		<button
			type="button"
			onClick={onClick}
			className="flex min-h-[36px] items-center gap-2 rounded-full bg-fill px-3 text-[0.9rem]"
		>
			<MoodDot mood={mood} />
			{moodName(mood)}
		</button>
	);
}

type PicturesProps = {
	media: Media[];
	adding: number;
	onOpen(id: string): void;
	onRemove(id: string): void;
};
/** All pictures in rows, each with a cross. */
function Pictures({ media, adding, onOpen, onRemove }: PicturesProps) {
	useFiles();
	const one = media.length + adding === 1;
	return (
		<div className={`mb-4 grid gap-1.5 ${one ? "" : "grid-cols-3"}`}>
			{media.map((picture) => (
				<div
					key={picture.id}
					className={`relative overflow-hidden rounded-[14px] bg-fill ${one ? "aspect-[3/2]" : "aspect-square"}`}
				>
					<button
						type="button"
						aria-label={picture.kind === "video" ? "Open video" : "Open photo"}
						onClick={() => onOpen(picture.id)}
						className="absolute inset-0"
					>
						<Small media={picture} />
					</button>
					<button
						type="button"
						aria-label={picture.kind === "video" ? "Remove video" : "Remove photo"}
						onClick={() => onRemove(picture.id)}
						className="absolute top-0 right-0 flex size-[44px] items-start justify-end p-1.5"
					>
						<span className="flex size-[26px] items-center justify-center rounded-full bg-black/60 text-white">
							<Icon name="close" className="size-4" />
						</span>
					</button>
				</div>
			))}
			{Array.from({ length: adding }, (_, i) => (
				<div
					// biome-ignore lint/suspicious/noArrayIndexKey: they are all the same
					key={i}
					role="img"
					aria-label="Adding"
					className={`animate-pulse-soft rounded-[14px] bg-fill ${one ? "aspect-[3/2]" : "aspect-square"}`}
				/>
			))}
		</div>
	);
}

type PlaceProps = { place: string; entries: Entry[]; onPlace(place: string): void };
function PlaceSheet({ onClosed, ...rest }: PlaceProps & { onClosed(): void }) {
	return (
		<Sheet title="Place" onClosed={onClosed}>
			<PlacePicker {...rest} />
		</Sheet>
	);
}
function PlacePicker({ place, entries, onPlace }: PlaceProps) {
	const close = useClose();
	const [text, setText] = useState(place);
	// Those of the latest entries first.
	const known = [...new Set(entries.map((entry) => entry.place).filter(Boolean))];
	const wanted = text.trim().toLowerCase();
	const shown = known
		.filter((one) => one !== place && (text === place || one.toLowerCase().includes(wanted)))
		.slice(0, 6);
	const choose = (place: string) => close(() => onPlace(place.trim()));
	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				choose(text);
			}}
		>
			<div className="flex gap-2">
				<input
					data-wants-focus
					value={text}
					maxLength={MAX_PLACE}
					placeholder="Where was it?"
					aria-label="Place"
					autoComplete="off"
					enterKeyHint="done"
					onChange={(event) => setText(event.target.value)}
					className="min-h-[50px] min-w-0 flex-1 rounded-2xl bg-card px-4 outline-offset-0"
				/>
				<button
					type="submit"
					className="min-h-[50px] rounded-2xl bg-accent px-4 font-semibold text-accent-ink"
				>
					Save
				</button>
			</div>
			{shown.length > 0 && (
				<div className="mt-3 divide-y divide-line overflow-hidden rounded-[22px] bg-card">
					{shown.map((one) => (
						<button
							key={one}
							type="button"
							onClick={() => choose(one)}
							className="flex min-h-[48px] w-full items-center gap-3 px-4 py-2 text-left active:bg-fill"
						>
							<Icon name="pin" className="size-5 text-accent" />
							<span className="min-w-0 flex-1 break-words">{one}</span>
						</button>
					))}
				</div>
			)}
			{place && (
				<Button look="other" className="mt-3" onClick={() => choose("")}>
					Remove
				</Button>
			)}
		</form>
	);
}

/** Those that were shown, so that they don't come again soon. Forgotten when the app is closed. */
const seen: number[] = [];
function PromptSheet({ onUse, onClosed }: { onUse(text: string): void; onClosed(): void }) {
	return (
		<Sheet title="A question to begin with" onClosed={onClosed}>
			<PromptPicker onUse={onUse} />
		</Sheet>
	);
}
function PromptPicker({ onUse }: { onUse(text: string): void }) {
	const close = useClose();
	const [at, setAt] = useState(() => seen.at(-1) ?? nextPrompt(seen));
	useEffect(() => {
		if (seen.at(-1) !== at) seen.push(at);
	}, [at]);
	const text = PROMPTS[at] ?? "";
	return (
		<div>
			<p
				aria-live="polite"
				className="mb-4 flex min-h-[9.5rem] items-center justify-center rounded-[22px] bg-card px-6 py-5 text-center text-[1.25rem] leading-snug font-semibold text-balance"
			>
				{text}
			</p>
			<div className="flex flex-col gap-2">
				<Button onClick={() => close(() => onUse(text))}>Write about this</Button>
				<Button look="other" onClick={() => setAt(nextPrompt([...seen, at]))}>
					Another one
				</Button>
			</div>
		</div>
	);
}
