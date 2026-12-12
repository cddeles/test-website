// preferences.test.js — the tests for js/preferences.js, the storage layer.
//
// WHAT IT DEFENDS: "heal, never crash". Nearly every case here is a corrupted or
// hostile storage state — malformed JSON, a value of the wrong type, a storage
// that throws on access, a quota refusal on write — and the assertion is always
// that the page gets something renderable rather than an exception.
//
// A fake storage object (`{getItem, setItem, removeItem}`) stands in for
// localStorage, which is why these run in Node with no browser.

import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_PREFERENCES,
  STORAGE_KEY,
  loadPreferences,
  savePreferences,
} from "../js/preferences.js";
import { DENSITIES, TOPICS } from "../js/vocab.js";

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

function stored(value) {
  return fakeStorage(JSON.stringify(value));
}

// Round-trip, the baseline the healing cases are deviations from.
test("preferences saved under the shared key read back unchanged", () => {
  const storage = fakeStorage();

  assert.equal(savePreferences(PREFERENCES, storage), true);
  assert.deepEqual(loadPreferences(storage), PREFERENCES);
});

// First visit: no key at all is the common case, not an error.
test("an absent key yields the defaults", () => {
  assert.deepEqual(loadPreferences(fakeStorage()), DEFAULT_PREFERENCES);
});

// A corrupt value must not take the page down on load.
test("unparsable storage falls back to the defaults rather than throwing", () => {
  assert.deepEqual(loadPreferences(fakeStorage("{not json")), DEFAULT_PREFERENCES);
});

// Valid JSON of the wrong type — `[]`, `"x"`, `3` — is the same story.
test("JSON that is not an object falls back to the defaults", () => {
  // Arrays, strings and numbers are valid JSON but not a preferences document.
  for (const value of ["[]", '"world"', "42", "null"]) {
    assert.deepEqual(loadPreferences(fakeStorage(value)), DEFAULT_PREFERENCES);
  }
});

// A whole field of the wrong type is corruption, so the default replaces it.
test("a stored watchlist that is not a list of strings falls back to the default watchlist", () => {
  // Per-field recovery: the corrupt field falls back, the readable ones stand.
  const storage = fakeStorage(JSON.stringify({ watchlist: "AAPL", topic: "world" }));
  const loaded = loadPreferences(storage);

  assert.deepEqual(loaded.watchlist, DEFAULT_PREFERENCES.watchlist);
  assert.equal(loaded.topic, "world");
});

// Partial damage loses only the bad entries: the user's other symbols survive.
test("a partially valid watchlist keeps its readable entries and drops the rest", () => {
  const loaded = loadPreferences(stored({ watchlist: ["AAPL", 3, null, "^DJI"], topic: "world" }));

  assert.deepEqual(loaded.watchlist, ["AAPL", "^DJI"]);
  assert.equal(loaded.topic, "world");
  assert.equal(loaded.density, DEFAULT_PREFERENCES.density);
});

// All-junk is a corrupt field, not a decision, so it falls back whole.
test("a watchlist with no readable entries falls back to the default watchlist", () => {
  // An all-garbage list is a corrupt field, not the user emptying the list.
  const loaded = loadPreferences(stored({ watchlist: [3, null, {}] }));

  assert.deepEqual(loaded.watchlist, DEFAULT_PREFERENCES.watchlist);
});

// An empty list IS a decision, and healing must not undo it.
test("a stored empty watchlist stays empty", () => {
  // Removing every symbol is a deliberate choice; it must not resurrect defaults.
  assert.deepEqual(loadPreferences(stored({ watchlist: [] })).watchlist, []);
});

// Per-field recovery: one bad field must not discard the good ones.
test("an unknown stored topic heals to the default and keeps the other fields", () => {
  const loaded = loadPreferences(
    stored({ watchlist: ["AAPL"], topic: "sports", density: "compact" }),
  );

  assert.equal(loaded.topic, DEFAULT_PREFERENCES.topic);
  assert.equal(loaded.density, "compact");
  assert.deepEqual(loaded.watchlist, ["AAPL"]);
});

// Same rule for Density.
test("an unknown stored density heals to the default and keeps the other fields", () => {
  const loaded = loadPreferences(stored({ watchlist: ["AAPL"], topic: "world", density: "roomy" }));

  assert.equal(loaded.density, DEFAULT_PREFERENCES.density);
  assert.equal(loaded.topic, "world");
  assert.deepEqual(loaded.watchlist, ["AAPL"]);
});

// Guards the join between the vocabulary and the store: a value the selector
// can render must not be healed away.
test("every topic and density the selectors offer survives a round trip", () => {
  // The store and the selectors must share one vocabulary: the whole point of
  // healing is that a value the store accepts is a value the selector can show.
  for (const topic of TOPICS) {
    assert.equal(loadPreferences(stored({ watchlist: [], topic: topic.slug })).topic, topic.slug);
  }
  for (const density of DENSITIES) {
    const loaded = loadPreferences(stored({ watchlist: [], density: density.slug }));
    assert.equal(loaded.density, density.slug);
  }
});

// Healing on write is what stops a bad value surviving forever.
test("a save after a heal writes a clean document", () => {
  const storage = stored({ watchlist: ["AAPL", 3], topic: "sports", density: "roomy" });
  const healed = loadPreferences(storage);

  assert.equal(savePreferences(healed, storage), true);
  assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)), {
    watchlist: ["AAPL"],
    topic: "business",
    density: "comfortable",
  });
});

// Entry order is display order, so storage must not reorder it.
test("a watched list round-trips in entry order", () => {
  const storage = fakeStorage();
  savePreferences({ ...PREFERENCES, watchlist: ["BTC-USD", "^DJI", "AAPL"] }, storage);

  assert.deepEqual(loadPreferences(storage).watchlist, ["BTC-USD", "^DJI", "AAPL"]);
});

// Private mode / file:// / a full quota: the page still loads with defaults.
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

// The in-memory shim is not just a fallback for reading; edits still take
// effect for the session, which is the promise the README makes.
test("blocked browser storage still round-trips within the session", () => {
  // Private mode: touching window.localStorage throws, so the default storage
  // resolves to the module's memory store and the page keeps working.
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new Error("denied");
      },
    });

    assert.equal(savePreferences(PREFERENCES), true);
    assert.deepEqual(loadPreferences(), PREFERENCES);
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  }
});

// The awkward middle case, and the reason defaultStorage() probes a write
// rather than trusting a successful read.
test("storage that reads but refuses writes still round-trips in memory", () => {
  // The Safari private-mode shape: getItem answers, setItem raises a quota
  // error. The probe must reject it up front rather than strand every save.
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: () => null,
        setItem() {
          throw new Error("QuotaExceededError");
        },
        removeItem() {},
      },
    });

    const changed = { ...PREFERENCES, watchlist: ["^DJI"], topic: "technology", density: "compact" };
    assert.equal(savePreferences(changed), true);
    assert.deepEqual(loadPreferences(), changed);
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  }
});

// One key is what makes the three preferences save atomically.
test("the store keeps one key, not one per preference", () => {
  const storage = fakeStorage();
  savePreferences(PREFERENCES, storage);

  assert.deepEqual([...storage.data.keys()], ["aggregator.preferences"]);
});
