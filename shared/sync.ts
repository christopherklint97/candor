import type { Entry, Journal } from "./entry.ts";

/** The most records in one request or answer. The rest goes in the next one. */
export const MAX_RECORDS = 200;
/** The most letters in one entry, as JSON. */
export const MAX_ENTRY_LETTERS = 2_000_000;
/** The most bytes in one request: room for the biggest entry, with three bytes for each letter. */
export const MAX_SYNC_BYTES = 8_000_000;
export const MAX_VIDEO_BYTES = 100_000_000;
/** Recently Deleted keeps an entry this long. Files that no entry uses stay as long. */
export const KEEP_DELETED = 30 * 86_400_000;

/**
 * How far a phone has heard: a revision, and the random mark the server gave it. After an old
 * backup is put back the same number comes again with another mark, and the phone sees that.
 */
export type Heard = { rev: number; mark: string };

/** `base` is the revision the change was made from: 0 for a new entry. */
export type Change = { base: number; entry: Entry };
export type SyncRequest = {
	since: Heard | null;
	entries: Change[];
	/** Entries to remove for good. */
	gone: { base: number; id: string }[];
	/** The last one wins. */
	journals: Journal[];
};

export type Held = { rev: number; entry: Entry };
export type SyncAnswer = {
	heard: Heard | null;
	/** Everything that changed after `since`. */
	entries: Held[];
	gone: string[];
	journals: Journal[];
	/** What was sent and is on the server now. */
	saved: { id: string; rev: number }[];
	/** Both were changed. What was sent became `copy`; `now` is what the server had. */
	kept: { id: string; copy: Held; now: Held }[];
	/** What the server can't take, such as an entry that is too big. */
	refused: string[];
	/** There is more: ask again. */
	more: boolean;
	/** The server has lost something the phone has heard: send everything again. */
	reset: boolean;
};
