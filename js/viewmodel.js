// viewmodel.js — the single front-end seam: a snapshot plus preferences becomes
// everything the two panels render.
//
// WHO CALLS THIS: js/app.js (on start, and on every edit or timer tick) and the
// unit tests in tests/viewmodel.test.js.
//
// WHAT IT TALKS TO: nothing but its arguments. Pure — no DOM, no fetch. `now` is
// a parameter rather than a clock read, and although it defaults to `new Date()`
// so a caller can omit it, that default is the one impure line in the module:
// pass `now` in a test (and in the app, which does) or the output varies with
// wall-clock time. This is the one place the page's decisions are testable,
// because given the same snapshot and preferences it always returns the same
// object.
//
// BEGINNER NOTE — "view model": a plain object holding the text and flags the
// screen needs, already decided. The renderer's job is then only to put this
// object's strings into elements; it never asks "is this stale?" or "which pill
// is active?". Keeping every such question here is what makes the renderer
// boring and the tests possible.

import { isStale } from "./freshness.js";
import {
  DENSITIES,
  DEFAULT_DENSITY,
  DEFAULT_TOPIC,
  TOPICS,
  isKnownDensity,
  isKnownTopic,
} from "./vocab.js";

// Intl.NumberFormat is the platform's locale-aware number printer. Built once at
// module load because constructing it is the expensive part, and every row would
// otherwise rebuild it. Two decimal places so prices read like money, and
// grouped thousands so 23587.96 reads as 23,587.96.
const money = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// Symbols the dashboard shows by name rather than code. A Map is used for the
// same reason as the Sets in vocab.js: this is a lookup, not a list to walk.
const NAMES = new Map([
  ["^GSPC", "S&P 500"],
  ["^IXIC", "Nasdaq"],
  ["^DJI", "Dow"],
  ["BTC-USD", "Bitcoin"],
]);

// A month-name table because `toLocaleString` with a month name would pull in
// the whole locale database for four dates a day.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// The four Topics, in the order the selector shows them (GLOSSARY), and the
// render-time fallback for a stored value the vocabulary doesn't know. The
// preferences store heals on read (preferences.js); this guard keeps the
// selector safe for any caller that passes an unhealed object.
//
// Slugs are not just button labels: viewmodel.js filters headlines with
// `headline.topic === topic`, and the Refresh job writes that field from these
// same four strings (scripts/refresh.js FEEDS → scripts/parsers.js). Renaming a
// slug therefore empties its panel silently until the snapshot is regenerated,
// and adding one here does nothing until a Feed is configured for it.
function activeTopic(preferences) {
  return isKnownTopic(preferences.topic) ? preferences.topic : DEFAULT_TOPIC;
}

/**
 * The Topic selector's contents: the four pills and which one is pressed.
 *
 * @param {{topic?: unknown}} preferences - may be unhealed
 * @returns {{topic: string, topics: Array<{slug: string, label: string,
 *   active: boolean}>}} `topic` is the effective selection after fallback
 *
 * The selector's contents, whether or not a snapshot loaded: the control has no
 * data dependency, and the active flag stays a single decision either way. `{...
 * entry}` copies each vocabulary object so `active` can be added without
 * mutating the frozen list every render.
 */
export function topicOptions(preferences) {
  const topic = activeTopic(preferences);
  return {
    topic,
    topics: TOPICS.map((entry) => ({ ...entry, active: entry.slug === topic })),
  };
}

// Same fallback rule as Topic: the store heals on read, and this guard keeps
// the control renderable for an unhealed object.
function activeDensity(preferences) {
  return isKnownDensity(preferences.density) ? preferences.density : DEFAULT_DENSITY;
}

/**
 * The Density control's contents: the two buttons and which one is pressed.
 *
 * @param {{density?: unknown}} preferences - may be unhealed
 * @returns {{density: string, densities: Array<{slug: string, label: string,
 *   active: boolean}>}}
 *
 * Density has no data dependency either, so the control renders before a
 * snapshot arrives and keeps working when none does.
 */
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

// Known names win; anything else loses its caret prefix, because `^GSPC` is
// machine syntax and `GSPC` at least reads as a code a human typed.
function displaySymbol(symbol) {
  return NAMES.get(symbol) ?? symbol.replace(/^\^/, "");
}

// `formatter` is any function taking a number and returning a string, so the
// money formatter and a plain `toFixed` can share this one sign rule. The
// negative branch formats `Math.abs(value)` and prepends "-" so the sign is
// always the same glyph in the same position — "−0.31", never "0.31-" or "($0.31)".
function formatSigned(value, formatter) {
  if (value > 0) return `+${formatter(value)}`;
  if (value < 0) return `-${formatter(Math.abs(value))}`;
  return formatter(0);
}

// "10:14 UTC", or "11 Dec 10:14 UTC" when the moment was on an earlier day.
function clockLabel(isoString, now) {
  const when = new Date(isoString);
  // A bad date has no parts to print, and `getUTCHours()` on it would be NaN.
  if (Number.isNaN(when.getTime())) return "unknown time";

  // padStart is what turns 9 into "09": `String(9)` is length 1, so one "0" is
  // added in front. Everything below is UTC on purpose — the snapshot's
  // timestamp is UTC, and showing it in local time would invite the reader to
  // compare it against their own clock and get a wrong answer.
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

// "just now", "12 min ago", "3 hr ago", "2 days ago".
function relativeTimeLabel(isoString, now) {
  const when = new Date(isoString);
  if (Number.isNaN(when.getTime())) return "unknown time";

  // Math.floor, not Math.round: 119 seconds is "1 min ago", not "2 min ago" —
  // rounding up would claim more elapsed time than has actually passed.
  const seconds = Math.floor((now.getTime() - when.getTime()) / 1000);
  // A Snapshot older than its first hours reads as days; sub-minute times (and
  // clock skew that puts a headline slightly in the future) read as now.
  if (seconds < 60) return "just now";

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;

  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

// `slice` cuts at a character count and `trimEnd` removes a space the cut may
// have left dangling, so the ellipsis never sits after a gap.
function truncateTitle(title) {
  return title.length <= MAX_TITLE_LENGTH ? title : `${title.slice(0, MAX_TITLE_LENGTH).trimEnd()}…`;
}

// The status line's data: when the snapshot was fetched, how to print that, and
// whether it is past the Stale threshold.
function freshness(fetchedAt, now) {
  return {
    fetchedAt,
    fetchedLabel: clockLabel(fetchedAt, now),
    stale: isStale(fetchedAt, now),
  };
}

// The Delta (GLOSSARY) for one Quote: the difference from the previous close,
// its percentage, and which way it went.
function quoteDelta(quote) {
  // Round to cents: 7108.97 - 7046.57 is 62.400000000000546 in binary floats.
  // Floating-point subtraction is never exact in base 2, so multiplying by 100,
  // rounding to an integer and dividing back snaps the value to the cent the
  // reader expects.
  const delta = Math.round((quote.price - quote.previousClose) * 100) / 100;
  // Guard the division: a previous close of 0 would make the percentage
  // Infinity, and a provider that reports 0 is a bad quote rather than a real one.
  const percent = quote.previousClose === 0 ? 0 : (delta / quote.previousClose) * 100;
  // Direction is derived from the ROUNDED delta, not the raw numbers. A move of
  // +0.004 therefore reads "flat", because it rounds to 0.00 — deliberate: the
  // colour has to agree with the number printed beside it, and "up" next to
  // "+0.00" would look like a bug.
  const direction = delta > 0 ? "up" : delta < 0 ? "down" : "flat";

  return {
    delta,
    // `.bind(money)` is needed because `money.format` used as a bare function
    // would lose the object it belongs to.
    deltaLabel: formatSigned(delta, money.format.bind(money)),
    deltaPercentLabel: `${formatSigned(percent, (v) => v.toFixed(2))}%`,
    direction,
  };
}

// One Headline row, with every string already composed.
function headlineView(headline, now, density) {
  // A feed may omit the image, or supply `null`; both become the empty string so
  // there is one "no image" value to test below rather than several.
  const imageUrl = typeof headline.imageUrl === "string" ? headline.imageUrl : "";

  return {
    // `title` is the shortened text to print, `fullTitle` the original — the
    // row's tooltip and its screen-reader label both need the whole sentence.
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

  // The miss case produces the same shape as the hit case, with "—" where the
  // price would be. A row missing keys would make the renderer branch, which is
  // exactly what this module exists to prevent.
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
    // `quote.symbol`, not the watchlist entry: this is the canonical spelling the
    // provider answered with, and the remove button sends it straight back.
    symbol: quote.symbol,
    displaySymbol: name,
    hasQuote: true,
    priceLabel,
    // Spread the delta's fields into this row rather than nesting them: the
    // renderer reads `row.direction`, not `row.delta.direction`.
    ...delta,
    changeText: `${delta.deltaLabel} (${delta.deltaPercentLabel})`,
    // One plain sentence describing the whole row, for the screen reader. Paint
    // order is meaningless to a non-visual reader, so the row says itself.
    rowLabel: `${name} ${priceLabel}, ${delta.direction} ${delta.deltaLabel}, ${delta.deltaPercentLabel}`,
  };
}

/**
 * Build the whole page state: both panels' rows, the two controls, and the
 * status line's metadata.
 *
 * @param {{fetchedAt: string, quotes: object[], headlines: object[]}} snapshot -
 *   a validated snapshot from js/snapshot.js
 * @param {{watchlist?: string[], topic?: unknown, density?: unknown}} preferences
 * @param {Date} [now] - the clock every relative label is measured against
 * @returns {{
 *   meta: {fetchedAt: string, fetchedLabel: string, stale: boolean},
 *   topic: string,
 *   topics: object[],
 *   density: string,
 *   densities: object[],
 *   quotes: object[],
 *   headlines: object[]}}
 */
export function buildViewModel(snapshot, preferences, now = new Date()) {
  // Index the quotes by symbol once, so each watchlist row is a lookup instead
  // of a scan of the quote array — five rows over five quotes today, but the
  // shape stays correct if either list grows.
  const bySymbol = new Map(snapshot.quotes.map((quote) => [quote.symbol, quote]));
  // `?? []` covers a caller that passes preferences with no watchlist at all.
  const watchlist = preferences.watchlist ?? [];

  // Entry order is display order, and a duplicate left in stored preferences
  // must not become two identical rows. A Set keeps first-seen order and drops
  // repeats; spreading it back into an array restores the `.map` that follows.
  const quotes = [...new Set(watchlist)].map((symbol) => quoteView(symbol, bySymbol.get(symbol)));

  const { topic, topics } = topicOptions(preferences);
  const { density, densities } = densityOptions(preferences);
  const headlines = (snapshot.headlines ?? [])
    // The Topic filter is exact equality: a headline belongs to one Topic, and
    // the snapshot stores the slug, not the label.
    .filter((headline) => headline.topic === topic)
    // `.sort` mutates, but this array is the product of `.filter`, which already
    // returned a new one — so the snapshot passed in is never reordered.
    // Newest first means descending, hence b minus a. `Date.parse` turns the ISO
    // strings into comparable numbers.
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
