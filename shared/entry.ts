/** What the page and the server both know about an entry. Checked by `readEntry` on the server. */

/** A TipTap document: only paragraphs, headings, lists, quotes and the plain text marks. */
export type Doc = { type: string; text?: string; content?: Doc[]; marks?: { type: string }[] } & {
	attrs?: Record<string, unknown>;
};

export type Media = {
	id: string;
	kind: "photo" | "video" | "sound";
	type: string;
	/** For a photo or video: the size it is shown in, so that nothing jumps when it loads. */
	width?: number;
	height?: number;
	/** For a video or sound. */
	seconds?: number;
};

/** From very unpleasant to very pleasant, as in Apple's State of Mind. */
export type Mood = -3 | -2 | -1 | 0 | 1 | 2 | 3;

export type Entry = {
	id: string;
	journal: string;
	title: string;
	doc: Doc;
	/** The day and time the entry is about, as the writer sees it: 2027-01-04T21:30. No time zone. */
	at: string;
	mood: Mood | null;
	place: string;
	starred: boolean;
	media: Media[];
	/** When it was put in Recently Deleted (ms). Gone for good after 30 days. */
	deleted: number | null;
};

export type Journal = { id: string; name: string; colour: string; order: number; removed: boolean };

/** The words of a document, one line per paragraph: for search, the coach and export. */
export function plainText(doc: Doc): string {
	const lines: string[] = [];
	const walk = (node: Doc): string => {
		if (node.type === "text") return node.text ?? "";
		if (node.type === "hardBreak") return "\n";
		const inside = (node.content ?? []).map(walk).join("");
		if (node.type === "paragraph" || node.type === "heading") lines.push(inside);
		return node.type === "paragraph" || node.type === "heading" ? "" : inside;
	};
	walk(doc);
	return lines.join("\n").trim();
}
