import type { Editor } from "@tiptap/react";
import { useEditorState } from "@tiptap/react";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons.tsx";

/** Keeps the focus in the text, and with it the keyboard on the screen. */
const stay = { onPointerDown: (event: React.PointerEvent) => event.preventDefault() };
const stayToo = { onMouseDown: (event: React.MouseEvent) => event.preventDefault() };

type ToolProps = {
	label: string;
	icon: IconName;
	on?: boolean;
	mark?: boolean;
	onClick(): void;
};
export function Tool({ label, icon, on, mark, onClick }: ToolProps) {
	return (
		<button
			type="button"
			aria-label={label}
			aria-pressed={on}
			{...stayToo}
			onClick={onClick}
			className={`flex h-[44px] min-w-[44px] flex-1 items-center justify-center rounded-full active:bg-fill ${on ? "bg-accent-soft text-accent" : ""}`}
		>
			<span className="relative">
				<Icon name={icon} />
				{mark && <span className="absolute -right-1 -bottom-1 size-1.5 rounded-full bg-accent" />}
			</span>
		</button>
	);
}

export function FormatPanel({ editor }: { editor: Editor }) {
	const on = useEditorState({
		editor,
		selector: ({ editor }) => ({
			bold: editor.isActive("bold"),
			italic: editor.isActive("italic"),
			underline: editor.isActive("underline"),
			strike: editor.isActive("strike"),
			heading: editor.isActive("heading"),
			bullets: editor.isActive("bulletList"),
			numbers: editor.isActive("orderedList"),
			quote: editor.isActive("blockquote"),
		}),
	});
	const run = () => editor.chain();
	return (
		<div
			{...stay}
			className="glass mb-2 grid gap-2 rounded-[26px] p-2 min-[480px]:grid-cols-2"
			role="toolbar"
			aria-label="Format"
		>
			<Segment>
				<Format label="Bold" on={on.bold} onClick={() => run().toggleBold().run()}>
					<span className="font-bold">B</span>
				</Format>
				<Format label="Italic" on={on.italic} onClick={() => run().toggleItalic().run()}>
					<span className="font-serif italic">I</span>
				</Format>
				<Format label="Underline" on={on.underline} onClick={() => run().toggleUnderline().run()}>
					<span className="underline underline-offset-2">U</span>
				</Format>
				<Format label="Strikethrough" on={on.strike} onClick={() => run().toggleStrike().run()}>
					<span className="line-through">S</span>
				</Format>
			</Segment>
			<Segment>
				<Format
					label="Heading"
					on={on.heading}
					onClick={() => run().toggleHeading({ level: 2 }).run()}
				>
					<span className="text-[1.1rem] font-bold">H</span>
				</Format>
				<Format label="List" on={on.bullets} onClick={() => run().toggleBulletList().run()}>
					<Icon name="bullets" />
				</Format>
				<Format
					label="Numbered list"
					on={on.numbers}
					onClick={() => run().toggleOrderedList().run()}
				>
					<Icon name="numbers" />
				</Format>
				<Format label="Quote" on={on.quote} onClick={() => run().toggleBlockquote().run()}>
					<Icon name="quote" />
				</Format>
			</Segment>
		</div>
	);
}
const Segment = ({ children }: { children: ReactNode }) => (
	<div className="flex gap-[2px] overflow-hidden rounded-[18px]">{children}</div>
);
function Format({
	label,
	on,
	onClick,
	children,
}: {
	label: string;
	on: boolean;
	onClick(): void;
	children: ReactNode;
}) {
	return (
		<button
			type="button"
			aria-label={label}
			aria-pressed={on}
			{...stayToo}
			onClick={onClick}
			className={`flex h-[44px] flex-1 items-center justify-center text-[1.05rem] ${on ? "bg-accent text-accent-ink" : "bg-fill active:opacity-60"}`}
		>
			{children}
		</button>
	);
}
