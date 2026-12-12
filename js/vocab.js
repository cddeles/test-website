// vocab.js — the one source for the known Topic and Density values (GLOSSARY).
//
// WHO CALLS THIS: js/preferences.js (to heal a stored value) and
// js/viewmodel.js (to build the pills and the active flag). The store must heal
// a stored value only if the selector can render it, so the two lists cannot
// fork.
//
// WHAT IT TALKS TO: nothing. Pure data and predicates — no DOM, no storage, no
// clock. That is why it can be imported by a test without a browser.
//
// BEGINNER NOTE — ES modules: `export` below makes a value importable by
// another file via `import { TOPICS } from "./vocab.js"`. The browser resolves
// that path relative to this file, which is why the extension is written out.
// There is no bundler here (ADR-0001), so every import is a real network
// request the first time the page loads.

// The four Topics, in the order the selector shows them. The labels live here
// rather than in the renderer so the renderer only prints strings.
//
// `Object.freeze` stops any module from pushing a fifth Topic onto this array
// at runtime: the list is a fact, not a mutable registry. (It is shallow — the
// objects inside are still writable — which is fine, nothing writes them.)
export const TOPICS = Object.freeze([
  { slug: "business", label: "Business" },
  { slug: "world", label: "World" },
  { slug: "technology", label: "Technology" },
  { slug: "politics", label: "Politics" },
]);

// The two Density modes, comfortable first so the default leads.
export const DENSITIES = Object.freeze([
  { slug: "comfortable", label: "Comfortable" },
  { slug: "compact", label: "Compact" },
]);

// The defaults are "whatever is first in the list" rather than a second literal,
// so reordering TOPICS moves the default with it instead of silently forking.
export const DEFAULT_TOPIC = TOPICS[0].slug;
export const DEFAULT_DENSITY = DENSITIES[0].slug;

// A Set exists for one reason: `set.has(x)` is a direct lookup where
// `array.includes(x)` walks the list. The arrays above keep their order for the
// UI; these keep the membership tests cheap. They are module-private because
// nothing outside needs to enumerate them.
const TOPIC_SLUGS = new Set(TOPICS.map((topic) => topic.slug));
const DENSITY_SLUGS = new Set(DENSITIES.map((density) => density.slug));

/**
 * Is this a Topic slug the app knows how to render?
 *
 * The argument is often whatever was in localStorage, which may be a string
 * from an older version of the app — or numbers, `null`, or an object, since
 * JSON can hold anything. A Set never throws on a lookup, so no type check is
 * needed first.
 *
 * @param {unknown} value - candidate slug, usually from stored preferences
 * @returns {boolean} true only for one of the four known Topic slugs
 */
export function isKnownTopic(value) {
  return TOPIC_SLUGS.has(value);
}

/**
 * Is this a Density mode the app knows how to render? Same contract as
 * {@link isKnownTopic}.
 *
 * @param {unknown} value - candidate slug, usually from stored preferences
 * @returns {boolean} true only for "comfortable" or "compact"
 */
export function isKnownDensity(value) {
  return DENSITY_SLUGS.has(value);
}
