import type { Doc, Entry, Journal } from "../shared/entry.ts";
import { moodName } from "../shared/moods.ts";
import type { Store } from "./database.ts";
import type { Media } from "./media.ts";
import { type ZipFile, zip } from "./zip.ts";

const ENDINGS: { [type: string]: string } = {
	"image/jpeg": "jpg",
	"image/png": "png",
	"image/webp": "webp",
	"video/mp4": "mp4",
	"video/quicktime": "mov",
	"video/webm": "webm",
	"audio/mp4": "m4a",
	"audio/webm": "webm",
	"audio/ogg": "ogg",
	"audio/mpeg": "mp3",
	"audio/aac": "aac",
	"audio/wav": "wav",
};

const safe = (text: string) => text.replace(/[&<>"']/g, (letter) => `&#${letter.charCodeAt(0)};`);

const TAGS: { [type: string]: string } = {
	paragraph: "p",
	bulletList: "ul",
	orderedList: "ol",
	listItem: "li",
	blockquote: "blockquote",
	bold: "strong",
	italic: "em",
	strike: "s",
	underline: "u",
};

function html(node: Doc): string {
	if (node.type === "hardBreak") return "<br>";
	if (node.type === "text")
		return (node.marks ?? []).reduce(
			(text, { type }) => {
				const tag = TAGS[type];
				return tag ? `<${tag}>${text}</${tag}>` : text;
			},
			safe(node.text ?? ""),
		);
	const inside = (node.content ?? []).map(html).join("");
	if (node.type === "heading") return `<h3>${inside}</h3>`;
	const tag = TAGS[node.type];
	if (!tag) return inside;
	const start = node.type === "orderedList" ? ` start="${Number(node.attrs?.start ?? 1)}"` : "";
	return `<${tag}${start}>${inside}</${tag}>`;
}

const HEAD = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Journal</title>
<style>
body { font: 17px/1.5 -apple-system, system-ui, sans-serif; max-width: 40rem; margin: 2rem auto; padding: 0 1rem; color: #2c251d; background: #faf6ee }
article { border-top: 1px solid #dcd2c0; padding: 1.5rem 0 }
.about { color: #6b6053; font-size: 15px }
img, video { max-width: 100%; border-radius: 12px }
audio { width: 100% }
blockquote { border-left: 3px solid #dcd2c0; margin-left: 0; padding-left: 1rem }
</style>
<h1>Journal</h1>
`;

type File = { name: string; id: string; date: Date };

function article(entry: Entry, journals: Map<string, string>, files: File[]): string {
	const day = new Date(`${entry.at}Z`).toLocaleString("en-GB", {
		dateStyle: "full",
		timeStyle: "short",
		timeZone: "UTC",
	});
	const about = [
		day,
		journals.get(entry.journal),
		entry.place,
		entry.mood === null ? "" : moodName(entry.mood),
		entry.starred ? "Starred" : "",
	].filter((text) => text);
	const media = entry.media.map(({ id, kind }) => {
		const file = files.find((one) => one.id === id);
		if (!file) return "<p>(a file that never reached the server)</p>";
		if (kind === "photo") return `<p><img loading="lazy" src="${file.name}" alt=""></p>`;
		const tag = kind === "video" ? "video" : "audio";
		return `<p><${tag} controls preload="none" src="${file.name}"></${tag}></p>`;
	});
	const title = entry.title ? `<h2>${safe(entry.title)}</h2>` : "";
	return `<article>\n<p class="about">${about.map((text) => safe(text ?? "")).join(" · ")}</p>\n${title}${media.join("")}${html(entry.doc)}\n</article>\n`;
}

/**
 * The whole journal in one zip file that can be read without this app: a page with everything, the
 * same as JSON, and the photos, sound and video.
 */
export function exportJournal(store: Store, media: Media): AsyncGenerator<Uint8Array> {
	async function* files(): AsyncGenerator<ZipFile> {
		const now = new Date();
		const entries = store.entries();
		const journals = store.journals();
		const names = new Map(journals.map(({ id, name }: Journal) => [id, name]));
		const kept = new Map<string, File>();
		const count = new Map<string, number>();
		for (const { at, media: used } of entries)
			for (const { id, type } of used) {
				if (kept.has(id) || !(await media.has(id))) continue;
				const day = at.slice(0, 10);
				const number = (count.get(day) ?? 0) + 1;
				count.set(day, number);
				const name = `media/${day}-${number}.${ENDINGS[type] ?? "bin"}`;
				kept.set(id, { name, id, date: new Date(`${at}Z`) });
			}
		const all = [...kept.values()];
		const page = Buffer.from(HEAD + entries.map((entry) => article(entry, names, all)).join(""));
		const json = Buffer.from(
			JSON.stringify(
				{
					journals,
					entries: entries.map((entry) => ({
						...entry,
						media: entry.media.map((one) => ({ ...one, file: kept.get(one.id)?.name ?? null })),
					})),
				},
				null,
				"\t",
			),
		);
		yield { name: "journal.html", date: now, size: page.length, read: () => [page] };
		yield { name: "journal.json", date: now, size: json.length, read: () => [json] };
		for (const { name, id, date } of all) {
			const file = await media.open(id);
			if (file) yield { name, date, size: file.size, read: () => file.read(0, file.size - 1) };
		}
	}
	return zip(files());
}
