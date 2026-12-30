import { useState } from "react";
import type { Journal } from "../shared/entry.ts";
import { COLOURS, colourOf } from "./colours.ts";
import { journalOf } from "./entries.ts";
import { store, useJournal } from "./here.ts";
import { Icon } from "./icons.tsx";
import { back } from "./nav.ts";
import { Ask, Button, Page, Sheet, useClose } from "./ui.tsx";

export function JournalsPage() {
	const { journals, entries, deleted } = useJournal();
	const [open, setOpen] = useState<Journal | null>(null);
	const [removing, setRemoving] = useState<Journal | null>(null);
	const [first] = journals;
	const countOf = (journal: Journal) =>
		entries.filter((entry) => journalOf(entry, journals) === journal).length;
	const fresh = (): Journal => ({
		id: crypto.randomUUID(),
		name: "",
		colour: COLOURS[journals.length % COLOURS.length] ?? "clay",
		order: 1 + Math.max(...journals.map((journal) => journal.order)),
		removed: false,
	});
	return (
		<Page title="Journals" onBack={() => back()}>
			<div className="mb-5 divide-y divide-line overflow-hidden rounded-[22px] bg-card shadow-card">
				{journals.map((journal) => (
					<button
						key={journal.id}
						type="button"
						onClick={() => setOpen(journal)}
						className="flex min-h-[54px] w-full items-center gap-3 px-4 py-2 text-left active:bg-fill"
					>
						<span
							className="size-4 flex-none rounded-full"
							style={{ background: colourOf(journal) }}
						/>
						<span className="min-w-0 flex-1 break-words">{journal.name}</span>
						<span className="text-quiet">{countOf(journal)}</span>
						<Icon name="forward" className="-mr-1 size-4 text-quiet" />
					</button>
				))}
			</div>
			<Button look="other" onClick={() => setOpen(fresh())}>
				New journal
			</Button>
			{open && (
				<Sheet
					title={journals.includes(open) ? "Journal" : "New journal"}
					onClosed={() => setOpen(null)}
				>
					<EditJournal
						journal={open}
						onRemove={
							journals.includes(open) && open !== first ? () => setRemoving(open) : undefined
						}
					/>
				</Sheet>
			)}
			{removing && first && (
				<Ask
					title={`Remove “${removing.name}”?`}
					text={`Its entries move to “${first.name}”. Nothing you wrote is removed.`}
					action="Remove"
					onAction={() => {
						for (const entry of [...entries, ...deleted])
							if (entry.journal === removing.id) store.change(entry.id, { journal: first.id });
						store.putJournal({ ...removing, removed: true });
					}}
					onClosed={() => setRemoving(null)}
				/>
			)}
		</Page>
	);
}

function EditJournal({ journal, onRemove }: { journal: Journal; onRemove?: () => void }) {
	const close = useClose();
	const [name, setName] = useState(journal.name);
	const [colour, setColour] = useState(journal.colour);
	const isNew = !journal.name;
	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				if (name.trim()) close(() => store.putJournal({ ...journal, name: name.trim(), colour }));
			}}
		>
			<input
				data-wants-focus={isNew || undefined}
				value={name}
				maxLength={60}
				placeholder="Name"
				aria-label="Name"
				autoComplete="off"
				enterKeyHint="done"
				onChange={(event) => setName(event.target.value)}
				className="min-h-[50px] w-full rounded-2xl bg-card px-4 outline-offset-0"
			/>
			<fieldset className="my-4 flex justify-between px-1">
				<legend className="sr-only">Colour</legend>
				{COLOURS.map((one) => (
					<button
						key={one}
						type="button"
						aria-label={one}
						aria-pressed={one === colour}
						onClick={() => setColour(one)}
						className="flex size-[44px] items-center justify-center"
					>
						<span
							className={`size-[32px] rounded-full ${one === colour ? "ring-2 ring-ink ring-offset-3 ring-offset-page" : ""}`}
							style={{ background: colourOf({ colour: one }) }}
						/>
					</button>
				))}
			</fieldset>
			<Button type="submit" disabled={!name.trim()}>
				{isNew ? "Add" : "Save"}
			</Button>
			{onRemove && (
				<Button look="danger" className="mt-2" onClick={() => close(onRemove)}>
					Remove journal
				</Button>
			)}
		</form>
	);
}
