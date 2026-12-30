/** The coach on the real, encrypted database, through the same door as the page. */
import { expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import type { CoachState } from "../../shared/coach.ts";
import { anEntry, words } from "../../shared/fixtures.ts";
import { KEEP_DELETED } from "../../shared/sync.ts";
import { createApp } from "../app.ts";
import { createSeal } from "../crypto.ts";
import { openDatabase } from "../database.ts";
import type { Media } from "../media.ts";
import { createCoach } from "./index.ts";

test("a conversation is sealed, and goes when its entry is gone for good", async () => {
	const store = openDatabase(":memory:", createSeal(randomBytes(32).toString("base64")));
	const coach = createCoach({
		journal: store,
		ask: async () => ({ text: "What stopped you?", cost: 0.01 }),
		limit: 5,
	});
	const owner = "me@example.com";
	const app = createApp({ owner, store, media: {} as Media, coach, files: new Map() });
	const call = (method: string, path: string, body?: unknown, login = owner) =>
		app(
			new Request(`http://localhost${path}`, {
				method,
				headers: { "tailscale-user-login": login, "content-type": "application/json" },
				body: body === undefined ? undefined : JSON.stringify(body),
			}),
		);
	const state = async (): Promise<CoachState> => (await call("GET", "/api/coach")).json();
	const put = (base: number, deleted: number | null) =>
		store.sync({
			since: null,
			entries: [{ base, entry: anEntry("a", { doc: words("I skipped the swim."), deleted }) }],
			gone: [],
			journals: [],
		});

	put(0, null);
	expect(await state()).toMatchObject({ ready: true, on: false, messages: [] });
	await call("PUT", "/api/coach/settings", { on: true, auto: true, goals: "Swim more." });
	await (await call("POST", "/api/coach/entries/a", {})).text();
	expect((await state()).messages).toMatchObject([{ entry: "a", text: "What stopped you?" }]);
	expect((await call("GET", "/api/coach", undefined, "other@example.com")).status).toBe(403);

	const rows = () => store.db.query("select body from coach_messages").values() as [Uint8Array][];
	expect(Buffer.from(rows()[0]?.[0] ?? []).toString("latin1")).not.toContain("stopped");

	// In Recently Deleted it is out of sight but comes back with its entry.
	const now = Date.now();
	put(1, now);
	expect((await state()).messages).toEqual([]);
	expect(rows()).toHaveLength(1);
	await call("DELETE", "/api/coach/entries/a");
	expect(store.db.query("select entry from coach_quiet").values()).toEqual([["a"]]);
	store.removeExpired(now + KEEP_DELETED + 1);
	expect(rows()).toEqual([]);
	expect(store.db.query("select entry from coach_quiet").values()).toEqual([]);
	store.close();
});
