// The preferences store: one localStorage key holding the watchlist, topic and
// density (spec #2), with an in-memory fallback so a blocked storage — private
// window, `file://`, a refusing quota — still lets the session work.
//
// This validates structure only. Which topics and densities are known, and how
// to heal a value written by an older version, belongs to the preference
// hardening ticket (#10); reading must not throw before then.

export const STORAGE_KEY = "aggregator.preferences";

export const DEFAULT_PREFERENCES = {
  watchlist: ["^GSPC", "^IXIC", "^DJI", "AAPL", "BTC-USD"],
  topic: "business",
  density: "comfortable",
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

function asPreferences(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};

  const watchlist =
    Array.isArray(source.watchlist) && source.watchlist.every((symbol) => typeof symbol === "string")
      ? [...source.watchlist]
      : [...DEFAULT_PREFERENCES.watchlist];

  const topic = typeof source.topic === "string" && source.topic ? source.topic : DEFAULT_PREFERENCES.topic;
  const density = typeof source.density === "string" && source.density ? source.density : DEFAULT_PREFERENCES.density;

  return { watchlist, topic, density };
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
