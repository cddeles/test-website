// parsers.js — the pure parsers for the Refresh job.
//
// WHO CALLS THIS: scripts/refresh.js (in Node, to turn fetched documents into
// data), and also the browser — js/snapshot.js imports `parseSnapshot` to
// validate what it downloads. That shared import is why this file must stay
// dependency-free and must work in both Node and a browser.
//
// WHAT IT TALKS TO: nothing. No I/O, no network, no filesystem: give them a
// document, get data or an invalid result back. They return `{ok, ...}` instead
// of throwing for every *parse* failure, because a broken feed must not take the
// whole Refresh down.
//
// The one exception, stated here because the header would otherwise be a lie:
// `decodeEntities` calls `String.fromCodePoint`, which throws a RangeError on a
// numeric entity above U+10FFFF (`&#1114112;`). A feed carrying one escapes this
// module as an exception rather than as `{ok: false}`. The only caller,
// scripts/refresh.js `fetchFeeds`, wraps the call in try/catch, so the run
// degrades to "that feed failed" — but nothing else in the app may assume these
// functions cannot throw.
//
// BEGINNER NOTE — "pure parser": text in, plain object out, no side effects. The
// `{ ok, ... }` result shape is used instead of throwing so a caller can decide
// what a failure means. One broken feed is a log line; it is not an exception.

// The named entities that actually appear in these feeds. Numeric entities
// (&#8217; and &#x2019;) are handled below by code point, so this table only
// needs the handful of named ones.
const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

// Turn HTML/XML entities back into characters: "AT&amp;T" becomes "AT&T".
//
// The regex matches an entity as `&` … `;`, and the callback decides what each
// match means. Using a callback rather than a replacement string is deliberate:
// it runs per match and can compute the answer, which a fixed string cannot.
// Returning `match` (the original text) for an unknown name leaves it untouched
// rather than deleting it.
function decodeEntities(text) {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, body) => {
    if (body[0] === "#") {
      // "#x2019" is hex, "#8217" is decimal. `parseInt` with a radix says which:
      // 16 for hex, 10 for decimal. `fromCodePoint` turns the number back into a
      // character — it handles values above 0xFFFF, which the older
      // `fromCharCode` cannot. Its limit is 0x10FFFF, and `Number.isFinite` is
      // NOT that check: `&#1114112;` is finite and still makes this throw a
      // RangeError (see the file header). A guard would be
      // `code >= 0 && code <= 0x10ffff`, and it is not there today.
      const code = body[1] === "x" || body[1] === "X"
        ? Number.parseInt(body.slice(2), 16)
        : Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[body] ?? match;
  });
}

// The readable text of a tag's contents: strip child markup, decode entities,
// collapse runs of whitespace to one space, trim the ends.
function textOf(fragment) {
  // RSS may wrap a value in CDATA, which is a "don't parse this as markup" box.
  // If the whole fragment is one CDATA section, its contents are the text; the
  // `[\s\S]` pair is the standard way to write "any character including
  // newlines", because a plain `.` does not match them.
  const cdata = fragment.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  // Otherwise remove every `<...>` run, leaving only text.
  const inner = cdata ? cdata[1] : fragment.replace(/<[^>]+>/g, "");
  return decodeEntities(inner).replace(/\s+/g, " ").trim();
}

// The text inside the first `<name>…</name>` in a block, or "" when absent.
// The tag name is interpolated into the pattern, so `tag(block, "pubDate")`
// works without a function per element. `i` makes it case-insensitive, and
// `(?:\\s[^>]*)?` allows attributes such as `<link href="...">`.
function tag(block, name) {
  const match = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return match ? textOf(match[1]) : "";
}

// The item's URL. RSS puts it in the element's text; Atom puts it in an
// attribute (`<link href="...">`), so both are tried. This is the one place the
// two formats genuinely differ.
function linkOf(block) {
  const text = tag(block, "link");
  if (text) return text;
  // Atom puts the URL in an attribute rather than in the element's text.
  const match = block.match(/<link\b[^>]*\bhref\s*=\s*"([^"]+)"/i);
  return match ? decodeEntities(match[1]) : "";
}

// The value of one attribute in a fragment: `attribute('<media:content url="x">', "url")`.
function attribute(fragment, name) {
  const match = fragment.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, "i"));
  return match ? decodeEntities(match[1]) : "";
}

// The best image URL a feed item offers, or "".
//
// Three conventions are tried in order of quality, because publishers are
// inconsistent about which they supply:
//   <media:thumbnail url>          — one image, smallest metadata
//   <media:content url width>      — several sizes; the widest is chosen
//   <enclosure type="image/…">     — the old podcast-era form
function imageOf(block) {
  const thumbnail = block.match(/<media:thumbnail\b[^>]*>/i);
  if (thumbnail) {
    const url = attribute(thumbnail[0], "url");
    if (url) return url;
  }

  // `matchAll` returns every match, where `match` returns only the first.
  // Spreading it into an array is needed to use `.map`/`.sort` on the results.
  const contents = [...block.matchAll(/<media:content\b[^>]*>/gi)];
  const widest = contents
    .map((m) => ({ url: attribute(m[0], "url"), width: Number(attribute(m[0], "width")) || 0 }))
    // A missing width attribute becomes 0 so the sort below has numbers to
    // compare; without it, sorting would compare NaN and keep the feed's order.
    .filter((c) => c.url)
    // Descending width: `b - a`. The `[0]` takes the first, i.e. the widest.
    .sort((a, b) => b.width - a.width)[0];
  if (widest) return widest.url;

  const enclosure = block.match(/<enclosure\b[^>]*type="image\/[^"]*"[^>]*>/i);
  if (enclosure) return attribute(enclosure[0], "url");

  return "";
}

// Normalise any date string a feed uses into "2026-12-12T10:14:44Z".
//
// Feeds emit RFC 822 ("Sat, 12 Dec 2026 10:14:44 GMT") or ISO 8601; `new Date`
// parses both. The trailing `.replace` drops the milliseconds that
// `toISOString()` always adds, so two snapshots of the same second have
// identical text — which makes diffs and equality checks sane.
function isoTimestamp(raw) {
  const when = new Date(raw);
  return Number.isNaN(when.getTime()) ? "" : when.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/**
 * Validate a Snapshot document.
 *
 * @param {string|object} text - JSON text, or an already-parsed object
 * @returns {{ok: true, snapshot: object} | {ok: false, errors: string[]}} `errors`
 *   lists every problem at once, not just the first
 *
 * This is the contract the whole app trusts: the browser refuses to render a
 * document that fails here, and the Refresh job refuses to publish one. Both
 * call this same function, so "valid" cannot mean two different things in two
 * places.
 *
 * It also normalises one field: an absent `imageUrl` becomes "", because a Feed
 * supplying no image is legal and the renderer draws a placeholder for "".
 */
export function parseSnapshot(text) {
  let snapshot;
  try {
    snapshot = typeof text === "string" ? JSON.parse(text) : text;
  } catch (error) {
    return { ok: false, errors: [`not valid JSON: ${error.message}`] };
  }

  // Collect every error rather than returning at the first: a caller fixing a
  // hand-written fixture wants the whole list, not one item per run.
  const errors = [];
  // Three checks in one: `null` passes `typeof === "object"`, and an array does
  // too, so both are excluded explicitly.
  if (snapshot === null || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    return { ok: false, errors: ["snapshot is not an object"] };
  }
  if (typeof snapshot.fetchedAt !== "string" || Number.isNaN(Date.parse(snapshot.fetchedAt))) {
    errors.push("fetchedAt is missing or unparsable");
  }
  if (!Array.isArray(snapshot.quotes)) errors.push("quotes is not an array");
  if (!Array.isArray(snapshot.headlines)) errors.push("headlines is not an array");

  // The array checks are repeated before iterating because the errors above do
  // not stop execution: `forEach` on a non-array would throw.
  if (Array.isArray(snapshot.quotes)) {
    snapshot.quotes.forEach((quote, index) => {
      for (const field of ["symbol", "currency"]) {
        // `quote?.[field]` is optional chaining: a `null` row yields undefined
        // instead of throwing, so the error is reported rather than crashing.
        if (typeof quote?.[field] !== "string" || !quote[field]) {
          errors.push(`quotes[${index}].${field} is missing`);
        }
      }
      for (const field of ["price", "previousClose"]) {
        // `Number.isFinite` rejects NaN and Infinity as well as non-numbers,
        // which `typeof x === "number"` alone would let through.
        if (typeof quote?.[field] !== "number" || !Number.isFinite(quote[field])) {
          errors.push(`quotes[${index}].${field} is not a finite number`);
        }
      }
    });
  }

  if (Array.isArray(snapshot.headlines)) {
    snapshot.headlines.forEach((headline, index) => {
      if (headline === null || typeof headline !== "object") {
        errors.push(`headlines[${index}] is not an object`);
        // `return` inside forEach skips to the next item; it does not stop the
        // loop, which is what we want while collecting errors.
        return;
      }
      for (const field of ["title", "outlet", "topic", "link"]) {
        if (typeof headline[field] !== "string" || !headline[field]) {
          errors.push(`headlines[${index}].${field} is missing`);
        }
      }
      // An image is optional (#6): a Feed can supply none, and the renderer
      // draws a placeholder. An absent image is normalised to "" so every
      // accepted headline carries a string; a non-string is still invalid.
      //
      // Note this mutates the object it was given — acceptable because the
      // caller treats a successful result as a fresh value, and it keeps the
      // snapshot shape uniform for every downstream reader.
      if (headline.imageUrl === undefined || headline.imageUrl === null) {
        headline.imageUrl = "";
      } else if (typeof headline.imageUrl !== "string") {
        errors.push(`headlines[${index}].imageUrl is not a string`);
      }
      if (typeof headline.publishedAt !== "string" || Number.isNaN(Date.parse(headline.publishedAt))) {
        errors.push(`headlines[${index}].publishedAt is missing or unparsable`);
      }
    });
  }

  return errors.length === 0 ? { ok: true, snapshot } : { ok: false, errors };
}

/**
 * Turn one RSS or Atom document into Headlines.
 *
 * @param {string} xml - the feed's raw text
 * @param {{outlet: string, topic: string}} attribution - stamped onto every
 *   headline; a Feed does not say who publishes it or which Topic it belongs to
 * @returns {{ok: true, headlines: object[], skipped: number} | {ok: false, error: string}}
 *   `skipped` counts items missing title, link, time or image
 *
 * An item missing any of those four fields is dropped. The three text fields are
 * required because a headline without them cannot be rendered; the image is
 * required by this parser even though the snapshot schema allows "" (see the
 * note in parseSnapshot) — a real feed item almost always carries one, and
 * dropping the rest keeps the panel visually even.
 */
export function parseFeed(xml, { outlet, topic }) {
  // The first guard is cheap and catches the common failure: a 403 page, an
  // HTML error page, or an empty body is not a feed at all.
  if (typeof xml !== "string" || !/<(rss|feed)\b/i.test(xml)) {
    return { ok: false, error: "not an RSS or Atom document" };
  }

  // A truncated document is the failure mode that matters: a partial download
  // cuts off mid-item, and a parser that shrugged would publish half a feed as
  // though it were the whole thing. Counting opens against closes catches it
  // without a real XML parser.
  const opens = (xml.match(/<(item|entry)\b/gi) ?? []).length;
  const closes = (xml.match(/<\/(item|entry)>/gi) ?? []).length;
  if (opens !== closes || !/<\/(rss|feed)>/i.test(xml)) {
    return { ok: false, error: `truncated or malformed document (${opens} items opened, ${closes} closed)` };
  }

  // `\1` is a backreference to the first capture group: it requires the closing
  // tag to match the opening one, so an `<item>` cannot be closed by `</entry>`.
  // `matchAll` needs the `g` flag and returns one entry per block.
  const blocks = [...xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)].map((m) => m[0]);
  if (blocks.length === 0) {
    return { ok: true, headlines: [], skipped: 0 };
  }

  const headlines = [];
  let skipped = 0;

  for (const block of blocks) {
    const title = tag(block, "title");
    const link = linkOf(block);
    // Three different date element names, in order of likelihood. `||` takes
    // the first non-empty one because `tag` returns "" for a missing element.
    const publishedAt = isoTimestamp(tag(block, "pubDate") || tag(block, "published") || tag(block, "dc:date"));
    const imageUrl = imageOf(block);

    if (!title || !link || !publishedAt || !imageUrl) {
      skipped += 1;
      continue;
    }

    // `outlet` and `topic` are closed over from the arguments — that is the
    // attribution the feed itself cannot provide.
    headlines.push({ title, outlet, topic, link, imageUrl, publishedAt });
  }

  return { ok: true, headlines, skipped };
}

// Quote payload shapes: Yahoo's chart endpoint, CNBC's quote service (fallback
// for equities and indices), CoinGecko's simple price (crypto only).
//
// Each provider answers a different shape, so there is one small function per
// provider below, all returning the same Quote shape. `parseQuote` tries each
// in turn.

// CNBC names symbols differently from Yahoo. Only the three indices need
// translating; a plain equity ticker is the same on both.
const CNBC_SYMBOLS = new Map([
  ["^GSPC", ".SPX"],
  ["^IXIC", ".IXIC"],
  ["^DJI", ".DJI"],
]);

const COINGECKO_IDS = new Map([["BTC-USD", "bitcoin"]]);

function roundCents(value) {
  // Snap a computed price to the cent. Multiplying by 100, rounding to an
  // integer and dividing back removes the binary-float dust that makes
  // 7108.97 - 7046.57 come out as 62.400000000000546.
  //
  // `Math.round` breaks ties toward +Infinity (so -0.5 → -0), which is fine
  // here: these are differences between positive prices, and half a cent in a
  // derived previous-close is not a value anyone reads.
  return Math.round(value * 100) / 100;
}

// Coerce whatever a provider sent into a number, or NaN.
//
// Providers are inconsistent: some send `7108.97`, some send `"7,108.97"`.
// Stripping commas, spaces and a leading `+` before `parseFloat` covers both.
// NaN is the failure value on purpose — `Number.isFinite` at the call site then
// rejects it with no extra branch.
function numeric(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  if (typeof value !== "string") return NaN;
  return Number.parseFloat(value.replace(/[,\s+]/g, ""));
}

// Yahoo chart endpoint → Quote. The path into the payload is deep and any step
// may be missing, so `?.` at each level turns a missing price into `undefined`
// rather than a TypeError.
function yahooQuote(payload, symbol) {
  const meta = payload?.chart?.result?.[0]?.meta;
  if (!meta) return null;

  const price = numeric(meta.regularMarketPrice);
  const previousClose = numeric(meta.chartPreviousClose);
  if (!Number.isFinite(price) || !Number.isFinite(previousClose)) return null;

  return { symbol, price, previousClose, currency: meta.currency ?? "USD" };
}

// CNBC quote service → Quote. The payload carries one row per requested symbol,
// so the row is found by its CNBC spelling.
function cnbcQuote(payload, symbol) {
  const quotes = payload?.FormattedQuoteResult?.FormattedQuote;
  if (!Array.isArray(quotes)) return null;

  const wanted = CNBC_SYMBOLS.get(symbol) ?? symbol;
  const row = quotes.find((q) => q.symbol === wanted);
  if (!row) return null;

  const price = numeric(row.last);
  // CNBC reports the day's change, not the previous close, so the previous
  // close is derived: price minus change.
  const change = numeric(row.change);
  if (!Number.isFinite(price) || !Number.isFinite(change)) return null;

  return {
    symbol,
    price,
    previousClose: roundCents(price - change),
    currency: row.currencyCode ?? "USD",
  };
}

// CoinGecko simple price → Quote. It reports a 24-hour percentage change rather
// than a previous close, so the close is back-solved from the percentage:
// price = close × (1 + pct/100), therefore close = price / (1 + pct/100).
function coingeckoQuote(payload, symbol) {
  const id = COINGECKO_IDS.get(symbol);
  const row = id ? payload?.[id] : null;
  if (!row) return null;

  const price = numeric(row.usd);
  const changePercent = numeric(row.usd_24h_change);
  if (!Number.isFinite(price) || !Number.isFinite(changePercent)) return null;

  const factor = 1 + changePercent / 100;
  // A 100% drop makes the factor zero (division by zero → Infinity) and a
  // larger one makes it negative. Either way the close is not meaningful.
  if (factor <= 0) return null;

  return { symbol, price, previousClose: roundCents(price / factor), currency: "USD" };
}

/**
 * Turn one provider payload into a Quote, trying each provider's shape.
 *
 * @param {string|object} text - JSON text, or an already-parsed object
 * @param {string} symbol - the symbol as this app spells it, e.g. "^GSPC"
 * @returns {{ok: true, quote: object} | {ok: false, error: string}}
 *
 * The `??` chain is the whole dispatch: the first provider whose shape matches
 * and whose fields are usable wins, and it needs no flag saying which provider
 * answered, because all three return the same Quote shape.
 */
export function parseQuote(text, symbol) {
  let payload;
  try {
    payload = typeof text === "string" ? JSON.parse(text) : text;
  } catch (error) {
    return { ok: false, error: `not valid JSON: ${error.message}` };
  }

  const quote = yahooQuote(payload, symbol) ?? cnbcQuote(payload, symbol) ?? coingeckoQuote(payload, symbol);
  return quote ? { ok: true, quote } : { ok: false, error: `no usable quote for ${symbol}` };
}
