// Wiring only: load a snapshot and the stored preferences, build the view
// model, render it, and let the watchlist editor and the Topic selector change
// preferences and re-render only the panel they own.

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

const SOURCE_LABELS = { remote: "live snapshot", local: "offline copy" };

// A tab can outlive the 45-minute mark, so Stale and the relative headline
// times are re-derived every minute instead of being frozen at load.
const STALE_CHECK_MS = 60 * 1000;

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

// Preferences are read once and then replaced, never mutated in place, so a
// render always sees one consistent watchlist.
let preferences = loadPreferences();
let snapshot = null;
let source = "none";
let viewModel = null;

// The density control has no data dependency, so it paints before the snapshot
// resolves; body carries the mode so the stylesheet can scope its rules to it.
const initialDensity = densityOptions(preferences);
renderDensityMode(initialDensity.density);
renderDensities(initialDensity.densities, densityChooser);

function showEmpty(element, message) {
  element.textContent = message;
  element.hidden = false;
}

function showFeedback(message, state) {
  watchlistFeedback.textContent = message;
  watchlistFeedback.dataset.state = state;
}

// A refused write costs persistence, not the session: the change stands and the
// message says it will not survive a reload.
function saveNote(persisted) {
  return persisted ? "" : " (not saved — this session only)";
}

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
// feedback text is built after the redraw so it can read the new panel.
function applyWatchlist(watchlist, describeFeedback) {
  preferences = { ...preferences, watchlist };
  const persisted = savePreferences(preferences);
  if (snapshot) renderQuotesPanel();

  const { message, state } = describeFeedback();
  // A clicked remove button leaves with its row; focus goes somewhere sensible.
  symbolInput.focus();
  showFeedback(`${message}${saveNote(persisted)}`, state);
}

// The news half of the panel: pills plus list. Both the first paint and a topic
// change draw it, so the empty-state rule lives in one place.
function renderNewsPanel() {
  renderTopics(viewModel.topics, topicChooser);
  renderNews(viewModel.headlines, newsList);
  newsEmpty.textContent = "No headlines for this topic.";
  newsEmpty.hidden = viewModel.headlines.length > 0;
}

// A topic change redraws the news panel only: the quote panel keeps its DOM (and
// any in-flight images), so nothing there is rebuilt or refocused.
function applyTopic(topic) {
  if (topic === (viewModel?.topic ?? topicOptions(preferences).topic)) return;

  preferences = { ...preferences, topic };
  savePreferences(preferences);

  if (snapshot) {
    viewModel = buildViewModel(snapshot, preferences, new Date());
    renderNewsPanel();
  } else {
    // No snapshot means no list to redraw, but the control still works.
    renderTopics(topicOptions(preferences).topics, topicChooser);
  }

  // The click destroyed the pill it landed on, so focus moves to the fresh one.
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

async function start() {
  renderStatus(status, "Loading snapshot…");
  quotesEmpty.hidden = true;
  newsEmpty.hidden = true;

  // One clock for the loader and the view model, so their freshness cannot disagree.
  const now = new Date();
  const loaded = await loadSnapshot({ now });
  snapshot = loaded.snapshot;
  source = loaded.source;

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

  viewModel = renderQuotesPanel(now);
  renderNewsPanel();

  renderStatusLine();

  setInterval(() => {
    viewModel = buildViewModel(snapshot, preferences, new Date());
    renderStatusLine();
    renderNewsTimes(viewModel.headlines, newsList);
  }, STALE_CHECK_MS);
}

watchlistForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const result = addSymbol(preferences.watchlist, symbolInput.value);
  if (result.status !== "added") {
    // A duplicate is feedback, not a failure; junk is the error.
    showFeedback(result.message, result.status === "invalid" ? "error" : "info");
    symbolInput.select();
    return;
  }

  symbolInput.value = "";
  applyWatchlist(result.watchlist, () => {
    if (!snapshot) return { message: result.message, state: "info" };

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

start();
