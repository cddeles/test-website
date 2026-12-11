import test from "node:test";
import assert from "node:assert/strict";

import { addSymbol, removeSymbol, validateSymbol } from "../js/watchlist.js";

// Every Yahoo form the spec names must pass, plus the 12-character boundary.
test("valid symbols are accepted, including index, crypto, class and exchange forms", () => {
  for (const symbol of ["^GSPC", "BTC-USD", "BRK-B", "7203.T", "AAPL", "^FTSE", "EURUSD=X", "A".repeat(12)]) {
    const result = validateSymbol(symbol);

    assert.equal(result.ok, true, `${symbol} should be valid`);
    assert.equal(result.symbol, symbol);
  }
});

test("input is trimmed and upper-cased before validation", () => {
  const result = validateSymbol("  brk-b ");

  assert.equal(result.ok, true);
  assert.equal(result.symbol, "BRK-B");
});

test("junk is rejected and the message names the rule instead of silently dropping", () => {
  const junk = ["", "   ", "AAPL!", "<script>", "TOO-LONG-SYMBOL", "a b", "AAPL;rm", "A".repeat(13)];

  for (const value of junk) {
    const result = validateSymbol(value);

    assert.equal(result.ok, false, `${JSON.stringify(value)} should be invalid`);
    assert.match(result.message, /symbol/i);
    assert.ok(result.message.length > 0);
  }
});

test("adding a symbol appends it, keeping entry order", () => {
  const result = addSymbol(["^GSPC", "AAPL"], "brk-b");

  assert.equal(result.status, "added");
  assert.equal(result.symbol, "BRK-B");
  assert.deepEqual(result.watchlist, ["^GSPC", "AAPL", "BRK-B"]);
});

test("adding a duplicate is a no-op that names the symbol", () => {
  const before = ["^GSPC", "AAPL"];
  const result = addSymbol(before, "^gspc");

  assert.equal(result.status, "duplicate");
  assert.deepEqual(result.watchlist, before);
  assert.match(result.message, /\^GSPC/);
});

test("an invalid symbol adds nothing", () => {
  const before = ["^GSPC"];
  const result = addSymbol(before, "AAPL!");

  assert.equal(result.status, "invalid");
  assert.deepEqual(result.watchlist, before);
});

test("adding never mutates the watchlist it was given", () => {
  const before = ["^GSPC"];
  addSymbol(before, "AAPL");
  addSymbol(before, "^GSPC");
  addSymbol(before, "!!!");

  assert.deepEqual(before, ["^GSPC"]);
});

test("removing drops only that row and keeps the rest in order", () => {
  assert.deepEqual(removeSymbol(["^GSPC", "AAPL", "BTC-USD"], "AAPL"), ["^GSPC", "BTC-USD"]);
});

test("a removed symbol can be added again", () => {
  const after = addSymbol(removeSymbol(["^GSPC", "AAPL"], "AAPL"), "aapl");

  assert.equal(after.status, "added");
  assert.deepEqual(after.watchlist, ["^GSPC", "AAPL"]);
});

test("removing a symbol that is not watched leaves the list unchanged", () => {
  assert.deepEqual(removeSymbol(["^GSPC"], "TSLA"), ["^GSPC"]);
});
