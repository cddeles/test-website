// The preferences store: one localStorage key holding the watchlist, topic and
// density (spec #2), with an in-memory fallback so a blocked storage — private
// window, `file://`, a refusing quota — still lets the session work.
//
// Reading heals: an unknown Topic or Density becomes the default, and a partly
// readable watchlist keeps the entries it can. The returned object is therefore
// always safe to render, and the next save writes a clean document. Which values
// are known comes from the one vocabulary the selectors also use (vocab.js).

import {
  DEFAULT_DENSITY,
  DEFAULT_TOPIC,
  isKnownDensity,
  isKnownTopic,
} from "./vocab.js";

export const STORAGE_KEY = "aggregator.preferences";

export const DEFAULT_PREFERENCES = {
  watchlist: ["^GSPC", "^IXIC", "^DJI", "AAPL", "BTC-USD"],
  topic: DEFAULT_TOPIC,
  density: DEFAULT_DENSITY,
};

const memoryStore = new Map();
const memoryStorage = {
  getItem: (key) => (memoryStore.has(key) ? memoryStore.get(key) : null),
  setItem: (key, value) => memoryStore.set(key, String(value)),
  removeItem: (key) => memoryStore.delete(key),
};

function defaultStorage() {
  try {
    const storage = globalThis.localStorage;
    // Reading the property itself can throw when storage is blocked, so touch
    // it here rather than at the first real call.
    storage?.getItem(STORAGE_KEY);
    return storage ?? memoryStorage;
  } catch {
    return memoryStorage;
  }
}

// A partly readable watchlist keeps its string entries. An explicitly emptied
// list stays empty — the user meant it — but a list whose entries are all junk
// is a corrupt field and falls back whole.
function asWatchlist(value) {
  if (!Array.isArray(value)) return [...DEFAULT_PREFERENCES.watchlist];

  const symbols = value.filter((symbol) => typeof symbol === "string");
  if (value.length > 0 && symbols.length === 0) return [...DEFAULT_PREFERENCES.watchlist];
  return symbols;
}

function asPreferences(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};

  // Per-field recovery: a bad watchlist does not discard a good topic.
  return {
    watchlist: asWatchlist(source.watchlist),
    topic: isKnownTopic(source.topic) ? source.topic : DEFAULT_TOPIC,
    density: isKnownDensity(source.density) ? source.density : DEFAULT_DENSITY,
  };
}

export function loadPreferences(storage = defaultStorage()) {
  let stored = null;
  try {
    stored = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
  } catch {
    stored = null;
  }
  return asPreferences(stored);
}

// Returns whether the write landed. A refused write costs persistence, not the
// working session, so callers use the boolean for a message rather than throwing.
export function savePreferences(preferences, storage = defaultStorage()) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(asPreferences(preferences)));
    return true;
  } catch {
    return false;
  }
}
