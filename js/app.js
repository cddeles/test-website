// Wiring only: load a snapshot, build the view model, render it, report status.

import { isStale } from "./freshness.js";
import { loadSnapshot } from "./snapshot.js";
import { buildViewModel } from "./viewmodel.js";
import { renderNews, renderNewsTimes, renderQuotes, renderStatus } from "./render.js";

const DEFAULT_PREFERENCES = {
  watchlist: ["^GSPC", "^IXIC", "^DJI", "AAPL", "BTC-USD"],
  topic: "business",
  density: "comfortable",
};

const SOURCE_LABELS = { remote: "live snapshot", local: "offline copy" };

// A tab can outlive the 45-minute mark, so Stale and the relative headline
// times are re-derived every minute instead of being frozen at load.
const STALE_CHECK_MS = 60 * 1000;

const quotesList = document.querySelector("#quotes");
const quotesEmpty = document.querySelector("#quotes-empty");
const newsList = document.querySelector("#news");
const newsEmpty = document.querySelector("#news-empty");
const status = document.querySelector("#status");

function showEmpty(element, message) {
  element.textContent = message;
  element.hidden = false;
}

async function start() {
  renderStatus(status, "Loading snapshot…");
  quotesEmpty.hidden = true;
  newsEmpty.hidden = true;

  // One clock for the loader and the view model, so their freshness cannot disagree.
  const now = new Date();
  const { snapshot, source, stale } = await loadSnapshot({ now });

  if (!snapshot) {
    quotesList.replaceChildren();
    showEmpty(quotesEmpty, "No quotes yet — no snapshot could be loaded.");
    newsList.replaceChildren();
    showEmpty(newsEmpty, "No headlines yet — no snapshot could be loaded.");
    renderStatus(status, "No data yet — no snapshot could be loaded.", { error: true });
    return;
  }

  const viewModel = buildViewModel(snapshot, DEFAULT_PREFERENCES, now);
  renderQuotes(viewModel.quotes, quotesList);
  quotesEmpty.textContent = "No quotes in this snapshot.";
  quotesEmpty.hidden = viewModel.quotes.length > 0;

  renderNews(viewModel.headlines, newsList);
  newsEmpty.textContent = "No headlines for this topic.";
  newsEmpty.hidden = viewModel.headlines.length > 0;

  const showStatus = (staleNow) => {
    const label =
      `Snapshot fetched ${viewModel.meta.fetchedLabel} (${SOURCE_LABELS[source]})` +
      (staleNow ? " · Stale" : "");
    renderStatus(status, label, { stale: staleNow });
  };
  showStatus(stale);

  setInterval(() => {
    const tickNow = new Date();
    showStatus(isStale(snapshot.fetchedAt, tickNow));
    renderNewsTimes(buildViewModel(snapshot, DEFAULT_PREFERENCES, tickNow).headlines, newsList);
  }, STALE_CHECK_MS);
}

start();