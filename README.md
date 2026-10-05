# Trackr

<img src="assets/logo.png" alt="Trackr logo" width="120" align="right" />

A self-hosted package tracker with Discord and iMessage front ends. Add a tracking number, get notified when it moves — without hammering carrier APIs on a flat interval. Polling cadence is tiered by shipment state and time of day, closer to how a person would actually check their own tracking than a bot on a timer.

## Features

- **Discord bot** — slash commands (`/track add`, `list`, `status`, `remove`, `notify`), ephemeral replies, embeds with a visual shipping-journey progress bar, an "Updates" dropdown and a "Check now" button right on the message.
- **iMessage**, via [BlueBubbles](https://bluebubbles.app) — a small text-command grammar (`add`, `list`, `status`, `remove`, `notify`, `help`) over a webhook, for when you'd rather text than open Discord.
- **Two ways to get tracking data**:
  - Official carrier APIs (USPS, UPS, FedEx) — free, direct, no rate limit concerns worth mentioning at personal-use volume.
  - [TrackingMore](https://www.trackingmore.com) as a zero-setup fallback — auto-detects the carrier, 50 free tracking-number registrations/month, unlimited free status checks after that.
- **Tiered, time-of-day-aware polling** (see below) instead of one flat interval for every package.
- **Per-package notification granularity** — `milestones` (only tier changes: in transit → out for delivery → delivered) or `detailed` (every scan, including facility-to-facility transit).
- Runs anywhere Docker does; SQLite, no external database to stand up.

## Why tiered polling

Package status doesn't update at a constant rate, so polling it at a constant rate is wasteful in one direction or useless in the other. Trackr buckets each package into a tier and repolls at an interval that matches how fast that tier actually changes:

| Tier | When | Interval |
| --- | --- | --- |
| `IN_TRANSIT` | No delivery estimate yet | ~1.5h, but only during a configurable daytime window (default 5am–11pm local) — a check that would land overnight skips ahead to the next morning instead, since nothing scans at 2am anyway |
| `ETA_TODAY` | Expected today, or "out for delivery" | ~1h — the one window where finer granularity is actually useful |
| `SETTLED` | Delivered or exception | Daily for ~2.5 days (catches correction scans), then polling stops |
| `STALE` | No scan in 5+ days | Daily |

All intervals get ±15% random jitter so requests don't land on a metronome, and a batch of due packages gets staggered with a randomized delay between each rather than firing all at once. Every interval is configurable via environment variables — see [`.env.example`](.env.example).

## Getting started

### Prerequisites

- [Docker](https://www.docker.com/) (recommended), or Node.js ≥22.5 for local dev (needed for the built-in `node:sqlite` module — no native dependencies to compile)
- At least one tracking data source: official API credentials for USPS/UPS/FedEx, and/or a free [TrackingMore](https://www.trackingmore.com) API key
- A Discord bot application, and/or a [BlueBubbles](https://bluebubbles.app) server (macOS only) for iMessage

### Setup

```bash
git clone https://github.com/hashking710/trackr.git
cd trackr
cp .env.example .env   # fill in whichever credentials you're using
```

**Docker (recommended):**

```bash
docker compose up -d --build
```

**Local:**

```bash
npm install
npm run build
npm start
```

If you're using Discord, register the slash commands once (and again any time `src/discord/commands.ts` changes):

```bash
npm run discord:deploy
```

### Configuration

Every setting is an environment variable — see [`.env.example`](.env.example) for the full list with defaults and explanations. Nothing is required except a database path (defaults to `./trackr.sqlite`); Discord, iMessage, and each carrier are all independently optional and get skipped with a warning if unconfigured.

A few worth knowing about specifically:

- `TRACKR_TIMEZONE` — IANA zone name for the `IN_TRANSIT` day/night window. Defaults to `America/Denver`; set this to yours.
- `BLUEBUBBLES_CALLBACK_HOST` — the address BlueBubbles should use to reach this app for webhooks. Auto-detected from network interfaces if unset, but that's a guess when multiple adapters exist (VPNs especially) — set it explicitly if it picks the wrong one.
- If Docker's container networking can't reach your LAN (a known Docker Desktop/WSL2 limitation on some Windows setups), see `scripts/bluebubbles-proxy.mjs` for a host-side relay workaround.

## Commands

**Discord:** `/track add <tracking_number> [carrier] [updates] [label]`, `/track list`, `/track status <id>`, `/track remove <id>`, `/track notify <id> <mode>`.

**iMessage** (text these, optionally prefixed with `track`):

```text
add <trackingNumber> [carrier] [milestones|detailed] [label]
list
status <id>
notify <id> <milestones|detailed>
remove <id>
help
```

## Architecture

```text
src/
  scheduler/       tiering state machine, staggered polling queue, scheduler
  carriers/        USPS/UPS/FedEx official API clients + TrackingMore aggregator
  discord/         bot, slash commands, embed formatting
  imessage/        BlueBubbles client, webhook server, text-command grammar
  db/               SQLite schema + queries (node:sqlite, no native deps)
  cli/              debug scripts (npm run track / npm run add)
  packageActions.ts channel-agnostic "add a package" logic shared by Discord/iMessage
  formatting.ts     channel-agnostic display logic (tier emoji/labels/journey bar)
```

Discord and iMessage are thin adapters over the same core: `packageActions.ts` and the `Scheduler` don't know or care which channel a package came from.

## Development

```bash
npm run dev              # run with tsx, auto-restart on change
npm test                 # build and run the built-in Node.js test suite
npm run sim               # fast-forward simulation of the tiering logic, no DB/network
npm run track -- usps <trackingNumber>          # debug a carrier client directly, prints raw + parsed
npm run track -- trackingmore <trackingNumber>  # same, for TrackingMore (pass --register to actually spend a credit)
npm run add -- official <trackingNumber> usps   # seed a package into the DB without going through Discord/iMessage
```

## Known limitations

- The USPS/UPS/FedEx response parsers are best-effort — each carrier's full API reference sits behind an interactive docs site I couldn't extract exact field names from, so they're built from public examples/SDKs rather than a verified live response. Each client exposes a `fetchRaw()` alongside `fetchStatus()`, and `npm run track -- <carrier> <number>` prints both side by side, so a field-name mismatch is easy to spot and fix. TrackingMore's client has been verified against a live account.
- iMessage requires a BlueBubbles server, which requires a Mac running Messages.app — there's no way around that; it's how BlueBubbles works.
- No web UI. Discord/iMessage are the only front ends.

## License

[MIT](LICENSE)
