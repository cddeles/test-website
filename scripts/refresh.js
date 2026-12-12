#!/usr/bin/env node
// refresh.js — the Refresh job: fetch every Feed and Quote, merge them, and
// write a Snapshot.
//
//     node scripts/refresh.js [--out data/snapshot.json]
//
// `--out` is resolved relative to the repository root (not the current working
// directory).
//
// WHO CALLS THIS: .github/workflows/refresh.yml, every 15 minutes. You can also
// run it by hand — that is what the line above is for.
//
// WHAT IT TALKS TO: the network (through `curl`), the filesystem (one JSON file),
// and ./parsers.js for turning documents into data.
//
// Everything goes through curl — see ADR-0003: Yahoo rate-limits on TLS
// fingerprint, so Node's fetch is throttled where curl on the same host is not.
//
// BEGINNER NOTE — the shebang on line 1 (`#!/usr/bin/env node`) is what lets
// `./scripts/refresh.js` run as a program. `node scripts/refresh.js` works
// without it.
//
// BEGINNER NOTE — ESM in Node: these `import` lines need "type": "module" in
// package.json, or a .mjs extension. package.json sets it. Unlike the browser,
// Node also allows the `node:` prefixed built-ins below.

import { execFile } from "node:child_process";
import { readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { parseFeed, parseQuote, parseSnapshot } from "./parsers.js";

// The callback-style `execFile` turned into a promise-returning function, so it
// can be `await`ed. Without this, the rest of the file would be nested callbacks.
const execFileAsync = promisify(execFile);

// An ES module has no `__dirname`, so the directory is recovered from
// `import.meta.url`, which is this file's own file:// URL. The result is the
// repo root, because this file lives in scripts/.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Yahoo 403s a request with no browser-like User-Agent. This is a real Chrome
// string, and it is the only reason plain `curl` gets past the first gate.
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

// The Feed table: one row per RSS document, naming the Outlet and the Topic it
// belongs to, because a feed itself declares neither.
//
// Adding an Outlet is one line here — but check it answers 200 from a GitHub
// runner first. The three Guardian rows below are the cautionary case: they
// answer 403 today, from a runner and from a home connection alike, so they
// contribute no headlines and every run logs them as failed. They are left in the
// table deliberately, so the failure stays visible in the run log instead of the
// Outlet quietly disappearing. (ADR-0003 records the same 403 problem for CNBC's
// feeds; the Guardian rows are the same failure in this table.)
const FEEDS = [
  { outlet: "BBC", topic: "business", url: "https://feeds.bbci.co.uk/news/business/rss.xml" },
  { outlet: "Guardian", topic: "business", url: "https://www.theguardian.com/uk/business/rss" },
  { outlet: "BBC", topic: "world", url: "https://feeds.bbci.co.uk/news/world/rss.xml" },
  { outlet: "Guardian", topic: "world", url: "https://www.theguardian.com/world/rss" },
  { outlet: "Sky News", topic: "world", url: "https://feeds.skynews.com/feeds/rss/world.xml" },
  { outlet: "BBC", topic: "technology", url: "https://feeds.bbci.co.uk/news/technology/rss.xml" },
  { outlet: "Guardian", topic: "technology", url: "https://www.theguardian.com/uk/technology/rss" },
  { outlet: "BBC", topic: "politics", url: "https://feeds.bbci.co.uk/news/politics/rss.xml" },
];

// Every symbol the Refresh fetches, in display order. This is the full universe:
// the user's Watchlist chooses which of these are shown, and a symbol outside
// this list shows as "not in this snapshot" until it is added here.
//
// Adding one is THREE coordinated edits, not one:
//   1. this list,
//   2. CNBC_URL above, whose `symbols=` parameter names the equities it quotes,
//   3. CNBC_SYMBOLS / COINGECKO_IDS in scripts/parsers.js, which map this app's
//      spelling onto the fallback provider's.
// Miss any of them and the symbol still gets a Yahoo quote, so it looks fine —
// until Yahoo throttles and the fallback silently answers "no usable quote".
const QUOTES = ["^GSPC", "^IXIC", "^DJI", "AAPL", "BTC-USD"];

// Yahoo runs two interchangeable front ends; a throttled request to one is often
// answered by the other, so both are tried per symbol.
const YAHOO_HOSTS = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"];

// CNBC's keyless quote service, the fallback for equities and indices. One
// request returns every symbol at once, which is why the URL lists them all.
const CNBC_URL =
  "https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol" +
  "?symbols=.SPX|.IXIC|.DJI|AAPL&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1";

// CoinGecko's keyless simple-price endpoint, the fallback for crypto only.
const COINGECKO_URL =
  "https://api.coingecko.com/api/v3/simple/price" +
  "?ids=bitcoin&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true";

// A feed can run to 60+ items; twelve keeps the panel scannable and the snapshot
// small, and the newest items come first in every one of these feeds.
const MAX_HEADLINES_PER_FEED = 12;

// Writes to stderr as well as stdout, and as an Actions annotation on CI, so a
// refusal cannot scroll past unnoticed. `::error::` is GitHub Actions' own
// syntax: it puts the line in the run's error list instead of the log body.
function loud(message) {
  console.error(`${new Date().toISOString()} ERROR ${message}`);
  if (process.env.GITHUB_ACTIONS) console.log(`::error::${message}`);
}

function log(message) {
  console.log(`${new Date().toISOString()} ${message}`);
}

// A promise that settles after `ms` milliseconds. `setTimeout` alone takes a
// callback, so wrapping it is how you sleep inside `await`.
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * Fetch one URL with curl and hand back the status and body separately.
 *
 * @param {string} url
 * @returns {Promise<{status: number, body: string}>}
 * @throws when curl itself fails (DNS, timeout, connection reset)
 *
 * BEGINNER NOTE — why curl and not `fetch`: see ADR-0003. Node's TLS handshake
 * looks different from a browser's, and Yahoo throttles on that fingerprint
 * regardless of IP. curl's `--http2` handshake is not throttled.
 *
 * The arguments are a list, not a shell string: `execFile` runs curl directly
 * with no shell in between, so a URL containing `&` or `;` cannot be injected
 * as a command.
 */
export async function curlFetch(url) {
  const { stdout } = await execFileAsync(
    "curl",
    [
      "--http2",
      "--silent",
      // Show the error text on failure, but not the progress meter.
      "--show-error",
      "--compressed",
      "--max-time",
      "25",
      "-A",
      USER_AGENT,
      "-H",
      "Accept: application/json, application/rss+xml, application/xml;q=0.9, */*;q=0.8",
      "-H",
      "Accept-Language: en-GB,en;q=0.9",
      // `-w` appends the HTTP status after the body. curl does not fail on a 404
      // or 403 by itself, so without this the caller could not tell an error
      // page from real data.
      "-w",
      "\n%{http_code}",
      url,
    ],
    // Some feeds are several megabytes; the 1 MB default would truncate them.
    { maxBuffer: 20 * 1024 * 1024 },
  );

  // The status is the text after the last newline, and the body is everything
  // before it. `lastIndexOf` rather than `split` because the body itself
  // contains newlines.
  const split = stdout.lastIndexOf("\n");
  return { status: Number(stdout.slice(split + 1)), body: stdout.slice(0, split) };
}

// Every Feed, in order, degrading rather than failing. Returns whatever it got
// plus the labels of the feeds that did not answer.
async function fetchFeeds({ fetchText }) {
  const headlines = [];
  const failures = [];
  let trimmed = 0;

  for (const feed of FEEDS) {
    const label = `${feed.outlet} ${feed.topic}`;
    try {
      const { status, body } = await fetchText(feed.url);
      // A non-200 is thrown so the one catch below handles every feed failure,
      // whatever its kind.
      if (status !== 200) throw new Error(`HTTP ${status}`);

      const parsed = parseFeed(body, { outlet: feed.outlet, topic: feed.topic });
      if (!parsed.ok) throw new Error(parsed.error);
      // An empty feed is treated as a failure, not as success with no news:
      // every one of these outlets publishes something every hour.
      if (parsed.headlines.length === 0) throw new Error("no items with title, link, time and image");

      const kept = parsed.headlines.slice(0, MAX_HEADLINES_PER_FEED);
      trimmed += parsed.headlines.length - kept.length;
      // `push(...kept)` passes the array's items as separate arguments, which is
      // how you append many at once without a nested array.
      headlines.push(...kept);
      log(`feed ok    ${label}: ${kept.length} headlines (${parsed.skipped} skipped)`);
    } catch (error) {
      // A broken Feed is logged and left out; the run continues. This is the
      // "degrade rather than fail" rule from the spec.
      failures.push(label);
      log(`feed FAIL  ${label}: ${error.message}`);
    }
  }

  if (trimmed > 0) log(`trimmed ${trimmed} older headlines beyond ${MAX_HEADLINES_PER_FEED} per feed`);

  return { headlines, failures };
}

// One symbol from Yahoo, with both hosts and a retry each. Returns
// `{ok: true, quote}` or `{ok: false, error}` — never throws.
async function fetchFromYahoo({ fetchText, forbidden, symbol, wait }) {
  // Yahoo's chart endpoint: one day of daily data is enough for a price and a
  // previous close. The symbol is URL-encoded because "^GSPC" contains a
  // character with meaning in a URL.
  const path = `/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`;
  // Kept for the error message if every attempt fails, so the log says why.
  let lastError = "no host tried";

  for (const host of YAHOO_HOSTS) {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const { status, body } = await fetchText(`https://${host}${path}`);
        if (status === 200) {
          const parsed = parseQuote(body, symbol);
          if (parsed.ok) return parsed;
          lastError = parsed.error;
        } else if (status === 403) {
          // A 403 is a refusal, not throttling: report it at error level, then
          // still try the other host and the fallback source.
          loud(`${symbol} ${host} refused the request with HTTP 403`);
          forbidden.push(`${symbol} ${host}`);
          lastError = `HTTP 403 from ${host}`;
          // `break` leaves the attempt loop, not both loops: the other host is
          // still worth trying.
          break;
        } else {
          lastError = `HTTP ${status}`;
          // Only 429 (throttled) is worth retrying; any other status will
          // answer the same way again.
          if (status !== 429) break;
          log(`quote throttled ${symbol} ${host}: HTTP 429 (attempt ${attempt})`);
        }
      } catch (error) {
        lastError = error.message;
      }
      // Back off longer before each retry: 750ms, then 1500ms.
      await wait(750 * attempt);
    }
  }

  return { ok: false, error: lastError };
}

// The keyless fallback for one symbol: CNBC for equities and indices, CoinGecko
// for crypto. Same `{ok, quote}` shape as the Yahoo path, so the caller does not
// care which source answered.
async function fetchFromFallbackSource({ fetchText, symbol }) {
  const url = symbol === "BTC-USD" ? COINGECKO_URL : CNBC_URL;
  try {
    const { status, body } = await fetchText(url);
    if (status !== 200) return { ok: false, error: `HTTP ${status}` };
    return parseQuote(body, symbol);
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

// Every Quote, Yahoo first and the fallback second, collecting the failures.
async function fetchQuotes({ fetchText, wait }) {
  const quotes = [];
  const failures = [];
  const forbidden = [];

  for (const symbol of QUOTES) {
    let result = await fetchFromYahoo({ fetchText, forbidden, symbol, wait });

    if (!result.ok) {
      const fallback = await fetchFromFallbackSource({ fetchText, symbol });
      if (fallback.ok) {
        log(`quote ok    ${symbol}: ${fallback.quote.price} (fallback source)`);
        quotes.push(fallback.quote);
        // `continue` skips the rest of the loop body, so a symbol that succeeded
        // on the fallback is not also pushed into `failures`.
        continue;
      }
      // Both sources failed: keep both reasons, so the log says what was tried.
      result = { ok: false, error: `${result.error}; fallback: ${fallback.error}` };
    } else {
      log(`quote ok    ${symbol}: ${result.quote.price}`);
      quotes.push(result.quote);
      continue;
    }

    failures.push(symbol);
    log(`quote FAIL  ${symbol}: ${result.error}`);
  }

  return { quotes, failures, forbidden };
}

// Newest first. `[...headlines]` copies before sorting, because `.sort`
// mutates the array it is called on and the caller may still need the order it
// passed in.
function newestFirst(headlines) {
  return [...headlines].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
}

/**
 * Run one Refresh: fetch everything, merge, and validate the result.
 *
 * @param {object} [options]
 * @param {Function} [options.fetchText] - injectable; the tests replace curl with
 *   fixtures, so they exercise every degrade path with no network
 * @param {Function} [options.now] - injectable clock
 * @param {number} [options.retryDelayMs] - 0 makes the tests skip the waits
 * @returns {Promise<object>} `{ok: true, snapshot, feedFailures, quoteFailures,
 *   forbidden}` or `{ok: false, reason, feedFailures, quoteFailures, forbidden}`
 *
 * The job minus the filesystem: this function writes nothing, which is what lets
 * a test assert on the snapshot it would have written.
 */
export async function refresh({ fetchText = curlFetch, now = () => new Date(), retryDelayMs = 750 } = {}) {
  // `Promise.all` starts both halves at once and waits for both: quotes and
  // feeds are independent, so running them in series would double the runtime.
  const [feeds, quotes] = await Promise.all([
    fetchFeeds({ fetchText }),
    fetchQuotes({ fetchText, wait: (ms) => sleep(retryDelayMs ? ms : 0) }),
  ]);

  // The one condition the job refuses to publish on: no quotes at all means the
  // page's left panel would be empty, and the previous snapshot is better than
  // an empty one. Feeds are allowed to all fail; quotes are not.
  if (quotes.quotes.length === 0) {
    return {
      ok: false,
      reason: `no quotes fetched (${quotes.failures.join(", ")})`,
      feedFailures: feeds.failures,
      quoteFailures: quotes.failures,
      forbidden: quotes.forbidden,
    };
  }

  // Restore the display order defined by QUOTES. This is defensive rather than
  // load-bearing: `fetchQuotes` walks `QUOTES` in order and awaits each symbol
  // before starting the next, so the array already arrives ordered, and the sort
  // is a no-op today. It is kept so a future concurrent fetch cannot silently
  // reorder the panel. Note it sorts `quotes.quotes` in place, unlike
  // `newestFirst` below, which copies first.
  const order = new Map(QUOTES.map((symbol, index) => [symbol, index]));
  const snapshot = {
    // Second precision, no milliseconds: the same instant always serialises to
    // the same text, which keeps the published file's diffs readable.
    fetchedAt: now().toISOString().replace(/\.\d{3}Z$/, "Z"),
    quotes: quotes.quotes.sort((a, b) => order.get(a.symbol) - order.get(b.symbol)),
    headlines: newestFirst(feeds.headlines),
  };

  // Validate what we just built, with the same function the browser uses. A bug
  // here becomes "refused to publish", not "published a page that cannot load".
  const validated = parseSnapshot(snapshot);
  if (!validated.ok) {
    return {
      ok: false,
      reason: `built snapshot is invalid: ${validated.errors.join("; ")}`,
      feedFailures: feeds.failures,
      quoteFailures: quotes.failures,
      forbidden: quotes.forbidden,
    };
  }

  return {
    ok: true,
    snapshot,
    feedFailures: feeds.failures,
    quoteFailures: quotes.failures,
    forbidden: quotes.forbidden,
  };
}

// The snapshot currently on disk, or null. Used only to say "replacing a
// snapshot from …" in the log; a missing or unreadable file is not an error.
async function previousSnapshot(path) {
  try {
    const parsed = parseSnapshot(await readFile(path, "utf8"));
    return parsed.ok ? parsed.snapshot : null;
  } catch {
    return null;
  }
}

// The command-line half: run the job, write the file, and set the exit code.
async function main() {
  // Minimal argument parsing: find "--out" and take the next word. The path is
  // resolved against the repo ROOT rather than the current working directory.
  const outIndex = process.argv.indexOf("--out");
  let outArg = "data/snapshot.json";
  if (outIndex !== -1) {
    outArg = process.argv[outIndex + 1];
    if (!outArg || outArg.startsWith("-")) {
      console.error("Usage: node scripts/refresh.js [--out <path-relative-to-repo-root>]");
      process.exitCode = 1;
      return;
    }
  }
  const outPath = resolve(ROOT, outArg);

  const result = await refresh();

  if (!result.ok) {
    // Deliberately does NOT write: leaving the previous snapshot in place is
    // what keeps the page usable through a bad run.
    log(`refresh FAILED: ${result.reason}; keeping the previous snapshot`);
    if (result.feedFailures.length > 0) log(`degraded: feeds unavailable: ${result.feedFailures.join(", ")}`);
    // A non-zero exit code is how a CI step fails. The job still exits cleanly,
    // it just reports failure.
    process.exitCode = 1;
    return;
  }

  const previous = await previousSnapshot(outPath);
  const temporary = `${outPath}.tmp`;
  // Write to a temporary file and rename it over the target. `rename` is atomic
  // on one filesystem, so a reader either sees the old complete file or the new
  // one — never a half-written JSON document. A direct write could be
  // interrupted mid-file and leave the page with an unparsable snapshot.
  await writeFile(temporary, `${JSON.stringify(result.snapshot, null, 1)}\n`, "utf8");
  await rename(temporary, outPath);

  log(
    `published ${outPath}: ${result.snapshot.quotes.length}/${QUOTES.length} quotes, ` +
      `${result.snapshot.headlines.length} headlines from ${FEEDS.length - result.feedFailures.length}/${FEEDS.length} feeds` +
      (previous ? `, replacing a snapshot from ${previous.fetchedAt}` : ""),
  );

  // Degradation is reported, not hidden: the run succeeds, but the log says
  // what is missing from the snapshot it just published.
  if (result.feedFailures.length > 0) log(`degraded: feeds unavailable: ${result.feedFailures.join(", ")}`);
  if (result.quoteFailures.length > 0) log(`degraded: quotes unavailable: ${result.quoteFailures.join(", ")}`);
  if (result.forbidden.length > 0) loud(`403 from ${result.forbidden.join(", ")} — served by fallbacks`);
}

// Run `main` only when this file is the program being run, not when a test
// imports it. `process.argv[1]` is the script path Node was given, and
// `import.meta.url` is this module's URL — the same file, compared here in the
// same form. Without this guard, importing the module in a test would start a
// real refresh.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    // `error.stack` is the trace, which is what you want for an unexpected
    // crash; `error.message` is the fallback for a thrown non-Error.
    log(`refresh FAILED: ${error.stack ?? error.message}`);
    process.exitCode = 1;
  });
}
