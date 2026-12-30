import type { Database } from "bun:sqlite";
import type { Message, Pattern, Proof, Review } from "../../shared/coach.ts";
import type { Entry } from "../../shared/entry.ts";

/** What the coach needs of the journal. */
export type Journal = {
	db: Database;
	seal: {
		seal(kind: string, id: string, text: string): Uint8Array;
		open(kind: string, id: string, sealed: Uint8Array): string;
	};
	/** Not the deleted ones; oldest first. Days as 2027-01-04, both included. */
	entries(from?: string, to?: string): Entry[];
};

/** A migration in database.ts. Text is sealed; days, times and amounts are not. */
export const COACH_TABLES = `
	create table coach_messages (
		id text primary key,
		entry text not null,
		at integer not null,
		body blob not null
	) strict;
	create index coach_messages_entry on coach_messages (entry, at);
	-- The conversation about it was removed: don't begin another without being asked.
	create table coach_quiet (entry text primary key) strict;
	-- An entry that is gone for good takes what was said about it with it.
	create trigger coach_messages_gone after update of sealed on entries when new.sealed is null
	begin
		delete from coach_messages where entry = new.id;
		delete from coach_quiet where entry = new.id;
	end;
	create table coach_reviews (
		id text primary key,
		kind text not null check (kind in ('week', 'month')),
		first_day text not null,
		last_day text not null,
		at integer not null,
		body blob not null,
		unique (kind, first_day)
	) strict;
	create table coach_patterns (id text primary key, place integer not null, body blob not null) strict;
	create table coach_settings (id text primary key, body blob not null) strict;
	create table coach_costs (at integer not null, usd real not null) strict;
`;

export type Settings = { on: boolean; auto: boolean; goals: string };
const DEFAULTS: Settings = { on: false, auto: true, goals: "" };

type Row = { id: string; body: Uint8Array };

export function createCoachStore({ db, seal }: Pick<Journal, "db" | "seal">) {
	const close = (kind: string, id: string, value: unknown) =>
		seal.seal(kind, id, JSON.stringify(value));
	const open = <T>(kind: string, { id, body }: Row): T => JSON.parse(seal.open(kind, id, body));

	return {
		settings(): Settings {
			const row = db.query<Row, []>("select id, body from coach_settings where id = 'me'").get();
			return row ? { ...DEFAULTS, ...open<Settings>("coach-settings", row) } : DEFAULTS;
		},
		saveSettings(settings: Settings) {
			db.query("insert or replace into coach_settings (id, body) values ('me', ?)").run(
				close("coach-settings", "me", settings),
			);
		},

		messages(entry?: string): Message[] {
			type Found = Row & { entry: string; at: number };
			const rows = entry
				? db
						.query<Found, [string]>(
							"select * from coach_messages where entry = ? order by at, rowid",
						)
						.all(entry)
				: db.query<Found, []>("select * from coach_messages order by at, rowid").all();
			return rows.map((row) => ({
				id: row.id,
				entry: row.entry,
				at: row.at,
				...open<Pick<Message, "from" | "text" | "help">>("coach-message", row),
			}));
		},
		addMessage(message: Message) {
			const { id, entry, at, from, text, help } = message;
			db.query("insert into coach_messages (id, entry, at, body) values (?, ?, ?, ?)").run(
				id,
				entry,
				at,
				close("coach-message", id, { from, text, help }),
			);
		},
		removeMessages: db.transaction((entry: string) => {
			db.query("delete from coach_messages where entry = ?").run(entry);
			db.query("insert or ignore into coach_quiet (entry) values (?)").run(entry);
		}),
		quiet: (): string[] =>
			db
				.query<{ entry: string }, []>("select entry from coach_quiet")
				.all()
				.map(({ entry }) => entry),

		reviews(): Review[] {
			type Found = Row & { kind: Review["kind"]; first_day: string; last_day: string; at: number };
			return db
				.query<Found, []>("select * from coach_reviews order by first_day, kind desc")
				.all()
				.map((row) => ({
					id: row.id,
					kind: row.kind,
					from: row.first_day,
					to: row.last_day,
					at: row.at,
					...open<{ text: string; proof: Proof[] }>("coach-review", row),
				}));
		},
		/** A new one for the same week or month takes the old one's place. */
		saveReview: db.transaction(({ id, kind, from, to, at, text, proof }: Review) => {
			db.query("delete from coach_reviews where kind = ? and first_day = ?").run(kind, from);
			db.query(
				"insert into coach_reviews (id, kind, first_day, last_day, at, body) values (?, ?, ?, ?, ?, ?)",
			).run(id, kind, from, to, at, close("coach-review", id, { text, proof }));
		}),

		patterns(): Pattern[] {
			return db
				.query<Row, []>("select id, body from coach_patterns order by place")
				.all()
				.map((row) => ({ id: row.id, ...open<Omit<Pattern, "id">>("coach-pattern", row) }));
		},
		savePatterns: db.transaction((patterns: Pattern[]) => {
			db.query("delete from coach_patterns").run();
			for (const [place, { id, ...body }] of patterns.entries())
				db.query("insert into coach_patterns (id, place, body) values (?, ?, ?)").run(
					id,
					place,
					close("coach-pattern", id, body),
				);
		}),

		spend(at: number, usd: number) {
			if (usd > 0) db.query("insert into coach_costs (at, usd) values (?, ?)").run(at, usd);
		},
		spentSince(at: number): number {
			return (
				db
					.query<{ sum: number }, [number]>(
						"select coalesce(sum(usd), 0.0) as sum from coach_costs where at >= ?",
					)
					.get(at)?.sum ?? 0
			);
		},
	};
}
export type CoachStore = ReturnType<typeof createCoachStore>;
