# Candor: design

A private journal that looks and feels like Apple's Journal, with a coach that answers what you
write. The coach is honest first: it says what it sees, with your own words as proof, and backs you
when you are right. It is software, not a therapist or a psychiatrist, and the app says so.

One Candor is for one person. It runs on a small computer at home and is opened over Tailscale.

## Rules for the whole app

- **Simple.** Three places: Journal, Insights, Settings. One main action on each screen. Remove
  before adding. Everything reachable with one thumb. Touch targets are at least 44 px.
- **Nothing written is ever lost.** What is typed is saved on the phone within a second and sent to
  the server when there is a network. A crash, a dead battery or a closed app loses at most the last
  second. When two devices changed the same entry, both versions are kept.
- **The journal never waits for the coach.** Without a network, a key or money, everything but the
  coach works.
- **iPhone first** (installed on the Home Screen), then iPad and computer. Light and dark mode. The
  page stays still when the keyboard opens; only a bar fixed at the bottom moves above it.
  Focus is always set with `preventScroll`. No text field under 16 px.
- English only, plain words. The coach answers in the language of the entry.
- No analytics, no outside requests from the page (the content security policy forbids them).

## Privacy

- The server answers only the one Tailscale login in `CANDOR_OWNER` (header `Tailscale-User-Login`,
  put there by `tailscale serve`). Everybody else gets a closed door, also others on the same
  network. The port listens on 127.0.0.1 only.
- Everything written, said or photographed is encrypted (AES-256-GCM, a new nonce for each record,
  the record's kind and id as additional data) before it reaches the database or a file. What stays
  readable: ids, dates, revisions, amounts. So a backup is safe to keep somewhere else.
- The screen lock asks for Face ID with a passkey on the device, checked in the page. It keeps out
  somebody who borrows the phone. It is not a login, and the app doesn't claim it is.
- Only the text of entries, with their day and mood, and the goals go to the coach, and only when it
  is on. Photos, sound, video
  and places never do. Requests go through OpenRouter with `provider: { zdr: true,
  data_collection: "deny" }`, so only to hosts that keep nothing.
- Never log text from entries, also not in errors.

## Parts

- `shared/`: the entry (`entry.ts`) and what the coach sends (`coach.ts`).
- `server/`: a small Bun server with no packages. `app.ts` routes, `database.ts` holds the tables
  and migrations, `crypto.ts` seals and opens, `media.ts` keeps files, `coach/` is the coach.
- `src/`: the page. React, Tailwind, TipTap, IndexedDB through `idb`. Hash routes, no router.

### Sync

`POST /api/sync { since, entries: [{ base, entry }], journals: [{ base, journal }] }` answers
`{ rev, entries: [{ rev, entry }], journals: [...], more, reset }`: everything changed after
`since`. `rev` is one counter for the whole database. `base` is the revision the change was made
from. When the server has a newer one with other content, the sent version is saved as a new entry
beside it ("both kept"). The same change sent twice changes nothing. `reset` tells a phone that is
ahead of the server (an old backup was put back) to send everything again.

Search and the calendar work on the phone's own copy.

### Media

`PUT /api/media/:id` with the file as the body, before the entry that uses it. Photos are made
smaller on the phone (2048 px, JPEG, no location data left) with a small one beside it
(`/api/media/:id/small`). Range requests work for sound and video. Files no entry uses are removed
after 30 days.

## The journal

- **Journal** (first page): the title, the entries newest first under month headings, as cards with
  photos on top in Apple's mosaic, then title, text (cut after a few lines), day and place. A round
  ＋ at the bottom. At the top: search and "…" (choose a journal, calendar, starred, recently
  deleted). With several journals the title is the name of the chosen one.
- **Writing**: full screen. Title and text with nothing else in the way. A bar above the keyboard:
  format (bold, italic, underline, strikethrough, heading, list, numbered list, quote), photo or
  video, record sound, place, mood, prompt. "Done" at the top. The day and time can be changed by
  tapping it. Moving to another journal, star and delete are in "…".
- **An entry**: read it, tap to edit. The coach's answer and the conversation are under it.
- **Prompts**: a short list built in, one at a time, "Another one". Some come from what journaling
  and therapy research uses: what went well and why, a worry and the next step, what I avoided.
- **Mood**: seven steps from very unpleasant to very pleasant, never asked for.
- **Insights**: writing streak in weeks and days, days written this year, mood over time, the
  coach's reviews and patterns, my goals.
- **Settings**: coach, lock, journals, export (one file with everything readable), recently deleted.

## The coach

What it is built on, and how strong the evidence is:

| Used for                                                      | Method                            | Evidence                                                                            |
| ------------------------------------------------------------- | --------------------------------- | ----------------------------------------------------------------------------------- |
| Telling what happened from the story about it                 | Cognitive behavioural therapy     | The most studied talking therapy                                                    |
| Doing before feeling like it, when avoiding                   | Behavioural activation            | As good as CBT for depression in the short term (Cochrane 2020, moderate certainty) |
| Room for feelings that can't be argued away, acting on values | Acceptance and commitment therapy | About equal to CBT; few direct comparisons, most small                              |
| Changing a habit                                              | Motivational interviewing         | Ask, don't argue: confrontation goes with more resistance                           |
| Goals and weekly reviews                                      | Following up on progress          | Raises the odds of reaching a goal (138 trials, d = 0.40)                           |
| Writing itself                                                | Expressive writing                | A small effect (g = 0.12), and it comes later                                       |

These are studies of people and programmes, not of this app.

- It answers an entry in under 150 words, with at most one question or one step.
- It challenges only what the text supports. A sound decision is called sound. Grief gets company,
  not advice.
- It never names a diagnosis and never says anything about medicine beyond "ask your doctor".
- When an entry may be about danger to life, the help card comes first and coaching stops.
- **It remembers by reading again**: the goals, the patterns the writer hasn't rejected, the monthly
  reviews and the last weeks' entries in full. Once a month it reads everything.
- **Weekly review**: what happened, what moved towards the goals, what was avoided, what it asked
  last week and what came of it.
- **Monthly review and patterns**: every claim carries quotes. The server checks that each quote is
  in the entry, word for word, and drops a claim without one. The writer marks a pattern right or
  wrong, and a wrong one is not claimed again.
- A monthly limit in dollars. When it is reached the coach says so and rests.
