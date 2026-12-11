# test-website

> Template starter: GitHub remote wired, issue tracker configured, `gh`-driven
> ticket flow ready, CI validating docs and HTML. Replace this line when you
> fork this template for real work.

## Layout

```
/
├── AGENTS.md                  # agent entry point: tracker + domain doc conventions
├── README.md                  # this file
├── docs/agents/
│   ├── issue-tracker.md       # gh commands: create/read/link/claim/close
│   └── domain.md              # how GLOSSARY.md and docs/adr/ are consumed
├── scripts/
│   ├── bootstrap.py           # post-template setup: labels, remote, sanity checks
│   ├── check_repo.py          # validates HTML + local doc links (also runs in CI)
│   ├── parsers.js             # pure parsers: parseFeed, parseSnapshot, parseQuote
│   └── refresh.js             # the Refresh job: fetches feeds + quotes, writes a snapshot
├── tests/                     # node --test; fixtures are real captured documents
└── .github/workflows/
    ├── validate.yml           # HTML, docs, and unit tests
    └── refresh.yml            # every 15 minutes → publish snapshot to the `data` branch
```

## Refresh

`node scripts/refresh.js` fetches the eight **Feed**s and five **Quote**s, validates
the result, and writes `data/snapshot.json`. `.github/workflows/refresh.yml` runs it every 15 minutes
and force-pushes the file to the orphan `data` branch; `main` keeps the checked-in
copy only as the offline fallback (ADR-0002). Fetching goes through `curl` because
Yahoo throttles on TLS fingerprint (ADR-0003).

A run is allowed to degrade: a failing **Feed** is logged and omitted, a throttled
**Quote** falls back to CNBC/CoinGecko, and the run still publishes. It only refuses
to publish when it has no quotes at all, leaving the previous snapshot in place.

## First run after creating from the template

GitHub copies files only — labels, issues, and secrets do not come along. Run this
once, from the repo root:

```bash
python3 scripts/bootstrap.py
```

It verifies `gh` auth, resolves the repo from `origin`, creates the missing
`wayfinder:*` labels, and runs `scripts/check_repo.py`.

## Local checks

```bash
python3 scripts/check_repo.py     # same script CI runs
```

## Creating a new repo from this template

```bash
gh repo create <owner>/<name> --private --template <owner>/<this-template> --clone
cd <name> && python3 scripts/bootstrap.py
```

Then start with `/grilling` (or `/wayfinder` for multi-session work) — the repo is
already configured, nothing else to set up.

## Issues

Issues and specs live as GitHub issues, driven by the `gh` CLI. See
`docs/agents/issue-tracker.md` for the full command set.
