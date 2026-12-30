import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useJournal } from "./here.ts";
import { Icon } from "./icons.tsx";
import { unlock } from "./lock.ts";
import { Button } from "./ui.tsx";

/** Outside of the app, which is hidden while this is shown. */
export const LockScreen = () => createPortal(<Locked />, document.body);

function Locked() {
	const { unsent } = useJournal();
	const dialog = useRef<HTMLDialogElement>(null);
	const [failed, setFailed] = useState(false);
	const [asking, setAsking] = useState(false);
	const asked = useRef(false);
	useLayoutEffect(() => {
		const { current } = dialog;
		// On top of whatever sheet was open.
		current?.showModal();
		return () => current?.close();
	}, []);
	const ask = useCallback(async () => {
		setAsking(true);
		const open = await unlock();
		if (open) return;
		setAsking(false);
		setFailed(true);
	}, []);
	useEffect(() => {
		// Once by itself. The phone may want a tap first; then there is the button.
		const now = () => {
			if (asked.current || document.visibilityState !== "visible") return;
			asked.current = true;
			void ask();
		};
		now();
		document.addEventListener("visibilitychange", now);
		return () => document.removeEventListener("visibilitychange", now);
	}, [ask]);
	return (
		<dialog
			ref={dialog}
			aria-label="Candor is locked"
			onCancel={(event) => event.preventDefault()}
			className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-page"
		>
			<div className="mx-auto flex h-full max-w-[24rem] flex-col items-center px-6 pt-[22dvh] pb-[max(2rem,var(--safe-bottom))] text-center">
				<img src="/icon.svg" alt="" className="size-[84px] rounded-[20px]" />
				<h1 className="mt-6 text-[1.5rem] font-bold">Candor is locked</h1>
				{failed && (
					<div className="mt-3 text-[0.95rem] text-quiet">
						<p>That didn’t work. Try again.</p>
						<details className="mt-3">
							<summary className="inline-flex min-h-[44px] items-center font-semibold text-accent underline underline-offset-4">
								Lost the passkey?
							</summary>
							<p className="mt-1">
								Remove Candor from the Home Screen and add it again. In a browser, clear this site’s
								data. Everything on your server comes back.
								{unsent.size > 0 &&
									` ${unsent.size === 1 ? "One entry" : `${unsent.size} entries`} on this phone ${unsent.size === 1 ? "has" : "have"} not been sent yet and would be lost.`}
							</p>
						</details>
					</div>
				)}
				<Button
					className="mt-auto flex items-center justify-center gap-2"
					disabled={asking}
					onClick={ask}
				>
					<Icon name="lock" className="size-5" />
					Unlock
				</Button>
			</div>
		</dialog>
	);
}
