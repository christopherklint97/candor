import type { Doc, Entry, Journal, Media, Mood } from "./entry.ts";
import { MAX_ENTRY_LETTERS } from "./sync.ts";

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_DEPTH = 40;
const MAX_NODES = 50_000;
export const MAX_TITLE = 500;
export const MAX_PLACE = 200;
export const MAX_MEDIA = 60;

export const isId = (value: unknown): value is string =>
	typeof value === "string" && ID.test(value);

type Fields = { [name: string]: unknown };
const isFields = (value: unknown): value is Fields =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown, max: number): value is string =>
	typeof value === "string" && value.length <= max;
const isNumber = (value: unknown, max: number): value is number =>
	typeof value === "number" && value >= 0 && value <= max;

/** The types of file each kind may have. */
export const TYPES = {
	photo: ["image/jpeg", "image/png", "image/webp"],
	video: ["video/mp4", "video/quicktime", "video/webm"],
	sound: ["audio/mp4", "audio/webm", "audio/ogg", "audio/mpeg", "audio/aac", "audio/wav"],
};

const INLINE = ["text", "hardBreak"];
const BLOCKS = ["paragraph", "heading", "bulletList", "orderedList", "blockquote"];
/** What may be inside what. */
const INSIDE: { [type: string]: string[] } = {
	doc: BLOCKS,
	blockquote: BLOCKS,
	bulletList: ["listItem"],
	orderedList: ["listItem"],
	listItem: BLOCKS,
	paragraph: INLINE,
	heading: INLINE,
	hardBreak: [],
};
const MARKS = ["bold", "italic", "strike", "underline"];

/** A copy of the document with only what is known in it, or null when it holds anything else. */
export function readDoc(value: unknown): Doc | null {
	let nodes = 0;
	function read(node: unknown, allowed: string[], depth: number): Doc | null {
		if (!isFields(node) || depth > MAX_DEPTH || ++nodes > MAX_NODES) return null;
		const { type } = node;
		if (typeof type !== "string" || !allowed.includes(type)) return null;
		if (type === "text") {
			if (typeof node.text !== "string" || !node.text) return null;
			const marks = node.marks ?? [];
			if (!Array.isArray(marks)) return null;
			const names = marks.map((mark) => (isFields(mark) ? mark.type : null));
			if (names.some((name) => typeof name !== "string" || !MARKS.includes(name))) return null;
			// Always in one order, so that the same text is the same bytes.
			const used = MARKS.filter((name) => names.includes(name)).map((name) => ({ type: name }));
			return { type, text: node.text, ...(used.length ? { marks: used } : {}) };
		}
		const doc: Doc = { type };
		const attrs = isFields(node.attrs) ? node.attrs : {};
		if (type === "heading") {
			if (attrs.level !== 1 && attrs.level !== 2 && attrs.level !== 3) return null;
			doc.attrs = { level: attrs.level };
		}
		if (type === "orderedList") {
			// Whatever was pasted: a strange number is no reason to refuse the words.
			const start = Math.trunc(Number(attrs.start ?? 1)) || 0;
			doc.attrs = { start: Math.min(Math.max(start, 0), Number.MAX_SAFE_INTEGER) };
		}
		if (node.content !== undefined) {
			if (!Array.isArray(node.content)) return null;
			const content: Doc[] = [];
			for (const child of node.content) {
				const good = read(child, INSIDE[type] ?? [], depth + 1);
				if (!good) return null;
				content.push(good);
			}
			if (content.length) doc.content = content;
		}
		return doc;
	}
	return read(value, ["doc"], 0);
}

function readMedia(value: unknown): Media | null {
	if (!isFields(value) || !isId(value.id)) return null;
	const { id, kind, type, width, height, seconds } = value;
	if (kind !== "photo" && kind !== "video" && kind !== "sound") return null;
	if (typeof type !== "string" || !TYPES[kind].includes(type)) return null;
	const media: Media = { id, kind, type };
	if (width !== undefined || height !== undefined) {
		if (!isNumber(width, 50_000) || !isNumber(height, 50_000)) return null;
		Object.assign(media, { width, height });
	}
	if (seconds !== undefined) {
		if (!isNumber(seconds, 1e6)) return null;
		media.seconds = seconds;
	}
	return media;
}

/** A day and time that exists, without a time zone. */
export function isMoment(value: unknown): value is string {
	if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)) return false;
	const time = new Date(`${value}Z`);
	return !Number.isNaN(time.getTime()) && time.toISOString().startsWith(value);
}

/**
 * The entry with only what is known in it, always in the same order: so two are the same when
 * their JSON is. Null when something is wrong or it is too big.
 */
export function readEntry(value: unknown): Entry | null {
	if (!isFields(value) || !isId(value.id) || !isId(value.journal)) return null;
	const { id, journal, title, at, mood, place, starred, deleted } = value;
	if (!isText(title, MAX_TITLE) || !isText(place, MAX_PLACE) || !isMoment(at)) return null;
	if (mood !== null && ![-3, -2, -1, 0, 1, 2, 3].includes(mood as number)) return null;
	if (typeof starred !== "boolean") return null;
	if (deleted !== null && !isNumber(deleted, 1e15)) return null;
	if (!Array.isArray(value.media) || value.media.length > MAX_MEDIA) return null;
	const doc = readDoc(value.doc);
	const media = value.media.map(readMedia).filter((one) => one !== null);
	if (!doc || media.length < value.media.length) return null;
	const entry: Entry = {
		id,
		journal,
		title,
		doc,
		at,
		mood: mood as Mood | null,
		place,
		starred,
		media,
		deleted,
	};
	return JSON.stringify(entry).length > MAX_ENTRY_LETTERS ? null : entry;
}

export function readJournal(value: unknown): Journal | null {
	if (!isFields(value) || !isId(value.id)) return null;
	const { id, name, colour, order, removed } = value;
	if (!isText(name, 100) || !isText(colour, 20) || typeof removed !== "boolean") return null;
	if (!isNumber(order, 1e6)) return null;
	return { id, name, colour, order, removed };
}

/** Both must come from `readEntry`. */
export const same = (a: Entry | null, b: Entry | null) =>
	a === b || (a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b));
