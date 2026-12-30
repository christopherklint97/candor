import { useEffect, useState } from "react";
import { CoachSettings } from "./coach/CoachSettings.tsx";
import { catchUp, useJournal } from "./here.ts";
import { AFTER, canLock, setAfter, turnOff, turnOn, useLock } from "./lock.ts";
import { go } from "./nav.ts";
import { Choice, Group, Page, Row, Switch, say } from "./ui.tsx";

export function SettingsPage() {
	const { journals, deleted } = useJournal();
	return (
		<Page title="Settings">
			{/* Turning the coach on, and what it may spend. Everything here is in src/coach/. */}
			<CoachSettings />
			<LockSettings />
			<Group title="Journal">
				<Row
					icon="journal"
					label="Journals"
					value={journals.length}
					onClick={() => go("journals")}
				/>
				<Row
					icon="trash"
					label="Recently Deleted"
					value={deleted.length || ""}
					onClick={() => go("deleted")}
				/>
				<Export />
			</Group>
			<Saved />
			<p className="px-4 text-center text-[0.85rem] text-balance text-quiet">
				Candor is free software under the AGPL-3.0 licence. It is not a therapist, a psychiatrist or
				emergency help.
			</p>
		</Page>
	);
}

function LockSettings() {
	const lock = useLock();
	const [can, setCan] = useState<boolean | null>(null);
	const [busy, setBusy] = useState(false);
	useEffect(() => void canLock().then(setCan), []);
	async function change(on: boolean) {
		setBusy(true);
		const done = on ? await turnOn() : await turnOff();
		setBusy(false);
		if (!done) say(on ? "The lock was not turned on." : "The lock is still on.");
	}
	return (
		<Group
			title="Lock"
			note={
				can === false && !lock
					? "This device has no Face ID, fingerprint or code that a page can ask for."
					: "Asks for your face, finger or code when the app opens. It keeps out somebody who borrows your phone. It is a screen lock, not a login."
			}
		>
			<Switch
				label="Lock Candor"
				on={lock !== null}
				disabled={busy || (!can && !lock)}
				onChange={change}
			/>
			{lock && (
				<div className="px-4 py-3">
					<p className="mb-2">Ask again after</p>
					<Choice
						label="Ask again after"
						options={AFTER.map((minutes) => [
							String(minutes),
							minutes ? `${minutes} min` : "At once",
						])}
						value={String(lock.after)}
						onChoose={(minutes) => setAfter(Number(minutes))}
					/>
				</div>
			)}
		</Group>
	);
}

function Export() {
	const [busy, setBusy] = useState(false);
	return (
		<Row
			icon="export"
			label="Export everything"
			disabled={busy}
			onClick={async () => {
				setBusy(true);
				await catchUp();
				setBusy(false);
				// The server makes the file, so that also a big journal fits.
				const link = document.createElement("a");
				link.href = "/api/export";
				link.download = "";
				if (
					await fetch("/api/health").then(
						(answer) => answer.ok,
						() => false,
					)
				)
					link.click();
				else say("The server doesn’t answer. Try again when there is a network.");
			}}
		/>
	);
}

function Saved() {
	const { unsent, server, refused } = useJournal();
	const waiting = unsent.size - refused.size;
	const text =
		server === "closed"
			? "The server doesn’t let this login in. Nothing is sent."
			: waiting > 0
				? `${waiting === 1 ? "One entry is" : `${waiting} entries are`} only on this phone and will be sent when the server answers.`
				: server === "away"
					? "Everything was sent. The server doesn’t answer right now."
					: "Everything is on your server.";
	return (
		<p role="status" className="mb-4 px-4 text-center text-[0.9rem] text-balance text-quiet">
			{text}
			{refused.size > 0 &&
				` It can’t take ${refused.size === 1 ? "one entry" : `${refused.size} entries`}. Open ${refused.size === 1 ? "it" : "them"} to see why.`}
		</p>
	);
}
