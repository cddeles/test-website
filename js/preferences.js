// preferences.js — the preferences store: one localStorage key holding the
// watchlist, topic and density (spec #2), with an in-memory fallback so a
// blocked storage — private window, `file://`, a refusing quota — still lets the
// session work.
//
// WHO CALLS THIS: js/app.js, on start (to read) and after every edit (to save).
//
// WHAT IT TALKS TO: `localStorage` (via a small shim), and js/vocab.js for the
// list of values that are known.
//
// BEGINNER NOTE — localStorage: a string-keyed store in the browser that
// survives reloads. Two things bite everyone:
//   1. It only stores strings, so the preferences object is JSON-encoded on the
//      way in and decoded on the way out.
//   2. It is not always available. It throws on access in some private modes and
//      on `file://` origins, and it can be full. Every access below is wrapped
//      in try/catch for that reason.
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

// One key for the whole document, not one per field: a single read and a single
// write mean the three preferences can never be half-saved.
export const STORAGE_KEY = "aggregator.preferences";

// What a first-time visitor sees: five symbols the dashboard knows by name, the
// first Topic, and the first Density.
export const DEFAULT_PREFERENCES = {
  watchlist: ["^GSPC", "^IXIC", "^DJI", "AAPL", "BTC-USD"],
  topic: DEFAULT_TOPIC,
  density: DEFAULT_DENSITY,
};

// The fallback store. It implements the same three methods as the browser's
// Storage API, so callers cannot tell the difference — that is the whole trick
// of a shim like this. A Map is used because it has the same get/set/delete
// shape and keeps insertion order.
const memoryStore = new Map();
const memoryStorage = {
  getItem: (key) => (memoryStore.has(key) ? memoryStore.get(key) : null),
  // String() mirrors the real API, which always hands back a string.
  setItem: (key, value) => memoryStore.set(key, String(value)),
  removeItem: (key) => memoryStore.delete(key),
};

/**
 * Pick the storage to use for this session: the browser's, if it actually works,
 * otherwise the in-memory shim.
 *
 * @returns {Storage|{getItem: Function, setItem: Function, removeItem: Function}}
 *
 * A browser storage can be unlocked enough to read and still refuse writes
 * (quota, some private modes), so probe the write before trusting it — reading
 * alone would pass on a storage that fails on the first save. Any refusal, even
 * the property read itself throwing, falls back to memory.
 *
 * This runs on every load/save rather than once at module load, which is why a
 * storage that starts working later is picked up without a reload.
 */
function defaultStorage() {
  try {
    const storage = globalThis.localStorage;
    // Touching `localStorage` at all can throw a SecurityError, hence the try.
    if (!storage) return memoryStorage;

    storage.getItem(STORAGE_KEY);
    const probe = `${STORAGE_KEY}.probe`;
    storage.setItem(probe, "1");
    storage.removeItem(probe);
    return storage;
  } catch {
    return memoryStorage;
  }
}

/**
 * Repair a stored watchlist into a list of strings.
 *
 * @param {unknown} value - whatever was stored, or undefined on a first visit
 * @returns {string[]} the surviving entries, in their original order
 *
 * What this does NOT do: validate the symbols. Entries are kept verbatim, so a
 * stored "aapl" (lower case) or "garbage" survives healing. That is deliberate —
 * the editor in js/watchlist.js is the only writer, and it validates before
 * writing. The consequence is visible rather than silent: buildViewModel finds
 * no Quote for an unknown symbol and renders the row as "not in this snapshot",
 * and savePreferences re-persists it, so a bad entry is permanent until the
 * user removes it.
 *
 * A partly readable watchlist keeps its string entries. An explicitly emptied
 * list stays empty — the user meant it — but a list whose entries are all junk
 * is a corrupt field and falls back whole.
 */
function healWatchlist(value) {
  // A fresh copy, so the default constant can never be mutated by a caller.
  const fallback = [...DEFAULT_PREFERENCES.watchlist];
  if (!Array.isArray(value)) return fallback;

  const symbols = value.filter((symbol) => typeof symbol === "string");
  // Two different kinds of emptiness: `[]` is a decision, `[null, 3]` is damage.
  if (value.length > 0 && symbols.length === 0) return fallback;
  return symbols;
}

/**
 * Repair a stored preferences document, field by field.
 *
 * @param {unknown} value - the parsed JSON, or anything at all if parsing failed
 * @returns {{watchlist: string[], topic: string, density: string}} always renderable
 *
 * The opening line normalises three failure shapes into one: not an object,
 * `null`, or an array all become `{}`, and then every field falls back on its
 * own. That is what makes an old document from an earlier version of the app
 * safe to read.
 */
function healPreferences(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};

  // Per-field recovery: a bad watchlist does not discard a good topic.
  return {
    watchlist: healWatchlist(source.watchlist),
    topic: isKnownTopic(source.topic) ? source.topic : DEFAULT_TOPIC,
    density: isKnownDensity(source.density) ? source.density : DEFAULT_DENSITY,
  };
}

/**
 * Read the stored preferences, healed.
 *
 * @param {Storage} [storage] - injectable; defaults to whichever storage this
 *   session can actually use
 * @returns {{watchlist: string[], topic: string, density: string}}
 *
 * `JSON.parse` throws on malformed text, so it is wrapped: a corrupt key is
 * treated as "nothing stored" and the defaults apply. `?? "null"` handles a key
 * that was never written, because `JSON.parse(null)` would produce null anyway
 * but `JSON.parse(undefined)` would throw — being explicit keeps the one
 * try/catch doing one job.
 */
export function loadPreferences(storage = defaultStorage()) {
  let stored = null;
  try {
    stored = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
  } catch {
    stored = null;
  }
  return healPreferences(stored);
}

/**
 * Write the preferences back, healed first.
 *
 * @param {{watchlist: string[], topic: string, density: string}} preferences
 * @param {Storage} [storage] - injectable for tests
 * @returns {boolean} whether the write landed
 *
 * Returns whether the write landed. A refused write costs persistence, not the
 * working session, so callers use the boolean for a message rather than
 * throwing. Healing on the way *out* as well as in is deliberate: it means a
 * bad value that reached memory by some other route never gets persisted.
 */
export function savePreferences(preferences, storage = defaultStorage()) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(healPreferences(preferences)));
    return true;
  } catch {
    // Full quota, or a storage that turned read-only mid-session.
    return false;
  }
}
