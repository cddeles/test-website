# Snapshot published to a `data` branch, not `main`

The 15-minute refresh writes `data/snapshot.json` and force-pushes it to an orphan `data` branch; the page fetches it from `raw.githubusercontent.com`, which sends `access-control-allow-origin: *`.

**Considered Options**: committing the snapshot to `main` every 15 minutes (~96 bot commits/day, drowning the issue and commit trail we use to test the skills); deploying Pages from a build artifact (needs a paid plan for a private repo, and we chose local-first). A `data` branch gives the same freshness with zero noise on `main` and no hosting bill. Consequence: `main` holds a checked-in `data/snapshot.json` only as an offline fallback, and the page must fall back to it when the CDN fetch fails.
