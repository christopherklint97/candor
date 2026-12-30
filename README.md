# Candor

A private journal that you run yourself, with a coach that is honest. It is a web app for the Home
Screen of a phone, and works on a computer too.

- **Journal:** write with headings, lists and quotes, and add photos, video, sound, a place and how
  it felt. Search, a calendar and stars help you find it again. You can keep several journals.
- **Works without a network.** What you type is on your phone within a second and goes to your
  server when it can. Was an entry changed on two devices at once? Then both versions are kept.
- **Insights:** how many weeks and days in a row you wrote, and how it felt over time.
- **The coach** answers what you write with what it sees in your own words. It says so when you are
  fooling yourself, and when you are not. It is optional, and the journal never waits for it.
- **Yours:** one button gives you everything in one file, readable without Candor.

Candor is software. It is not a therapist, a psychiatrist or emergency help.

One Candor is for one person. For a second person, run a second one.

## Keep it off the open internet

**Candor has no password. Run it only inside your own [Tailscale](https://tailscale.com) network,
and never put it on the open internet**: no port forwarding, no public tunnel, no Tailscale Funnel.

`tailscale serve` tells the server who is asking, in the header `Tailscale-User-Login`. The server
answers only the login in `CANDOR_OWNER`. Everybody else gets a closed door, also others on your
network. It listens on `127.0.0.1` only, since anyone who reaches the port directly can write that
header themselves. Tailscale leaves the header out for tagged devices, so open Candor from a device
that belongs to you.

## What is encrypted, and what isn't

- **On the server**, everything you write, say or photograph is encrypted with the key in `.env`
  (AES-256-GCM) before it is saved. What can still be read: the day and time of each entry, how much
  there is, and random ids. So a backup alone says when you wrote, but not what. Somebody with the
  backup **and** the key can read all of it, and so can whoever controls the server while it runs.
- **On the way** it goes through Tailscale, with HTTPS.
- **On your phone** the journal is readable, as in most apps. It has to be, to work without a
  network. The phone's own code protects it.
- **To the coach**, only when you turn it on: the text of entries with their day and mood, and your
  goals, never photos, sound, video or
  places. [The design](docs/DESIGN.md) says more.
- Location data is taken out of photos before they leave the phone. **Video is kept as it is**, also
  with the place it was filmed, if the phone wrote that in it.

### The lock

Settings has a lock that asks for your face, finger or code when the app opens, and after some time
in the background. It keeps out somebody who borrows your phone. It is a screen lock and no more:
the check happens in the page, and it doesn't encrypt anything. The page also covers itself when
you leave the app, but the phone decides when it takes its picture for the app switcher.

**Lost the passkey?** Remove Candor from the Home Screen and add it again. In a browser, clear the
site's data. Everything on your server comes back. Only what hadn't been sent yet is lost, and the
lock tells you when there is such a thing.

## Run it

You need 64-bit Arm Linux (a Raspberry Pi is plenty), Docker and Tailscale. The container may use
at most 300 MB of memory. GitHub Actions builds the image. On the server:

```sh
./scripts/setup.sh          # asks for your Tailscale login, and makes the key
./scripts/deploy.sh --wait
tailscale serve --bg http://127.0.0.1:3340
```

**Copy the key somewhere else now**, such as to your password manager. It is the line `CANDOR_KEY`
in `.env`. Without it nobody can read the journal or its backups, and nobody can make it again.

The coach needs a key from [OpenRouter](https://openrouter.ai): put it in `.env` as
`OPENROUTER_API_KEY` before the deploy. `COACH_MONTHLY_LIMIT` is the most it may cost in a month, in
US dollars. Without a key there is no coach, and nothing you write leaves your own server and devices.

Then open the address that Tailscale shows. On an iPhone, share it from Safari and choose "Add to
Home Screen".

`./scripts/deploy.sh --rollback` puts the previous image back. The database stays as it is.

## Backups

Every deploy first copies the database to `data/backups/` and keeps the ten newest copies. Make one
yourself at any time, while the app is running:

```sh
docker exec candor bun server/backup.ts manual-$(date +%Y%m%d-%H%M%S)
```

The copies are on the same disk and hold no photos, sound or video. So also copy `data/backups/` and
`data/media/` to another place now and then. Both are encrypted. **Keep the key apart from them**: a
backup is worthless without the key, and safe only as long as the key isn't beside it.

To put a copy back:

```sh
docker compose stop
rm -f data/candor.db-wal data/candor.db-shm
cp data/backups/<name>.db data/candor.db
docker compose start
```

A phone notices when the server has lost something and sends it again, so an old copy fills up by
itself when the phone opens the app. An entry that was changed after the copy was made is then there
twice, as it was and as it became: nothing takes the place of anything.

### Deleting

A deleted entry stays in Recently Deleted for 30 days. Delete it there to be rid of it at once. Its
photos, sound and video leave the server up to 30 days later. Older backups still hold the entry
until newer ones take their place.

## Develop

You need [Bun](https://bun.sh). Not in the folder where your own journal lives:

```sh
bun install
./scripts/setup.sh dev    # the page says it is "dev" while you develop
bun run server            # the server, on port 3340
bun run dev               # the page, in a second terminal
```

`bun run lint`, `bun run typecheck`, `bun run test` and `bun run build` are what CI runs, and
`./scripts/smoke.sh <image>` tries a built image. Working without a network and the lock need the
built page: run `bun run build` and look at it through `tailscale serve`.

| Folder    | Holds                                                              |
| --------- | ------------------------------------------------------------------ |
| `src/`    | The page: React, Tailwind and TipTap, built to static files        |
| `server/` | A small Bun server without packages: sync, files, export and coach |
| `shared/` | The entry, how it is checked, and what the two say to each other   |
| `docs/`   | [The design](docs/DESIGN.md), and why things are as they are       |

## Licence

[AGPL-3.0](LICENSE)
