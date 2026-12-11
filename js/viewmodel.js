// The single front-end seam: a snapshot plus preferences becomes everything the
// two panels render. Pure — no DOM, no fetch, and no clock reads beyond `now`.

import { isStale } from "./freshness.js";

const money = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// Symbols the dashboard shows by name rather than code.
const NAMES = new Map([
  ["^GSPC", "S&P 500"],
  ["^IXIC", "Nasdaq"],
  ["^DJI", "Dow"],
  ["BTC-USD", "Bitcoin"],
]);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// The four Topics, in the order the selector shows them (GLOSSARY). The labels
// live here rather than in the renderer so the renderer only prints strings.
const TOPICS = [
  { slug: "business", label: "Business" },
  { slug: "world", label: "World" },
  { slug: "technology", label: "Technology" },
  { slug: "politics", label: "Politics" },
];

const DEFAULT_TOPIC = TOPICS[0].slug;
const TOPIC_SLUGS = new Set(TOPICS.map((topic) => topic.slug));

// A stored topic the selector doesn't know (or none at all) reads as the
// default. This is a render-time fallback only: healing the stored value is
// preference hardening (#10), not the selector's job.
function activeTopic(preferences) {
  return TOPIC_SLUGS.has(preferences.topic) ? preferences.topic : DEFAULT_TOPIC;
}

// The selector's contents, whether or not a snapshot loaded: the control has no
// data dependency, and the active flag stays a single decision either way.
export function topicOptions(preferences) {
  const topic = activeTopic(preferences);
  return {
    topic,
    topics: TOPICS.map((entry) => ({ ...entry, active: entry.slug === topic })),
  };
}

// The two Density modes (GLOSSARY), comfortable first so the default leads.
const DENSITIES = [
  { slug: "comfortable", label: "Comfortable" },
  { slug: "compact", label: "Compact" },
];

const DEFAULT_DENSITY = DENSITIES[0].slug;
const DENSITY_SLUGS = new Set(DENSITIES.map((density) => density.slug));

// Same fallback rule as Topic: unknown reads as the default here, and the
// stored value is left for #10 to heal.
function activeDensity(preferences) {
  return DENSITY_SLUGS.has(preferences.density) ? preferences.density : DEFAULT_DENSITY;
}

// Density has no data dependency either, so the control renders before a
// snapshot arrives and keeps working when none does.
export function densityOptions(preferences) {
  const density = activeDensity(preferences);
  return {
    density,
    densities: DENSITIES.map((entry) => ({ ...entry, active: entry.slug === density })),
  };
}

// Two lines at the panel's comfortable width. The stylesheet clamps to two
// lines as a backstop, but shortening here gives the behaviour a seam to test.
const MAX_TITLE_LENGTH = 120;

function displaySymbol(symbol) {
  return NAMES.get(symbol) ?? symbol.replace(/^\^/, "");
}

function formatSigned(value, formatter) {
  if (value > 0) return `+${formatter(value)}`;
  if (value < 0) return `-${formatter(Math.abs(value))}`;
  return formatter(0);
}

function clockLabel(isoString, now) {
  const when = new Date(isoString);
  if (Number.isNaN(when.getTime())) return "unknown time";

  const hh = String(when.getUTCHours()).padStart(2, "0");
  const mm = String(when.getUTCMinutes()).padStart(2, "0");
  const time = `${hh}:${mm} UTC`;

  // A fallback snapshot can be days old; a bare clock time would read as today's.
  const sameDay =
    when.getUTCFullYear() === now.getUTCFullYear() &&
    when.getUTCMonth() === now.getUTCMonth() &&
    when.getUTCDate() === now.getUTCDate();
  return sameDay ? time : `${when.getUTCDate()} ${MONTHS[when.getUTCMonth()]} ${time}`;
}

// A Snapshot older than its first hours reads as days; sub-minute times (and
// clock skew that puts a headline slightly in the future) read as now.
function relativeTimeLabel(isoString, now) {
  const when = new Date(isoString);
  if (Number.isNaN(when.getTime())) return "unknown time";

  const seconds = Math.floor((now.getTime() - when.getTime()) / 1000);
  if (seconds < 60) return "just now";

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;

  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

function truncateTitle(title) {
  return title.length <= MAX_TITLE_LENGTH ? title : `${title.slice(0, MAX_TITLE_LENGTH).trimEnd()}…`;
}

function freshness(fetchedAt, now) {
  return {
    fetchedAt,
    fetchedLabel: clockLabel(fetchedAt, now),
    stale: isStale(fetchedAt, now),
  };
}

function quoteDelta(quote) {
  // Round to cents: 7108.97 - 7046.57 is 62.400000000000546 in binary floats.
  const delta = Math.round((quote.price - quote.previousClose) * 100) / 100;
  const percent = quote.previousClose === 0 ? 0 : (delta / quote.previousClose) * 100;
  const direction = delta > 0 ? "up" : delta < 0 ? "down" : "flat";

  return {
    delta,
    deltaLabel: formatSigned(delta, money.format.bind(money)),
    deltaPercentLabel: `${formatSigned(percent, (v) => v.toFixed(2))}%`,
    direction,
  };
}

function headlineView(headline, now, density) {
  const imageUrl = typeof headline.imageUrl === "string" ? headline.imageUrl : "";

  return {
    title: truncateTitle(headline.title),
    fullTitle: headline.title,
    outlet: headline.outlet,
    link: headline.link,
    imageUrl,
    // Decided here, not in the renderer: no image means a placeholder row, and
    // Compact drops the media column outright rather than showing placeholders.
    hasImage: imageUrl !== "",
    showMedia: density !== "compact",
    publishedAt: headline.publishedAt,
    timeLabel: relativeTimeLabel(headline.publishedAt, now),
  };
}

// One row per watchlist entry. A symbol the snapshot has no Quote for still
// needs a row: the editor removes from the panel, and a filtered-out entry
// could never be removed. Every string the row shows is composed here, so the
// renderer has nothing to branch on.
function quoteView(symbol, quote) {
  const name = displaySymbol(symbol);

  if (!quote) {
    return {
      symbol,
      displaySymbol: name,
      hasQuote: false,
      priceLabel: "—",
      delta: null,
      deltaLabel: "",
      deltaPercentLabel: "",
      direction: "none",
      changeText: "not in this snapshot",
      rowLabel: `${name}, no quote in this snapshot`,
    };
  }

  const priceLabel = money.format(quote.price);
  const delta = quoteDelta(quote);

  return {
    symbol: quote.symbol,
    displaySymbol: name,
    hasQuote: true,
    priceLabel,
    ...delta,
    changeText: `${delta.deltaLabel} (${delta.deltaPercentLabel})`,
    rowLabel: `${name} ${priceLabel}, ${delta.direction} ${delta.deltaLabel}, ${delta.deltaPercentLabel}`,
  };
}

export function buildViewModel(snapshot, preferences, now = new Date()) {
  const bySymbol = new Map(snapshot.quotes.map((quote) => [quote.symbol, quote]));
  const watchlist = preferences.watchlist ?? [];

  // Entry order is display order, and a duplicate left in stored preferences
  // must not become two identical rows.
  const quotes = [...new Set(watchlist)].map((symbol) => quoteView(symbol, bySymbol.get(symbol)));

  const { topic, topics } = topicOptions(preferences);
  const { density, densities } = densityOptions(preferences);
  const headlines = (snapshot.headlines ?? [])
    .filter((headline) => headline.topic === topic)
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
    .map((headline) => headlineView(headline, now, density));

  return {
    meta: freshness(snapshot.fetchedAt, now),
    topic,
    topics,
    density,
    densities,
    quotes,
    headlines,
  };
}
