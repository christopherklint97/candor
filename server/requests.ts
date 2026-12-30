import { isId, readEntry, readJournal } from "../shared/check.ts";
import { type Heard, MAX_RECORDS, type SyncRequest } from "../shared/sync.ts";

export type ReadSync = { request: SyncRequest; refused: string[] };

const isRev = (value: unknown): value is number =>
	Number.isSafeInteger(value) && Number(value) >= 0;
const isList = (value: unknown): value is Record<string, unknown>[] =>
	Array.isArray(value) &&
	value.length <= MAX_RECORDS &&
	value.every((one) => typeof one === "object" && one !== null);

/**
 * What a phone sent. One bad entry is refused alone, so it never holds up the others. Null when
 * the whole request makes no sense.
 */
export function readSync(body: unknown): ReadSync | null {
	if (typeof body !== "object" || body === null) return null;
	const { since, entries, gone, journals } = body as Record<string, unknown>;
	if (!isList(entries) || !isList(gone) || !isList(journals)) return null;
	let heard: Heard | null = null;
	if (since !== null) {
		const { rev, mark } = (since ?? {}) as Record<string, unknown>;
		if (!isRev(rev) || typeof mark !== "string" || mark.length > 40) return null;
		heard = { rev, mark };
	}
	const refused: string[] = [];
	const request: SyncRequest = { since: heard, entries: [], gone: [], journals: [] };
	for (const change of entries) {
		const entry = readEntry(change.entry);
		if (entry && isRev(change.base)) request.entries.push({ base: change.base, entry });
		else {
			const { id } = (change.entry ?? {}) as Record<string, unknown>;
			if (!isId(id)) return null;
			refused.push(id);
		}
	}
	for (const { id, base } of gone) {
		if (!isId(id) || !isRev(base)) return null;
		request.gone.push({ id, base });
	}
	for (const value of journals) {
		const journal = readJournal(value);
		if (!journal) return null;
		request.journals.push(journal);
	}
	return { request, refused };
}
