// Wiring only: load a snapshot, build the view model, render it, report status.

import { loadSnapshot } from "./snapshot.js";
import { buildViewModel } from "./viewmodel.js";
import { renderQuotes, renderStatus } from "./render.js";

const DEFAULT_PREFERENCES = {
  watchlist: ["^GSPC", "^IXIC", "^DJI", "AAPL", "BTC-USD"],
  topic: "business",
  density: "comfortable",
};

const SOURCE_LABELS = { remote: "live snapshot", local: "offline copy" };

const quotesList = document.querySelector("#quotes");
const status = document.querySelector("#status");

async function start() {
  renderStatus(status, "Loading snapshot…");

  const { snapshot, source, stale } = await loadSnapshot();
  if (!snapshot) {
    quotesList.replaceChildren();
    renderStatus(status, "No data yet — no snapshot could be loaded.", { error: true });
    return;
  }

  const viewModel = buildViewModel(snapshot, DEFAULT_PREFERENCES);
  renderQuotes(viewModel.quotes, quotesList);
  renderStatus(status, `Snapshot fetched ${viewModel.meta.fetchedLabel} (${SOURCE_LABELS[source]})`, {
    stale,
  });
}

start();
