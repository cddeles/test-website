// watchlist.test.js — the tests for js/watchlist.js, the editing rules.
//
// WHAT IT DEFENDS: the two promises the editor makes — a rejected symbol says
// why, and a duplicate says so instead of silently adding a second row. Several
// tests also assert the input array was not mutated, which is what lets js/app.js
// keep the old list until the save has succeeded.
//
// HOW TO READ ONE: the test name is the rule; the body calls one function with a
// literal input and asserts on the plain object that comes back. Nothing here
// touches the DOM or localStorage, which is why the module can be read on its own.

import test from "node:test";
import assert from "node:assert/strict";

import { addSymbol, removeSymbol, validateSymbol } from "../js/watchlist.js";

// Every Yahoo form the spec names must pass, plus the 12-character boundary.
// Between them these symbols exercise every element of the character class
// (A-Z, 0-9, dot, dash, caret, equals), including futures (`ES=F`) and FX.
test("valid symbols are accepted, including index, crypto, class, futures and exchange forms", () => {
  for (const symbol of ["^GSPC", "BTC-USD", "BRK-B", "7203.T", "AAPL", "^FTSE", "EURUSD=X", "ES=F", "A".repeat(12)]) {
    const result = validateSymbol(symbol);

    assert.equal(result.ok, true, `${symbol} should be valid`);
    assert.equal(result.symbol, symbol);
  }
});

// People type " aapl " or paste with a trailing newline; trimming removes both
// spaces and newlines before `$` anchor validation.
test("input is trimmed and upper-cased before validation", () => {
  const result = validateSymbol("  brk-b ");
  assert.equal(result.ok, true);
  assert.equal(result.symbol, "BRK-B");

  const withNewline = validateSymbol("aapl\n");
  assert.equal(withNewline.ok, true);
  assert.equal(withNewline.symbol, "AAPL");
});

// Rejection is a message, never a silent drop — a typo that vanished would be
// indistinguishable from a bug.
test("junk is rejected and the message names the rule instead of silently dropping", () => {
  const junk = ["", "   ", "AAPL!", "<script>", "TOO-LONG-SYMBOL", "a b", "AAPL;rm", "A".repeat(13)];

  for (const value of junk) {
    const result = validateSymbol(value);

    assert.equal(result.ok, false, `${JSON.stringify(value)} should be invalid`);
    assert.match(result.message, /symbol/i);
    assert.ok(result.message.length > 0);
  }
});

// New symbols go to the end, because entry order is display order.
test("adding a symbol appends it, keeping entry order", () => {
  const result = addSymbol(["^GSPC", "AAPL"], "brk-b");

  assert.equal(result.status, "added");
  assert.equal(result.symbol, "BRK-B");
  assert.deepEqual(result.watchlist, ["^GSPC", "AAPL", "BRK-B"]);
});

// Duplicates are feedback, not failures: the list is unchanged and the message
// says why.
test("adding a duplicate is a no-op that names the symbol", () => {
  const before = ["^GSPC", "AAPL"];
  const result = addSymbol(before, "^gspc");

  assert.equal(result.status, "duplicate");
  assert.deepEqual(result.watchlist, before);
  assert.match(result.message, /\^GSPC/);
});

// The list is unchanged on every rejection path.
test("an invalid symbol adds nothing", () => {
  const before = ["^GSPC"];
  const result = addSymbol(before, "AAPL!");

  assert.equal(result.status, "invalid");
  assert.deepEqual(result.watchlist, before);
});

// Purity is load-bearing: app.js keeps the old list in state until the save
// succeeds, so a shared array would corrupt that.
test("adding never mutates the watchlist it was given", () => {
  const before = ["^GSPC"];
  addSymbol(before, "AAPL");
  addSymbol(before, "^GSPC");
  addSymbol(before, "!!!");

  assert.deepEqual(before, ["^GSPC"]);
});

// Removal is narrow: neighbours keep their place.
test("removing drops only that row and keeps the rest in order", () => {
  assert.deepEqual(removeSymbol(["^GSPC", "AAPL", "BTC-USD"], "AAPL"), ["^GSPC", "BTC-USD"]);
});

// Nothing remembers a removal, so the re-add must not be treated as a
// duplicate from a stale copy.
test("a removed symbol can be added again", () => {
  const after = addSymbol(removeSymbol(["^GSPC", "AAPL"], "AAPL"), "aapl");

  assert.equal(after.status, "added");
  assert.deepEqual(after.watchlist, ["^GSPC", "AAPL"]);
});

// Removal is idempotent, so a double click cannot delete a second row.
test("removing a symbol that is not watched leaves the list unchanged", () => {
  assert.deepEqual(removeSymbol(["^GSPC"], "TSLA"), ["^GSPC"]);
});
