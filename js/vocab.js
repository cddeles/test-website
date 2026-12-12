// The one source for the known Topic and Density values (GLOSSARY).
//
// Both the preferences store and the view model import this module: the store
// must heal a stored value only if the selector can render it, so the two lists
// cannot fork. Pure data and predicates — no DOM, no storage, no clock.

// The four Topics, in the order the selector shows them. The labels live here
// rather than in the renderer so the renderer only prints strings.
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

export const DEFAULT_TOPIC = TOPICS[0].slug;
export const DEFAULT_DENSITY = DENSITIES[0].slug;

const TOPIC_SLUGS = new Set(TOPICS.map((topic) => topic.slug));
const DENSITY_SLUGS = new Set(DENSITIES.map((density) => density.slug));

export function isKnownTopic(value) {
  return TOPIC_SLUGS.has(value);
}

export function isKnownDensity(value) {
  return DENSITY_SLUGS.has(value);
}
