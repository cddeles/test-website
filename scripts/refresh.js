#!/usr/bin/env node
// The Refresh job: fetch every Feed and Quote, merge them, and write a Snapshot.
//
//     node scripts/refresh.js [--out data/snapshot.json]
//
// Everything goes through curl — see ADR-0003: Yahoo rate-limits on TLS
// fingerprint, so Node's fetch is throttled where curl on the same host is not.

import { execFile } from "node:child_process";
import { readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { parseFeed, parseQuote, parseSnapshot } from "./parsers.js";

const execFileAsync = promisify(execFile);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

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

const QUOTES = ["^GSPC", "^IXIC", "^DJI", "AAPL", "BTC-USD"];

const YAHOO_HOSTS = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"];

const CNBC_URL =
  "https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol" +
  "?symbols=.SPX|.IXIC|.DJI|AAPL&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1";

const COINGECKO_URL =
  "https://api.coingecko.com/api/v3/simple/price" +
  "?ids=bitcoin&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true";

const MAX_HEADLINES_PER_FEED = 12;

// Writes to stderr as well as stdout, and as an Actions annotation on CI, so a
// refusal cannot scroll past unnoticed.
function loud(message) {
  console.error(`${new Date().toISOString()} ERROR ${message}`);
  if (process.env.GITHUB_ACTIONS) console.log(`::error::${message}`);
}

function log(message) {
  console.log(`${new Date().toISOString()} ${message}`);
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export async function curlFetch(url) {
  const { stdout } = await execFileAsync(
    "curl",
    [
      "--http2",
      "--silent",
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
      "-w",
      "\n%{http_code}",
      url,
    ],
    { maxBuffer: 20 * 1024 * 1024 },
  );

  const split = stdout.lastIndexOf("\n");
  return { status: Number(stdout.slice(split + 1)), body: stdout.slice(0, split) };
}

async function fetchFeeds({ fetchText }) {
  const headlines = [];
  const failures = [];
  let trimmed = 0;

  for (const feed of FEEDS) {
    const label = `${feed.outlet} ${feed.topic}`;
    try {
      const { status, body } = await fetchText(feed.url);
      if (status !== 200) throw new Error(`HTTP ${status}`);

      const parsed = parseFeed(body, { outlet: feed.outlet, topic: feed.topic });
      if (!parsed.ok) throw new Error(parsed.error);
      if (parsed.headlines.length === 0) throw new Error("no items with title, link, time and image");

      const kept = parsed.headlines.slice(0, MAX_HEADLINES_PER_FEED);
      trimmed += parsed.headlines.length - kept.length;
      headlines.push(...kept);
      log(`feed ok    ${label}: ${kept.length} headlines (${parsed.skipped} skipped)`);
    } catch (error) {
      failures.push(label);
      log(`feed FAIL  ${label}: ${error.message}`);
    }
  }

  if (trimmed > 0) log(`trimmed ${trimmed} older headlines beyond ${MAX_HEADLINES_PER_FEED} per feed`);

  return { headlines, failures };
}

async function fetchFromYahoo({ fetchText, forbidden, symbol, wait }) {
  const path = `/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`;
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
          break;
        } else {
          lastError = `HTTP ${status}`;
          if (status !== 429) break;
          log(`quote throttled ${symbol} ${host}: HTTP 429 (attempt ${attempt})`);
        }
      } catch (error) {
        lastError = error.message;
      }
      await wait(750 * attempt);
    }
  }

  return { ok: false, error: lastError };
}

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
        continue;
      }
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

function newestFirst(headlines) {
  return [...headlines].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
}

// The job minus the filesystem: inject fetchText to exercise the degrade paths.
export async function refresh({ fetchText = curlFetch, now = () => new Date(), retryDelayMs = 750 } = {}) {
  const [feeds, quotes] = await Promise.all([
    fetchFeeds({ fetchText }),
    fetchQuotes({ fetchText, wait: (ms) => sleep(retryDelayMs ? ms : 0) }),
  ]);

  if (quotes.quotes.length === 0) {
    return { ok: false, reason: `no quotes fetched (${quotes.failures.join(", ")})`, ...feeds, ...quotes };
  }

  const order = new Map(QUOTES.map((symbol, index) => [symbol, index]));
  const snapshot = {
    fetchedAt: now().toISOString().replace(/\.\d{3}Z$/, "Z"),
    quotes: quotes.quotes.sort((a, b) => order.get(a.symbol) - order.get(b.symbol)),
    headlines: newestFirst(feeds.headlines),
  };

  const validated = parseSnapshot(snapshot);
  if (!validated.ok) {
    return { ok: false, reason: `built snapshot is invalid: ${validated.errors.join("; ")}`, ...feeds, ...quotes };
  }

  return {
    ok: true,
    snapshot,
    feedFailures: feeds.failures,
    quoteFailures: quotes.failures,
    forbidden: quotes.forbidden,
  };
}

async function previousSnapshot(path) {
  try {
    const parsed = parseSnapshot(await readFile(path, "utf8"));
    return parsed.ok ? parsed.snapshot : null;
  } catch {
    return null;
  }
}

async function main() {
  const outIndex = process.argv.indexOf("--out");
  const outPath = resolve(ROOT, outIndex === -1 ? "data/snapshot.json" : process.argv[outIndex + 1]);

  const result = await refresh();

  if (!result.ok) {
    log(`refresh FAILED: ${result.reason}; keeping the previous snapshot`);
    process.exitCode = 1;
    return;
  }

  const previous = await previousSnapshot(outPath);
  const temporary = `${outPath}.tmp`;
  await writeFile(temporary, `${JSON.stringify(result.snapshot, null, 1)}\n`, "utf8");
  await rename(temporary, outPath);

  log(
    `published ${outPath}: ${result.snapshot.quotes.length}/${QUOTES.length} quotes, ` +
      `${result.snapshot.headlines.length} headlines from ${FEEDS.length - result.feedFailures.length}/${FEEDS.length} feeds` +
      (previous ? `, replacing a snapshot from ${previous.fetchedAt}` : ""),
  );

  if (result.feedFailures.length > 0) log(`degraded: feeds unavailable: ${result.feedFailures.join(", ")}`);
  if (result.quoteFailures.length > 0) log(`degraded: quotes unavailable: ${result.quoteFailures.join(", ")}`);
  if (result.forbidden.length > 0) loud(`403 from ${result.forbidden.join(", ")} — served by fallbacks`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    log(`refresh FAILED: ${error.stack ?? error.message}`);
    process.exitCode = 1;
  });
}
