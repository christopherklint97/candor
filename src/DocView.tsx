import { Fragment, type ReactNode } from "react";
import type { Doc } from "../shared/entry.ts";

const MARKS: { [type: string]: "strong" | "em" | "u" | "s" } = {
	bold: "strong",
	italic: "em",
	underline: "u",
	strike: "s",
};

function marked({ text, marks = [] }: Doc): ReactNode {
	let drawn: ReactNode = text;
	for (const { type } of marks) {
		const Mark = MARKS[type];
		if (Mark) drawn = <Mark>{drawn}</Mark>;
	}
	return drawn;
}

/** Draws the text of an entry. It knows these parts and no others, so nothing else can get in. */
function draw(node: Doc, key: number): ReactNode {
	const inside = node.content?.map(draw);
	switch (node.type) {
		case "text":
			return <Fragment key={key}>{marked(node)}</Fragment>;
		case "hardBreak":
			return <br key={key} />;
		case "paragraph":
			return <p key={key}>{inside}</p>;
		case "heading":
			return <h3 key={key}>{inside}</h3>;
		case "bulletList":
			return <ul key={key}>{inside}</ul>;
		case "orderedList":
			return (
				<ol key={key} start={Number(node.attrs?.start ?? 1)}>
					{inside}
				</ol>
			);
		case "listItem":
			return <li key={key}>{inside}</li>;
		case "blockquote":
			return <blockquote key={key}>{inside}</blockquote>;
		default:
			return null;
	}
}
export const DocView = ({ doc }: { doc: Doc }) => (
	<div className="words whitespace-pre-wrap">{doc.content?.map(draw)}</div>
);
