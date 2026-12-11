// The single front-end seam: a snapshot plus preferences becomes everything the
// two panels render. Pure — no DOM, no fetch, no clock reads beyond the `now` passed in.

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

function displaySymbol(symbol) {
  return NAMES.get(symbol) ?? symbol.replace(/^\^/, "");
}

function signed(value, formatter) {
  if (value > 0) return `+${formatter(value)}`;
  if (value < 0) return `-${formatter(Math.abs(value))}`;
  return formatter(0);
}

function toDelta(quote) {
  const delta = Math.round((quote.price - quote.previousClose) * 100) / 100;
  const percent = quote.previousClose === 0 ? 0 : (delta / quote.previousClose) * 100;
  const direction = delta > 0 ? "up" : delta < 0 ? "down" : "flat";

  return {
    delta,
    deltaLabel: signed(delta, money.format.bind(money)),
    deltaPercentLabel: `${signed(percent, (v) => v.toFixed(2))}%`,
    direction,
  };
}

export function buildViewModel(snapshot, preferences) {
  const bySymbol = new Map(snapshot.quotes.map((quote) => [quote.symbol, quote]));
  const watchlist = preferences.watchlist ?? [];

  const quotes = watchlist
    .map((symbol) => bySymbol.get(symbol))
    .filter(Boolean)
    .map((quote) => ({
      symbol: quote.symbol,
      displaySymbol: displaySymbol(quote.symbol),
      priceLabel: money.format(quote.price),
      ...toDelta(quote),
    }));

  return { quotes, headlines: [] };
}
