// Pure parsers for the refresh job. No I/O: give them a document, get data or
// an invalid result back. They never throw on bad input, because a broken feed
// must not take the whole Refresh down.

const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

function decodeEntities(text) {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, body) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X"
        ? Number.parseInt(body.slice(2), 16)
        : Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[body] ?? match;
  });
}

function textOf(fragment) {
  const cdata = fragment.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  const inner = cdata ? cdata[1] : fragment.replace(/<[^>]+>/g, "");
  return decodeEntities(inner).replace(/\s+/g, " ").trim();
}

function tag(block, name) {
  const match = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return match ? textOf(match[1]) : "";
}

function linkOf(block) {
  const text = tag(block, "link");
  if (text) return text;
  // Atom puts the URL in an attribute rather than in the element's text.
  const match = block.match(/<link\b[^>]*\bhref\s*=\s*"([^"]+)"/i);
  return match ? decodeEntities(match[1]) : "";
}

function attribute(fragment, name) {
  const match = fragment.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, "i"));
  return match ? decodeEntities(match[1]) : "";
}

function imageOf(block) {
  const thumbnail = block.match(/<media:thumbnail\b[^>]*>/i);
  if (thumbnail) {
    const url = attribute(thumbnail[0], "url");
    if (url) return url;
  }

  const contents = [...block.matchAll(/<media:content\b[^>]*>/gi)];
  const widest = contents
    .map((m) => ({ url: attribute(m[0], "url"), width: Number(attribute(m[0], "width")) || 0 }))
    .filter((c) => c.url)
    .sort((a, b) => b.width - a.width)[0];
  if (widest) return widest.url;

  const enclosure = block.match(/<enclosure\b[^>]*type="image\/[^"]*"[^>]*>/i);
  if (enclosure) return attribute(enclosure[0], "url");

  return "";
}

function isoTimestamp(raw) {
  const when = new Date(raw);
  return Number.isNaN(when.getTime()) ? "" : when.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function parseSnapshot(text) {
  let snapshot;
  try {
    snapshot = typeof text === "string" ? JSON.parse(text) : text;
  } catch (error) {
    return { ok: false, errors: [`not valid JSON: ${error.message}`] };
  }

  const errors = [];
  if (snapshot === null || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    return { ok: false, errors: ["snapshot is not an object"] };
  }
  if (typeof snapshot.fetchedAt !== "string" || Number.isNaN(Date.parse(snapshot.fetchedAt))) {
    errors.push("fetchedAt is missing or unparsable");
  }
  if (!Array.isArray(snapshot.quotes)) errors.push("quotes is not an array");
  if (!Array.isArray(snapshot.headlines)) errors.push("headlines is not an array");

  if (Array.isArray(snapshot.quotes)) {
    snapshot.quotes.forEach((quote, index) => {
      for (const field of ["symbol", "currency"]) {
        if (typeof quote?.[field] !== "string" || !quote[field]) {
          errors.push(`quotes[${index}].${field} is missing`);
        }
      }
      for (const field of ["price", "previousClose"]) {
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

export function parseFeed(xml, { outlet, topic }) {
  if (typeof xml !== "string" || !/<(rss|feed)\b/i.test(xml)) {
    return { ok: false, error: "not an RSS or Atom document" };
  }

  const opens = (xml.match(/<(item|entry)\b/gi) ?? []).length;
  const closes = (xml.match(/<\/(item|entry)>/gi) ?? []).length;
  if (opens !== closes || !/<\/(rss|feed)>/i.test(xml)) {
    return { ok: false, error: `truncated or malformed document (${opens} items opened, ${closes} closed)` };
  }

  const blocks = [...xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)].map((m) => m[0]);
  if (blocks.length === 0) {
    return { ok: true, headlines: [], skipped: 0 };
  }

  const headlines = [];
  let skipped = 0;

  for (const block of blocks) {
    const title = tag(block, "title");
    const link = linkOf(block);
    const publishedAt = isoTimestamp(tag(block, "pubDate") || tag(block, "published") || tag(block, "dc:date"));
    const imageUrl = imageOf(block);

    if (!title || !link || !publishedAt || !imageUrl) {
      skipped += 1;
      continue;
    }

    headlines.push({ title, outlet, topic, link, imageUrl, publishedAt });
  }

  return { ok: true, headlines, skipped };
}

// Quote payload shapes: Yahoo's chart endpoint, CNBC's quote service (fallback
// for equities and indices), CoinGecko's simple price (crypto only).

// CNBC names symbols differently from Yahoo.
const CNBC_SYMBOLS = new Map([
  ["^GSPC", ".SPX"],
  ["^IXIC", ".IXIC"],
  ["^DJI", ".DJI"],
]);

const COINGECKO_IDS = new Map([["BTC-USD", "bitcoin"]]);

function roundCents(value) {
  return Math.round(value * 100) / 100;
}

function numeric(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  if (typeof value !== "string") return NaN;
  return Number.parseFloat(value.replace(/[,\s+]/g, ""));
}

function yahooQuote(payload, symbol) {
  const meta = payload?.chart?.result?.[0]?.meta;
  if (!meta) return null;

  const price = numeric(meta.regularMarketPrice);
  const previousClose = numeric(meta.chartPreviousClose);
  if (!Number.isFinite(price) || !Number.isFinite(previousClose)) return null;

  return { symbol, price, previousClose, currency: meta.currency ?? "USD" };
}

function cnbcQuote(payload, symbol) {
  const quotes = payload?.FormattedQuoteResult?.FormattedQuote;
  if (!Array.isArray(quotes)) return null;

  const wanted = CNBC_SYMBOLS.get(symbol) ?? symbol;
  const row = quotes.find((q) => q.symbol === wanted);
  if (!row) return null;

  const price = numeric(row.last);
  const change = numeric(row.change);
  if (!Number.isFinite(price) || !Number.isFinite(change)) return null;

  return {
    symbol,
    price,
    previousClose: roundCents(price - change),
    currency: row.currencyCode ?? "USD",
  };
}

function coingeckoQuote(payload, symbol) {
  const id = COINGECKO_IDS.get(symbol);
  const row = id ? payload?.[id] : null;
  if (!row) return null;

  const price = numeric(row.usd);
  const changePercent = numeric(row.usd_24h_change);
  if (!Number.isFinite(price) || !Number.isFinite(changePercent)) return null;

  const factor = 1 + changePercent / 100;
  if (factor <= 0) return null;

  return { symbol, price, previousClose: roundCents(price / factor), currency: "USD" };
}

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
