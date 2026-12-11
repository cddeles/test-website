// Wiring only: load a snapshot and the stored preferences, build the view
// model, render it, and let the watchlist editor change preferences and
// re-render the quotes panel.

import { isStale } from "./freshness.js";
import { loadPreferences, savePreferences } from "./preferences.js";
import { loadSnapshot } from "./snapshot.js";
import { addSymbol, removeSymbol } from "./watchlist.js";
import { buildViewModel } from "./viewmodel.js";
import { renderNews, renderNewsTimes, renderQuotes, renderStatus } from "./render.js";

const SOURCE_LABELS = { remote: "live snapshot", local: "offline copy" };

// A tab can outlive the 45-minute mark, so Stale and the relative headline
// times are re-derived every minute instead of being frozen at load.
const STALE_CHECK_MS = 60 * 1000;

const quotesList = document.querySelector("#quotes");
const quotesEmpty = document.querySelector("#quotes-empty");
const newsList = document.querySelector("#news");
const newsEmpty = document.querySelector("#news-empty");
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
}

function renderStatusLine(now) {
  const staleNow = isStale(snapshot.fetchedAt, now);
  const label =
    `Snapshot fetched ${viewModel.meta.fetchedLabel} (${SOURCE_LABELS[source]})` +
    (staleNow ? " · Stale" : "");
  renderStatus(status, label, { stale: staleNow });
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
    renderStatus(status, "No data yet — no snapshot could be loaded.", { error: true });
    return;
  }

  renderQuotesPanel(now);
  renderNews(viewModel.headlines, newsList);
  newsEmpty.textContent = "No headlines for this topic.";
  newsEmpty.hidden = viewModel.headlines.length > 0;

  renderStatusLine(now);

  setInterval(() => {
    const tickNow = new Date();
    viewModel = buildViewModel(snapshot, preferences, tickNow);
    renderStatusLine(tickNow);
    renderNewsTimes(viewModel.headlines, newsList);
  }, STALE_CHECK_MS);
}

watchlistForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const result = addSymbol(preferences.watchlist, symbolInput.value);
  if (result.status !== "added") {
    showFeedback(result.message, "error");
    symbolInput.select();
    return;
  }

  preferences = { ...preferences, watchlist: result.watchlist };
  const persisted = savePreferences(preferences);
  symbolInput.value = "";
  symbolInput.focus();

  if (!snapshot) {
    showFeedback(`${result.message}${saveNote(persisted)}`, "info");
    return;
  }

  renderQuotesPanel();
  const row = viewModel.quotes.find((quote) => quote.symbol === result.symbol);
  const message = row?.hasQuote
    ? result.message
    : `${result.symbol} was added, but this snapshot has no quote for it yet.`;
  showFeedback(`${message}${saveNote(persisted)}`, "info");
});

// Delegated so the listener outlives every re-render of the list.
quotesList.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-symbol]");
  if (!button) return;

  const { symbol } = button.dataset;
  preferences = { ...preferences, watchlist: removeSymbol(preferences.watchlist, symbol) };
  const persisted = savePreferences(preferences);

  renderQuotesPanel();
  // The clicked button is gone with its row; send focus somewhere sensible.
  symbolInput.focus();
  showFeedback(`Removed ${symbol}.${saveNote(persisted)}`, "info");
});

start();
