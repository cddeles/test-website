// watchlist.js — the Watchlist editing rules: what counts as a Symbol and how
// adding or removing one changes the ordered list.
//
// WHO CALLS THIS: js/app.js, from the "add symbol" form's submit handler and
// from the remove buttons in the quote panel.
//
// WHAT IT TALKS TO: nothing. Pure functions — the DOM and localStorage live
// elsewhere, so every rule here can be tested with plain strings and arrays.
//
// The pattern is the spec's: upper case, 1–12 characters from A-Z 0-9 . - ^ =
// which admits every Yahoo form in use — ^GSPC (index, caret), BTC-USD (crypto,
// whole-symbol dash), BRK-B (share class, dash), 7203.T (foreign listing, dot)
// and ES=F (futures, equals). Every one of those five characters earns its place
// in the class; deleting any of them rejects a real symbol.
// Rejection is a message, never a silent drop.

export const MAX_SYMBOL_LENGTH = 12;

// The same rule restated for humans. The error message reads this string, so the
// guidance and the pattern can never describe different rules.
export const SYMBOL_RULE = `1–${MAX_SYMBOL_LENGTH} characters: A–Z, 0–9, . - ^ =`;

// A RegExp built from a template string so MAX_SYMBOL_LENGTH is interpolated
// rather than typed twice.
//
// Reading the character class: `[A-Z0-9.^=-]` means one character from that set.
// The caret inside brackets is a literal caret (it only means "not" as the very
// first character), and the hyphen sits last so it is literal rather than a
// range. `{1,12}` repeats the class, and `^`/`$` anchor to the whole string, so
// "A B" fails instead of matching the "A".
const SYMBOL_PATTERN = new RegExp(`^[A-Z0-9.^=-]{1,${MAX_SYMBOL_LENGTH}}$`);

// Echoing the rejected input verbatim would let a paste of a novel push the
// message off the panel.
const MAX_ECHO_LENGTH = 20;

/**
 * Tidy raw input into the form the rest of the app compares against.
 *
 * @param {unknown} input - whatever was typed into the field; may not be a string
 * @returns {string} trimmed, upper-cased text, or "" for a non-string
 *
 * The `typeof` guard matters because this is called on user input: a number
 * would crash `trim()`. Returning "" instead means "empty", which
 * {@link validateSymbol} reports as its own, friendlier error.
 *
 * The `trim()` is also load-bearing for the pattern below: in a regex without
 * the `m` flag, `$` anchors at the end of the string *or just before a final
 * newline*, so "AAPL\n" would otherwise pass the test. Trimming here removes
 * that possibility, so do not drop it while refactoring.
 */
export function normalizeSymbol(input) {
  return typeof input === "string" ? input.trim().toUpperCase() : "";
}

/**
 * Check one piece of input and say, in words, whether it is a usable Symbol.
 *
 * @param {unknown} input - raw text from the form field
 * @returns {{ok: boolean, symbol: string, message?: string}} `ok: true` carries
 *   the normalised symbol; `ok: false` carries the message to show the user
 *
 * Note that the failure branch still returns `symbol` — the normalised text,
 * not the raw input. Callers use it to re-select the field, not to display it.
 */
export function validateSymbol(input) {
  const symbol = normalizeSymbol(input);

  if (symbol === "") return { ok: false, symbol, message: "Enter a symbol." };

  if (!SYMBOL_PATTERN.test(symbol)) {
    // `.test()` returns a boolean, so the pattern is used here as a predicate
    // rather than a tool for extracting anything.
    const shown = symbol.length > MAX_ECHO_LENGTH ? `${symbol.slice(0, MAX_ECHO_LENGTH)}…` : symbol;
    return { ok: false, symbol, message: `“${shown}” isn't a valid symbol — use ${SYMBOL_RULE}.` };
  }

  return { ok: true, symbol };
}

/**
 * Add a Symbol to the end of the Watchlist, or explain why not.
 *
 * @param {string[]} watchlist - the current ordered symbols; not mutated
 * @param {unknown} input - raw text from the form field
 * @returns {{watchlist: string[], status: "added"|"duplicate"|"invalid",
 *   symbol: string, message: string}} `status` is the machine-readable outcome
 *   and `message` the sentence to show; a duplicate is not an error.
 *
 * Appends to the end so the entry order stays the display order. The watchlist
 * given is never mutated: the caller decides when to persist the new one, and
 * `[...watchlist]` on every branch is what guarantees the two can never share
 * one array. That matters because the caller keeps the old list in state until
 * the save succeeds.
 */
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

/**
 * Remove every occurrence of a Symbol from the Watchlist.
 *
 * @param {string[]} watchlist - the current ordered symbols; not mutated
 * @param {string} symbol - the symbol to drop, exactly as stored
 * @returns {string[]} a new array without it; the input is untouched
 *
 * `filter` returns a new array, so this is pure by construction. Removing the
 * entry is enough to make it re-addable: nothing else remembers it.
 */
export function removeSymbol(watchlist, symbol) {
  return watchlist.filter((entry) => entry !== symbol);
}
