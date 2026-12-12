// app.js — the page's wiring, and the only file the browser loads directly.
//
// WHO CALLS THIS: index.html, via `<script type="module" src="js/app.js">`.
//
// WHAT IT TALKS TO: every other module in js/. It loads a snapshot and the
// stored preferences, builds the view model, renders it, and lets the watchlist
// editor and the two controls change preferences and re-render only the panel
// they own.
//
// BEGINNER NOTE — how this file starts: a `type="module"` script is deferred, so
// the whole document exists by the time it runs, and imports are resolved before
// any of this code executes. That is why the `document.querySelector` calls
// below sit at the top level: they run once, in order, after the DOM is ready.
// There is no `window.onload` wrapper and no framework to boot.

import { loadPreferences, savePreferences } from "./preferences.js";
import { loadSnapshot } from "./snapshot.js";
import { addSymbol, removeSymbol } from "./watchlist.js";
import { buildViewModel, densityOptions, topicOptions } from "./viewmodel.js";
import {
  renderDensities,
  renderDensityMode,
  renderNews,
  renderNewsTimes,
  renderQuotes,
  renderStatus,
  renderTopics,
} from "./render.js";

// Printed in the status line. `source` comes from the loader; a value with no
// entry here would print "undefined", so the two are kept in step by hand.
const SOURCE_LABELS = { remote: "live snapshot", local: "offline copy" };

// A tab can outlive the 45-minute mark, so Stale and the relative headline
// times are re-derived every minute instead of being frozen at load.
// (60 * 1000 is milliseconds in a minute.)
const STALE_CHECK_MS = 60 * 1000;

// The elements this file drives, looked up once. `#` means "id" — ids are unique
// in a document, which is what makes one lookup per element enough; the render
// functions are handed these nodes rather than searching for them again.
//
// These nine ids are a contract with index.html: every one must exist there with
// the same spelling. `querySelector` returns null for a missing id and the first
// render throws, at module evaluation — before any listener is attached — so the
// whole page comes up blank with a TypeError in the console. If a rename in
// index.html breaks the page, check this block first.
const quotesList = document.querySelector("#quotes");
const quotesEmpty = document.querySelector("#quotes-empty");
const newsList = document.querySelector("#news");
const newsEmpty = document.querySelector("#news-empty");
const topicChooser = document.querySelector("#topic-chooser");
const densityChooser = document.querySelector("#density-chooser");
const status = document.querySelector("#status");
const watchlistForm = document.querySelector("#watchlist-form");
const symbolInput = document.querySelector("#symbol-input");
const watchlistFeedback = document.querySelector("#watchlist-feedback");

// Module-level state: everything the handlers below read and replace. Four
// variables, one purpose each — preferences (what the user chose), snapshot (the
// data), source (where it came from), viewModel (the last thing rendered).
//
// Preferences are read once and then replaced, never mutated in place, so a
// render always sees one consistent watchlist. `let` rather than `const` because
// the whole object is swapped on every edit.
let preferences = loadPreferences();
let snapshot = null;
let source = "none";
let viewModel = null;

// The density control has no data dependency, so it paints before the snapshot
// resolves; body carries the mode so the stylesheet can scope its rules to it.
// This runs at import time, which is why the panel appears styled even while
// the network request below is still in flight.
const initialDensity = densityOptions(preferences);
renderDensityMode(initialDensity.density);
renderDensities(initialDensity.densities, densityChooser);

// The empty-state paragraphs are hidden by default and only shown with a
// sentence, so "no rows" always explains itself.
function showEmpty(element, message) {
  element.textContent = message;
  element.hidden = false;
}

// `dataset.state` becomes the attribute `data-state`, which the stylesheet uses
// to colour an error message differently from an informational one.
function showFeedback(message, state) {
  watchlistFeedback.textContent = message;
  watchlistFeedback.dataset.state = state;
}

// A refused write costs persistence, not the session: the change stands and the
// message says it will not survive a reload. Returning "" keeps the call sites
// free of conditionals.
function saveNote(persisted) {
  return persisted ? "" : " (not saved — this session only)";
}

// Rebuild the view model and redraw the quote panel. Returns the new view model
// so callers can read the row they just added without rebuilding it twice.
function renderQuotesPanel(now = new Date()) {
  viewModel = buildViewModel(snapshot, preferences, now);
  renderQuotes(viewModel.quotes, quotesList);

  if (viewModel.quotes.length === 0) {
    showEmpty(quotesEmpty, "Your watchlist is empty — add a symbol above.");
  } else {
    quotesEmpty.hidden = true;
  }

  return viewModel;
}

// Stale comes from the view model, which was built with this same `now`, so the
// loader and the panel cannot end up using two different clocks.
function renderStatusLine() {
  const { fetchedLabel, stale } = viewModel.meta;
  const label =
    `Snapshot fetched ${fetchedLabel} (${SOURCE_LABELS[source]})` + (stale ? " · Stale" : "");
  renderStatus(status, label, { stale });
}

// One path for every watchlist edit: persist, redraw, and say what happened. The
// feedback text is built after the redraw so it can read the new panel — the add
// handler uses that to notice when a newly added symbol has no quote yet.
//
// `describeFeedback` is a callback rather than a string because the sentence
// depends on the state after saving: a function lets the caller decide late.
function applyWatchlist(watchlist, describeFeedback) {
  // A new object, not `preferences.watchlist = watchlist`: state is replaced so
  // nothing else holding the old preferences sees a value change under it.
  preferences = { ...preferences, watchlist };
  const persisted = savePreferences(preferences);
  // With no snapshot there are no rows to draw; the list is still saved.
  if (snapshot) renderQuotesPanel();

  const { message, state } = describeFeedback();
  // Focus returns to the symbol field on EVERY edit, not just removals. That is
  // what makes removing a row keyboard-safe: the clicked remove button is
  // destroyed by the redraw, and focus would otherwise fall back to the document
  // body — a classic way to strand a keyboard-only user. On an add the field is
  // already focused, so the call is a no-op there.
  symbolInput.focus();
  showFeedback(`${message}${saveNote(persisted)}`, state);
}

// The news half of the panel: pills plus list. Both the first paint and a topic
// change draw it, so the empty-state rule lives in one place.
function renderNewsPanel() {
  renderTopics(viewModel.topics, topicChooser);
  renderNews(viewModel.headlines, newsList);
  newsEmpty.textContent = "No headlines for this topic.";
  // `hidden` as a boolean, not the string "false": the property is typed, the
  // attribute is not, and "false" as an attribute still hides the element.
  newsEmpty.hidden = viewModel.headlines.length > 0;
}

// A topic change redraws the news panel only: the quote panel keeps its DOM (and
// any in-flight images), so nothing there is rebuilt or refocused.
//
// The first line is a no-op guard: clicking the pill that is already active must
// not rebuild the panel, because rebuilding would reload every image. The `??`
// covers the window before a snapshot has arrived, when there is no view model
// to ask.
function applyTopic(topic) {
  if (topic === (viewModel?.topic ?? topicOptions(preferences).topic)) return;

  preferences = { ...preferences, topic };
  savePreferences(preferences);

  if (snapshot) {
    // A fresh `now` so the rebuilt rows' relative times are current.
    viewModel = buildViewModel(snapshot, preferences, new Date());
    renderNewsPanel();
  } else {
    // No snapshot means no list to redraw, but the control still works.
    renderTopics(topicOptions(preferences).topics, topicChooser);
  }

  // The click destroyed the pill it landed on, so focus moves to the fresh one.
  // `?.` (optional chaining) tolerates the lookup finding nothing, which it
  // would if `topic` somehow were not one of the rendered slugs.
  topicChooser.querySelector(`[data-topic="${topic}"]`)?.focus();
}

// Density changes both panels (Compact tightens quote rows too), so unlike a
// topic change this redraws everything. The view model decides which rows keep
// their media; the body attribute scopes the spacing rules in the stylesheet.
function applyDensity(density) {
  if (density === (viewModel?.density ?? densityOptions(preferences).density)) return;

  preferences = { ...preferences, density };
  // No feedback line for Density, so a refused write costs persistence only:
  // the mode still switches for this session.
  savePreferences(preferences);

  if (snapshot) {
    renderQuotesPanel();
    renderNewsPanel();
  }

  // One paint either way: the fresh view model when a snapshot exists, the
  // preferences-only options when it does not.
  const options = viewModel ?? densityOptions(preferences);
  renderDensityMode(options.density);
  renderDensities(options.densities, densityChooser);

  // Re-rendering replaced the button that was clicked; focus follows the mode.
  densityChooser.querySelector(`[data-density="${density}"]`)?.focus();
}

// The one asynchronous entry point. `async` makes `await` available; the promise
// it returns is discarded at the bottom of the file, which is fine because
// nothing outside needs to know when loading finished.
async function start() {
  // A loading state first, so a slow network never looks like a blank page.
  renderStatus(status, "Loading snapshot…");
  // Hidden until we know which message to show: an empty-state sentence during
  // loading would be a lie.
  quotesEmpty.hidden = true;
  newsEmpty.hidden = true;

  // One clock for the loader and the view model, so their freshness cannot disagree.
  const now = new Date();
  // `await` suspends this function until the promise settles. `loadSnapshot`
  // never rejects (a failure is a fallback and then a null snapshot), so no
  // try/catch is needed here.
  const loaded = await loadSnapshot({ now });
  snapshot = loaded.snapshot;
  source = loaded.source;

  // The empty state: both panels say they have nothing, and no timer is started
  // because there is nothing to keep fresh.
  if (!snapshot) {
    quotesList.replaceChildren();
    showEmpty(quotesEmpty, "No quotes yet — no snapshot could be loaded.");
    newsList.replaceChildren();
    showEmpty(newsEmpty, "No headlines yet — no snapshot could be loaded.");
    // The selector has no data dependency, so it still renders and still stores
    // a choice even when neither panel has anything to show.
    renderTopics(topicOptions(preferences).topics, topicChooser);
    renderStatus(status, "No data yet — no snapshot could be loaded.", { error: true });
    return;
  }

  // First paint: quotes, news, then the status line that describes them.
  viewModel = renderQuotesPanel(now);
  renderNewsPanel();

  renderStatusLine();

  // Re-derive the clock-dependent labels once a minute. `setInterval` returns a
  // handle that is deliberately dropped: this timer is meant to outlive the
  // page's startup, and nothing ever clears it.
  setInterval(() => {
    viewModel = buildViewModel(snapshot, preferences, new Date());
    renderStatusLine();
    renderNewsTimes(viewModel.headlines, newsList);
  }, STALE_CHECK_MS);
}

// ---- Event handlers -------------------------------------------------------
//
// Everything below is attached once, at import time, and never re-attached. That
// works because of *event delegation*: the listener sits on a parent that
// outlives the re-render (the form, or a list), and climbs from whatever was
// actually clicked to the element that matters. A listener on each row would be
// destroyed every time the list redrew.

watchlistForm.addEventListener("submit", (event) => {
  // `preventDefault` stops the browser's own submit, which would navigate and
  // throw away the page state. Without it the URL would gain a `?symbol=…`.
  event.preventDefault();

  const result = addSymbol(preferences.watchlist, symbolInput.value);
  if (result.status !== "added") {
    // A duplicate is feedback, not a failure; junk is the error.
    showFeedback(result.message, result.status === "invalid" ? "error" : "info");
    // `select` highlights the text so the next keystroke replaces it, which is
    // friendlier than making the user clear the field first.
    symbolInput.select();
    return;
  }

  // Cleared before the panel redraws, so the field is ready for the next symbol
  // even if the redraw is slow.
  symbolInput.value = "";
  applyWatchlist(result.watchlist, () => {
    if (!snapshot) return { message: result.message, state: "info" };

    // The snapshot may not carry a quote for a just-added symbol; saying so
    // prevents the row's "—" from looking like a bug.
    const row = viewModel.quotes.find((quote) => quote.symbol === result.symbol);
    return {
      message: row?.hasQuote
        ? result.message
        : `${result.symbol} was added, but this snapshot has no quote for it yet.`,
      state: "info",
    };
  });
});

// Delegated so the listener outlives every re-render of the list.
// `closest` walks up from the clicked node to the nearest matching ancestor:
// the click may land on the "×" glyph inside the button.
quotesList.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-symbol]");
  if (!button) return;

  const { symbol } = button.dataset;
  applyWatchlist(removeSymbol(preferences.watchlist, symbol), () => ({
    message: `Removed ${symbol}.`,
    state: "info",
  }));
});

// Delegated so the listener outlives every re-render of the pills.
topicChooser.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-topic]");
  if (!button) return;
  applyTopic(button.dataset.topic);
});

// Same delegation for Density, which re-renders its own buttons on every change.
densityChooser.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-density]");
  if (!button) return;
  applyDensity(button.dataset.density);
});

// Kick everything off. The promise is not awaited: the handlers above are
// already live, and `start` owns its own error-free path.
start();
