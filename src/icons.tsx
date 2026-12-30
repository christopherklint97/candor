/** Simple line icons, drawn on 24 × 24. */
const LINES = {
	journal: "M6 3.5h11a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6zM6 3.5v17M9.5 8.5h6M9.5 12h4",
	insights: "M4 19.5h16M7 16v-4M12 16V6M17 16v-7",
	settings:
		"M4 7h9M17 7h3M4 17h3M11 17h9M15 4.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4zM9 14.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z",
	plus: "M12 5v14M5 12h14",
	search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.3 15.3 20 20",
	send: "M12 19.5V5M5.5 11 12 4.5l6.5 6.5",
	back: "M14.5 5 8 12l6.5 7",
	forward: "M9.5 5 16 12l-6.5 7",
	close: "M6 6l12 12M18 6 6 18",
	check: "M5 12.5 10 17.5 19.5 7",
	calendar:
		"M5 5.5h14a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1zM4 10h16M8 3.5v4M16 3.5v4",
	star: "M12 3.8l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z",
	trash: "M4.5 6.5h15M9.5 6.5V4h5v2.5M6.5 6.5 7.4 20h9.2l.9-13.5M10 10.5v6M14 10.5v6",
	pencil: "M4.5 19.5l1-4.2L16.2 4.6a1.5 1.5 0 0 1 2.1 0l1.1 1.1a1.5 1.5 0 0 1 0 2.1L8.7 18.5z",
	photo:
		"M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18V6A1.5 1.5 0 0 1 5 4.5zM3.5 16l5-5 4.5 4.5M12 14.5l3-3 5.5 5.5M8.5 7.6a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2z",
	sound: "M4 10.5v3M8 7v10M12 4v16M16 8v8M20 10.5v3",
	place:
		"M12 20.5s6.5-5.9 6.5-10.8a6.5 6.5 0 0 0-13 0c0 4.9 6.5 10.8 6.5 10.8zM12 7.3a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8z",
	mood: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM8.3 14c.9 1.4 2.2 2.1 3.7 2.1s2.8-.7 3.7-2.1M9 9.3v.9M15 9.3v.9",
	prompt:
		"M9.2 17.5h5.6M10 20.5h4M12 3.5a6 6 0 0 0-3.6 10.8c.6.5.9 1.1.9 1.8v1.4h5.4v-1.4c0-.7.3-1.3.9-1.8A6 6 0 0 0 12 3.5z",
	bullets: "M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01",
	numbers:
		"M10 6.5h10M10 12h10M10 17.5h10M4 5l1.3-.7V8.5M3.8 13.6c.2-.8 2.2-.9 2.2.3 0 .9-2.2 1.6-2.2 2.8H6.2",
	quote: "M5 5v14M9.5 8h10M9.5 12h10M9.5 16h6",
	lock: "M6.5 11h11a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zM8 11V8a4 4 0 0 1 8 0v3",
	export: "M12 14.5V4M8.5 7 12 3.7 15.5 7M7 10.5H5.5v9.5h13v-9.5H17",
	restore: "M4.5 5v5h5M5 10a7.5 7.5 0 1 1-.5 4",
	pause: "M8.5 6v12M15.5 6v12",
} as const;
const SHAPES = {
	more: "M5 10.3a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4zM12 10.3a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4zM19 10.3a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4z",
	starred: LINES.star,
	play: "M7.5 4.6v14.8a.8.8 0 0 0 1.2.7l11.6-7.4a.8.8 0 0 0 0-1.4L8.7 3.9a.8.8 0 0 0-1.2.7z",
	stop: "M7.5 6h9A1.5 1.5 0 0 1 18 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 16.5v-9A1.5 1.5 0 0 1 7.5 6z",
	pin: "M12 21s7-6.3 7-11.4a7 7 0 0 0-14 0C5 14.7 12 21 12 21zm0-8.8a2.6 2.6 0 1 1 0-5.2 2.6 2.6 0 0 1 0 5.2z",
} as const;
export type IconName = keyof typeof LINES | keyof typeof SHAPES;

export function Icon({ name, className = "size-6" }: { name: IconName; className?: string }) {
	const line = name in LINES;
	return (
		<svg
			viewBox="0 0 24 24"
			aria-hidden="true"
			className={`flex-none ${className}`}
			fill={line ? "none" : "currentColor"}
			stroke={line ? "currentColor" : "none"}
			strokeWidth={1.8}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d={line ? LINES[name as keyof typeof LINES] : SHAPES[name as keyof typeof SHAPES]} />
		</svg>
	);
}
