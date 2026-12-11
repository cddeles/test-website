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

export function buildViewModel(snapshot, preferences, now = new Date()) {
  const bySymbol = new Map(snapshot.quotes.map((quote) => [quote.symbol, quote]));
  const watchlist = preferences.watchlist ?? [];

  const quotes = watchlist
    .map((symbol) => bySymbol.get(symbol))
    .filter(Boolean)
    .map((quote) => ({
      symbol: quote.symbol,
      displaySymbol: displaySymbol(quote.symbol),
      priceLabel: money.format(quote.price),
      ...quoteDelta(quote),
    }));

  return {
    meta: freshness(snapshot.fetchedAt, now),
    quotes,
    headlines: [],
  };
}
