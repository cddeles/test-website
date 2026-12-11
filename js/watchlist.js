// Watchlist editing rules: what counts as a Symbol and how adding or removing
// one changes the ordered list. Pure — the DOM and localStorage live elsewhere.
//
// The pattern is the spec's: upper case, 1–12 characters from A-Z 0-9 . - ^ =
// which admits every Yahoo form in use (^GSPC, BTC-USD, BRK-B, 7203.T).
// Rejection is a message, never a silent drop.

export const MAX_SYMBOL_LENGTH = 12;
export const SYMBOL_RULE = `1–${MAX_SYMBOL_LENGTH} characters: A–Z, 0–9, . - ^ =`;

const SYMBOL_PATTERN = new RegExp(`^[A-Z0-9.^=-]{1,${MAX_SYMBOL_LENGTH}}$`);

// Echoing the rejected input verbatim would let a paste of a novel push the
// message off the panel.
const MAX_ECHO_LENGTH = 20;

export function normalizeSymbol(input) {
  return typeof input === "string" ? input.trim().toUpperCase() : "";
}

export function validateSymbol(input) {
  const symbol = normalizeSymbol(input);

  if (symbol === "") return { ok: false, symbol, message: "Enter a symbol." };

  if (!SYMBOL_PATTERN.test(symbol)) {
    const shown = symbol.length > MAX_ECHO_LENGTH ? `${symbol.slice(0, MAX_ECHO_LENGTH)}…` : symbol;
    return { ok: false, symbol, message: `“${shown}” isn't a valid symbol — use ${SYMBOL_RULE}.` };
  }

  return { ok: true, symbol };
}

// Appends to the end so the entry order stays the display order. The watchlist
// given is never mutated: the caller decides when to persist the new one.
export function addSymbol(watchlist, input) {
  const checked = validateSymbol(input);

  if (!checked.ok) {
    return { watchlist: [...watchlist], status: "invalid", symbol: checked.symbol, message: checked.message };
  }

  if (watchlist.includes(checked.symbol)) {
    return {
      watchlist: [...watchlist],
      status: "duplicate",
      symbol: checked.symbol,
      message: `${checked.symbol} is already in your watchlist.`,
    };
  }

  return {
    watchlist: [...watchlist, checked.symbol],
    status: "added",
    symbol: checked.symbol,
    message: `Added ${checked.symbol}.`,
  };
}

// Removing the entry is enough to make it re-addable: nothing else remembers it.
export function removeSymbol(watchlist, symbol) {
  return watchlist.filter((entry) => entry !== symbol);
}
