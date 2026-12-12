# test-website

A single-page market + news dashboard. Quotes and your watchlist fill the left
panel, headlines filtered by **Topic** fill the right, and one status line says
where the data came from and whether it is **Stale**. Static ES modules, no build
step (ADR-0001): open the page and the browser does the rest.

## What it does

- **Quotes** — one row per **Watchlist** entry with its price, **Delta** (absolute
  and percent), and a coloured sign. Add and remove symbols in the panel; the list
  is persisted under one `aggregator.preferences` key in `localStorage`.
- **News** — **Headline**s from BBC, Guardian and Sky News feeds, filtered by the
  four **Topic** pills (Business, World, Technology, Politics) and ordered newest
  first. Each row links to the **Headline**'s URL and shows its **Outlet** and
  relative time.
- **Density** — both panels switch between `comfortable` and `compact`; compact
  tightens the quote rows and drops the news images.
- **Status** — the snapshot's fetch time, whether it came from the live snapshot
  or the checked-in offline copy, and a **Stale** marker after 45 minutes.

Stored preferences are healed on read: a corrupt or partial document, an unknown
Topic or Density, or a browser that blocks storage altogether degrades to working
defaults instead of breaking the page. A blocked storage still round-trips for the
session, in memory.

## Reading the code

New to the codebase? `docs/reading-the-code.md` gives a reading order through the
browser half and then the machine half, with what to look for in each file.

## Run it locally

ES modules and `fetch` do not work from `file://`, so serve the directory over HTTP:

```bash
python3 -m http.server 8137 --bind 127.0.0.1
```

Then open `http://127.0.0.1:8137/`. The page first tries the published snapshot and
falls back to the checked-in `data/snapshot.json`, so it works offline with the
last committed data.

## Refresh

`node scripts/refresh.js` fetches every **Feed** and **Quote**, validates the
result, and writes `data/snapshot.json`. `.github/workflows/refresh.yml` runs it
every 15 minutes and force-pushes that file to the orphan `data` branch; `main`
keeps the checked-in copy only as the offline fallback (ADR-0002). Fetching goes
through `curl` because Yahoo throttles on TLS fingerprint (ADR-0003).

A run is allowed to degrade rather than fail: a broken **Feed** is logged and
omitted, a throttled **Quote** falls back to CNBC or CoinGecko, and Guardian feeds
that answer 403 are simply left out of the headlines. The run only refuses to
publish when it has no quotes at all, leaving the previous snapshot in place.

## Layout

```
/
├── index.html                 # the page: both panels, controls, status line
├── styles.css                 # layout and the comfortable/compact modes
├── AGENTS.md                  # agent entry point: tracker + domain doc conventions
├── GLOSSARY.md                # the domain language the code and tickets use
├── docs/
│   ├── reading-the-code.md    # suggested reading order: browser half, then machine
│   ├── adr/                   # architecture decisions (static, snapshot, sources)
│   └── agents/                # issue tracker and domain-doc conventions
├── js/
│   ├── app.js                 # wiring: load, build the view model, render, persist
│   ├── snapshot.js            # loader: remote first, checked-in fallback
│   ├── viewmodel.js           # pure display seam: snapshot + preferences → panels
│   ├── preferences.js         # one storage key, healing reads, in-memory fallback
│   ├── vocab.js               # the one Topic + Density vocabulary
│   ├── watchlist.js           # symbol validation, add, remove
│   ├── freshness.js           # the single 45-minute Stale rule
│   └── render.js              # writes the view model into the DOM
├── scripts/
│   ├── parsers.js             # pure parsers: parseFeed, parseSnapshot, parseQuote
│   ├── refresh.js             # the Refresh job
│   ├── check_repo.py          # validates HTML + docs links (also runs in CI)
│   └── bootstrap.py           # one-off repo setup (labels, checks)
├── tests/                     # node --test; fixtures are real captured documents
├── data/snapshot.json         # the offline fallback snapshot
└── .github/workflows/
    ├── validate.yml           # HTML, docs, and unit tests on every push
    └── refresh.yml            # every 15 minutes → publish to the `data` branch
```

## Checks

```bash
node --test tests/*.test.js    # unit tests
python3 scripts/check_repo.py  # the same doc + HTML checks CI runs
```

## Issues

Issues and specs live as GitHub issues, driven by the `gh` CLI. See
`docs/agents/issue-tracker.md` for the full command set.
