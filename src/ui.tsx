import {
	type ComponentProps,
	createContext,
	type ReactNode,
	useContext,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { Icon, type IconName } from "./icons.tsx";

export function IconButton({
	icon,
	label,
	className = "",
	look = "glass",
	...rest
}: { icon: IconName; label: string; look?: "glass" | "plain" } & ComponentProps<"button">) {
	return (
		<button
			type="button"
			aria-label={label}
			{...rest}
			className={`flex size-[44px] flex-none items-center justify-center rounded-full active:opacity-60 disabled:opacity-40 ${look === "glass" ? "glass" : ""} ${className}`}
		>
			<Icon name={icon} />
		</button>
	);
}

const LOOKS = {
	main: "bg-accent text-accent-ink",
	other: "bg-fill text-ink",
	danger: "bg-fill text-problem",
};
export function Button({
	look = "main",
	className = "",
	...rest
}: ComponentProps<"button"> & { look?: keyof typeof LOOKS }) {
	return (
		<button
			type="button"
			{...rest}
			className={`min-h-[50px] w-full rounded-2xl px-4 py-2 font-semibold active:opacity-70 disabled:opacity-50 ${LOOKS[look]} ${className}`}
		/>
	);
}

/** Room at both sides, and never wider than is good to read. */
export const column = "mx-auto w-full max-w-[42rem] px-[max(1rem,env(safe-area-inset-left))]";

type PageProps = {
	title: string;
	/** Without one there is no way back: it is a tab. */
	onBack?: () => void;
	actions?: ReactNode;
	children: ReactNode;
	/** Shown under the big title. */
	about?: ReactNode;
};
/** A page with a big title that moves into the bar when the page is scrolled, as on the iPhone. */
export function Page({ title, onBack, actions, about, children }: PageProps) {
	const big = useRef<HTMLHeadingElement>(null);
	const [scrolled, setScrolled] = useState(false);
	useEffect(() => {
		const screen = big.current?.closest(".screen");
		if (!screen) return;
		const look = () => setScrolled(screen.scrollTop > (onBack ? 44 : 30));
		look();
		screen.addEventListener("scroll", look, { passive: true });
		return () => screen.removeEventListener("scroll", look);
	}, [onBack]);
	return (
		<>
			<TopBar scrolled={scrolled} title={title} onBack={onBack}>
				{actions}
			</TopBar>
			<div className={`${column} pb-[calc(6.5rem+var(--safe-bottom))]`}>
				<h1
					ref={big}
					tabIndex={-1}
					data-first
					className={`font-bold tracking-tight text-balance break-words ${onBack ? "pt-1 pb-4 text-[1.75rem] leading-tight" : "-mt-[53px] min-h-[46px] pr-[108px] pb-5 text-[2.1rem] leading-[46px]"}`}
				>
					{title}
				</h1>
				{about}
				{children}
			</div>
		</>
	);
}

export function TopBar({
	scrolled,
	title,
	onBack,
	children,
}: {
	scrolled: boolean;
	title?: string;
	onBack?: () => void;
	children?: ReactNode;
}) {
	return (
		<div className="pointer-events-none sticky top-0 z-10">
			<div
				aria-hidden="true"
				className={`absolute inset-x-0 top-0 -bottom-4 transition-opacity duration-200 ${scrolled ? "" : "opacity-0"}`}
				style={{
					background: "linear-gradient(var(--page) 60%, transparent)",
				}}
			/>
			<div className={`pt-safe relative pb-2 ${column}`}>
				<div className="flex min-h-[44px] items-center gap-2 *:pointer-events-auto">
					{onBack && <IconButton icon="back" label="Back" onClick={onBack} />}
					<p
						aria-hidden="true"
						className={`pointer-events-none! min-w-0 flex-1 truncate font-semibold transition-opacity duration-200 ${onBack ? "text-center" : ""} ${scrolled ? "" : "opacity-0"}`}
					>
						{title}
					</p>
					{children ?? (onBack && <span className="w-[44px]" />)}
				</div>
			</div>
		</div>
	);
}

const Close = createContext<(then?: () => void) => void>(() => {});
/** Closes the sheet or menu this is in, and then does something. */
export const useClose = () => useContext(Close);

type DialogProps = {
	label: string;
	className: string;
	style?: React.CSSProperties;
	/** How long it takes to go away. */
	time: number;
	onClosed(): void;
	children: ReactNode;
};
function Dialog({ label, className, style, time, onClosed, children }: DialogProps) {
	const dialog = useRef<HTMLDialogElement>(null);
	const closed = useRef(onClosed);
	closed.current = onClosed;
	useLayoutEffect(() => {
		const { current } = dialog;
		if (!current) return;
		current.showModal();
		// Else the first button or field gets it, and the keyboard comes up unasked.
		if (!current.contains(document.activeElement) || !current.querySelector("[data-wants-focus]"))
			current.focus({ preventScroll: true });
		current.querySelector<HTMLElement>("[data-wants-focus]")?.focus({ preventScroll: true });
		return () => current.close();
	}, []);
	const close = (then?: () => void) => {
		// The focus goes back to where it was at once: during the tap, so that the keyboard returns.
		dialog.current?.close();
		then?.();
	};
	return (
		<dialog
			ref={dialog}
			aria-label={label}
			tabIndex={-1}
			style={style}
			className={className}
			onClose={(event) => {
				if (event.target === dialog.current) setTimeout(() => closed.current(), time);
			}}
			onClick={(event) => {
				// Only what lies around it: the space inside belongs to its children.
				if (event.target === dialog.current) close();
			}}
			onKeyDown={(event) => event.stopPropagation()}
		>
			<Close.Provider value={close}>{children}</Close.Provider>
		</dialog>
	);
}

type SheetProps = { title: string; onClosed(): void; children: ReactNode };
export function Sheet({ title, onClosed, children }: SheetProps) {
	return (
		<Dialog
			label={title}
			time={300}
			onClosed={onClosed}
			className="sheet fixed inset-x-0 top-auto bottom-[var(--keyboard)] m-0 mx-auto max-h-[calc(var(--free-height)-var(--safe-top)-1rem)] w-full max-w-[34rem] overflow-y-auto overscroll-contain rounded-t-[28px] bg-page sm:bottom-6 sm:rounded-[28px]"
		>
			<div className="px-4 pt-3 pb-[max(1.25rem,var(--safe-bottom))]">
				<SheetTop title={title} />
				{children}
			</div>
		</Dialog>
	);
}
function SheetTop({ title }: { title: string }) {
	const close = useClose();
	return (
		<div className="mb-3 flex items-center">
			<span className="w-[44px]" />
			<h2 className="flex-1 text-center font-semibold">{title}</h2>
			<IconButton
				icon="close"
				label="Close"
				look="plain"
				className="bg-fill"
				onClick={() => close()}
			/>
		</div>
	);
}

/** The picture viewer and the like: black, over everything. */
export function FullScreen({
	label,
	onClosed,
	children,
}: Omit<SheetProps, "title"> & { label: string }) {
	return (
		<Dialog
			label={label}
			time={300}
			onClosed={onClosed}
			className="viewer fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-black text-white"
		>
			{children}
		</Dialog>
	);
}

export type Item = {
	label: string;
	icon?: IconName;
	/** For one of several: whether it is the chosen one. */
	chosen?: boolean;
	danger?: boolean;
	onChoose(): void;
};
/** A round button with "…" and what can be done in a menu under it. Groups get a line between. */
export function MoreMenu({ label, groups }: { label: string; groups: Item[][] }) {
	const [at, setAt] = useState<DOMRect | null>(null);
	return (
		<>
			<IconButton
				icon="more"
				label={label}
				aria-haspopup="menu"
				onClick={(event) => setAt(event.currentTarget.getBoundingClientRect())}
			/>
			{at && (
				<Dialog
					label={label}
					time={160}
					onClosed={() => setAt(null)}
					style={{
						top: at.top,
						right: Math.max(12, document.documentElement.clientWidth - at.right),
						transformOrigin: "top right",
					}}
					className="menu glass fixed bottom-auto left-auto m-0 max-h-[70dvh] w-[16.5rem] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-3xl py-1.5"
				>
					<MenuItems groups={groups} />
				</Dialog>
			)}
		</>
	);
}
function MenuItems({ groups }: { groups: Item[][] }) {
	const close = useClose();
	return (
		<div role="menu">
			{groups
				.filter((group) => group.length)
				.map((group, i) => (
					<div key={group[0]?.label} className={i ? "mt-1.5 border-t border-line pt-1.5" : ""}>
						{group.map(({ label, icon, chosen, danger, onChoose }) => (
							<button
								key={label}
								type="button"
								{...(chosen === undefined
									? { role: "menuitem" }
									: { role: "menuitemradio", "aria-checked": chosen })}
								onClick={() => close(onChoose)}
								className={`flex min-h-[44px] w-full items-center gap-3 px-4 py-2 text-left active:bg-fill ${danger ? "text-problem" : ""}`}
							>
								{chosen !== undefined && (
									<Icon name="check" className={`size-5 ${chosen ? "" : "invisible"}`} />
								)}
								<span className="min-w-0 flex-1 break-words">{label}</span>
								{icon && <Icon name={icon} className="size-5" />}
							</button>
						))}
					</div>
				))}
		</div>
	);
}

type AskProps = {
	title: string;
	text?: string;
	/** What the button that does it says. */
	action: string;
	onAction(): void;
	onClosed(): void;
};
/** Asks before something that can't be undone. */
export function Ask({ title, text, action, onAction, onClosed }: AskProps) {
	return (
		<Sheet title={title} onClosed={onClosed}>
			{text && <p className="mb-4 text-center text-quiet">{text}</p>}
			<AskButtons action={action} onAction={onAction} />
		</Sheet>
	);
}
function AskButtons({ action, onAction }: Pick<AskProps, "action" | "onAction">) {
	const close = useClose();
	return (
		<div className="flex flex-col gap-2">
			<Button look="danger" onClick={() => close(onAction)}>
				{action}
			</Button>
			<Button look="other" onClick={() => close()}>
				Cancel
			</Button>
		</div>
	);
}

/** A group of rows with rounded corners, as in the iPhone's settings. */
export function Group({
	title,
	note,
	children,
}: {
	title?: string;
	note?: ReactNode;
	children: ReactNode;
}) {
	return (
		<section className="mb-7">
			{title && <h2 className="mb-2 px-4 text-[0.9rem] font-semibold text-quiet">{title}</h2>}
			<div className="divide-y divide-line overflow-hidden rounded-[22px] bg-card shadow-card">
				{children}
			</div>
			{note && <p className="mt-2 px-4 text-[0.85rem] leading-snug text-quiet">{note}</p>}
		</section>
	);
}
/** The focus line goes inside: the group cuts off what is outside it. */
const row =
	"flex min-h-[50px] w-full items-center gap-3 px-4 py-2.5 text-left focus-visible:-outline-offset-3";
type RowProps = {
	icon?: IconName;
	label: string;
	value?: ReactNode;
	onClick?: () => void;
	danger?: boolean;
	disabled?: boolean;
};
export function Row({ icon, label, value, onClick, danger, disabled }: RowProps) {
	const inside = (
		<>
			{icon && <Icon name={icon} className={`size-6 ${danger ? "" : "text-accent"}`} />}
			<span className="min-w-0 flex-1 break-words">{label}</span>
			{value !== undefined && <span className="text-right text-quiet">{value}</span>}
			{onClick && !danger && <Icon name="forward" className="-mr-1 size-4 text-quiet" />}
		</>
	);
	if (!onClick) return <div className={row}>{inside}</div>;
	return (
		<button
			type="button"
			onClick={onClick}
			disabled={disabled}
			className={`${row} active:bg-fill disabled:opacity-50 ${danger ? "text-problem" : ""}`}
		>
			{inside}
		</button>
	);
}
type SwitchProps = { label: string; on: boolean; onChange(on: boolean): void; disabled?: boolean };
export function Switch({ label, on, onChange, disabled }: SwitchProps) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={on}
			disabled={disabled}
			onClick={() => onChange(!on)}
			className={`${row} disabled:opacity-50`}
		>
			<span className="min-w-0 flex-1">{label}</span>
			<span
				className={`h-[30px] w-[50px] flex-none rounded-full p-[2px] transition-colors ${on ? "bg-accent" : "bg-quiet/45"}`}
			>
				<span
					className={`block size-[26px] rounded-full bg-white shadow-sm transition-transform ${on ? "translate-x-[20px]" : ""}`}
				/>
			</span>
		</button>
	);
}

/** One of a few, side by side. */
export function Choice<T extends string>({
	label,
	options,
	value,
	onChoose,
}: {
	label: string;
	options: readonly (readonly [T, string])[];
	value: T;
	onChoose(value: T): void;
}) {
	return (
		<fieldset className="flex rounded-full bg-fill p-[3px]">
			<legend className="sr-only">{label}</legend>
			{options.map(([id, name]) => (
				<button
					key={id}
					type="button"
					aria-pressed={id === value}
					onClick={() => onChoose(id)}
					className={`min-h-[38px] flex-1 rounded-full px-2 text-[0.88rem] font-semibold ${id === value ? "bg-raised shadow-sm" : "text-quiet"}`}
				>
					{name}
				</button>
			))}
		</fieldset>
	);
}

type Said = { text: string; action?: { label: string; run(): void } };
let said: (Said & { id: number }) | null = null;
let count = 0;
let quiet: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
function setSaid(next: typeof said) {
	said = next;
	for (const listener of listeners) listener();
}
/** A short message at the bottom that goes away by itself. */
export function say(text: string, action?: Said["action"]) {
	clearTimeout(quiet);
	setSaid({ text, action, id: ++count });
	quiet = setTimeout(() => setSaid(null), action ? 7000 : 4000);
}
export function Said() {
	const message = useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		() => said,
	);
	return (
		<div
			role="status"
			className="pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+var(--safe-bottom)+var(--keyboard))] z-50 flex justify-center px-4"
		>
			{message && (
				<div
					key={message.id}
					className="pointer-events-auto flex min-h-[48px] max-w-[26rem] items-center gap-3 rounded-3xl bg-ink px-5 py-2 text-[0.95rem] text-page shadow-float"
				>
					<span>{message.text}</span>
					{message.action && (
						<button
							type="button"
							className="-mr-2 min-h-[44px] px-2 font-semibold underline underline-offset-4"
							onClick={() => {
								message.action?.run();
								setSaid(null);
							}}
						>
							{message.action.label}
						</button>
					)}
				</div>
			)}
		</div>
	);
}
