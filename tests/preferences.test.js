import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_PREFERENCES,
  STORAGE_KEY,
  loadPreferences,
  savePreferences,
} from "../js/preferences.js";

const PREFERENCES = {
  watchlist: ["^GSPC", "AAPL"],
  topic: "world",
  density: "compact",
};

// Stand-in for window.localStorage: the same three methods, in memory.
function fakeStorage(initial) {
  const data = new Map(initial ? [[STORAGE_KEY, initial]] : []);
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
  };
}

test("preferences saved under the shared key read back unchanged", () => {
  const storage = fakeStorage();

  assert.equal(savePreferences(PREFERENCES, storage), true);
  assert.deepEqual(loadPreferences(storage), PREFERENCES);
});

test("an absent key yields the defaults", () => {
  assert.deepEqual(loadPreferences(fakeStorage()), DEFAULT_PREFERENCES);
});

test("unparsable storage falls back to the defaults rather than throwing", () => {
  assert.deepEqual(loadPreferences(fakeStorage("{not json")), DEFAULT_PREFERENCES);
});

test("a stored watchlist that is not a list of strings falls back to the default watchlist", () => {
  // Per-field recovery: the corrupt field falls back, the readable ones stand.
  const storage = fakeStorage(JSON.stringify({ watchlist: "AAPL", topic: "world" }));
  const loaded = loadPreferences(storage);

  assert.deepEqual(loaded.watchlist, DEFAULT_PREFERENCES.watchlist);
  assert.equal(loaded.topic, "world");
});

test("a watched list round-trips in entry order", () => {
  const storage = fakeStorage();
  savePreferences({ ...PREFERENCES, watchlist: ["BTC-USD", "^DJI", "AAPL"] }, storage);

  assert.deepEqual(loadPreferences(storage).watchlist, ["BTC-USD", "^DJI", "AAPL"]);
});

test("storage that refuses reads and writes degrades to in-memory defaults", () => {
  const blocked = {
    getItem() {
      throw new Error("denied");
    },
    setItem() {
      throw new Error("denied");
    },
  };

  assert.deepEqual(loadPreferences(blocked), DEFAULT_PREFERENCES);
  assert.equal(savePreferences(PREFERENCES, blocked), false);
});

test("the store keeps one key, not one per preference", () => {
  const storage = fakeStorage();
  savePreferences(PREFERENCES, storage);

  assert.deepEqual([...storage.data.keys()], ["aggregator.preferences"]);
});
