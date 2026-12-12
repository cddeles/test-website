# Reading the code

A suggested order for reading this repo for the first time. It assumes you know
some JavaScript but not necessarily modules, `async`/`await`, the DOM, or how a
GitHub Action works. Every file listed here has a header comment saying what it
is, who calls it and what it talks to — read that header first, then the code.

Read the browser half first. It is where the product is; the machine half only
exists to feed it.

## The shape of the thing, in four sentences

A scheduled job (the **Refresh**) fetches quotes and news headlines and publishes
them as one JSON document (a **Snapshot**). The page downloads that document,
combines it with your stored preferences (watchlist, topic, density) in one pure
function, and paints the two panels from the result. There is no server, no build
step and no framework — the browser loads `js/app.js` as an ES module and that is
the whole program (ADR-0001).

## Browser half

| # | File | Read it for |
|---|------|-------------|
| 1 | `js/vocab.js` | The four Topics and two Densities, in one place. Start here because it is the smallest file in the repo and shows what an ES module's `export` does. |
| 2 | `js/freshness.js` | The 45-minute **Stale** rule. Nine lines, one idea, and the clearest example of why a rule lives in exactly one file. |
| 3 | `js/viewmodel.js` | The heart of the front end: snapshot + preferences → every string and flag the screen needs. Read this one properly. If you understand `buildViewModel`, you understand the app. |
| 4 | `js/render.js` | The other side of that seam: a plain object goes in, DOM comes out, no decisions. Notice how little there is to read once the decisions are elsewhere. |
| 5 | `js/app.js` | The wiring: load, build, render, then event handlers that change preferences and redraw one panel. This is where `async`/`await`, event delegation and focus management actually show up. |
| 6 | `js/preferences.js` | `localStorage`, and everything that goes wrong with it. If you have ever had a page break because storage was blocked, this is the fix for that. |
| 7 | `js/watchlist.js` | The symbol rules: a regex, a message, and two pure list operations. A good place to practise reading a regex. |
| 8 | `js/snapshot.js` | The fallback chain: remote first, checked-in copy second. Shows `fetch`, `await`, and how injecting a dependency makes network code testable. |
| 9 | `index.html`, `styles.css` | Read after the JavaScript. The HTML is the skeleton `js/app.js` fills; the CSS is grouped by the thing it styles, with a banner over each block. |

## Machine half

| # | File | Read it for |
|---|------|-------------|
| 10 | `scripts/parsers.js` | Turning text into data: entity decoding, a regex per element, and three providers' JSON shapes normalised into one **Quote**. This is the densest code in the repo, and the comments explain each part. |
| 11 | `scripts/refresh.js` | The job: `curl` instead of `fetch` (ADR-0003 explains why), two hosts and two fallbacks per quote, and a write that cannot leave a half-written file. |
| 12 | `.github/workflows/refresh.yml` | The schedule, and the orphan-branch force-push that publishes the snapshot. Read this with ADR-0002 open. |
| 13 | `.github/workflows/validate.yml` | What "the checks pass" means: compile, test, check. |
| 14 | `scripts/check_repo.py`, `scripts/bootstrap.py` | Repo plumbing, in Python. Optional — read only if you want to change the checks. |

## Tests

`tests/*.test.js` run on Node's built-in runner: `node --test tests/*.test.js`. No
install step, no framework. Each file opens with a note on what it defends and
how to read one case; the test names are the behaviours.

A good test here arranges a snapshot and some preferences, calls one function,
and asserts on the plain object that comes back — nothing about class names, the
DOM, or the network. If a test would break when you rename a CSS class, it is
testing the wrong thing.

## Where the decisions and the words live

- **`GLOSSARY.md`** — the words: **Quote**, **Delta**, **Watchlist**, **Outlet**,
  **Feed**, **Topic**, **Headline**, **Refresh**, **Snapshot**, **Stale**,
  **Density**. The code and the docs use these words and no synonyms.
- **`docs/adr/`** — the decisions that would be surprising without context: no
  build step, snapshot on a `data` branch, keyless sources only. Each one names
  the alternatives it rejected.
- **`docs/agents/`** — conventions for an agent working here (issue tracker,
  domain docs). Skim `AGENTS.md` too.

## Running it while you read

```bash
python3 -m http.server 8137 --bind 127.0.0.1   # then open http://127.0.0.1:8137/
node --test tests/*.test.js                    # unit tests
python3 scripts/check_repo.py                  # the doc + HTML checks CI runs
```

ES modules and `fetch` do not work from `file://`, which is why the server is
needed. The page falls back to the checked-in `data/snapshot.json`, so it works
with no network — showing whatever the last committed snapshot held.
