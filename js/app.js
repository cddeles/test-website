// Wiring only: load a snapshot, build the view model, render it, report status.

import { buildViewModel } from "./viewmodel.js";
import { renderQuotes, renderStatus } from "./render.js";

const DEFAULT_PREFERENCES = {
  watchlist: ["^GSPC", "^IXIC", "^DJI", "AAPL", "BTC-USD"],
  topic: "business",
  density: "comfortable",
};

const SNAPSHOT_URL = "data/snapshot.json";

const quotesList = document.querySelector("#quotes");
const status = document.querySelector("#status");

function fetchedLabel(isoString) {
  const when = new Date(isoString);
  if (Number.isNaN(when.getTime())) return "unknown time";
  return when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export async function load(url = SNAPSHOT_URL) {
  renderStatus(status, "Loading snapshot…");
  try {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch (error) {
    renderStatus(status, `No data available (${error.message}).`, { error: true });
    return null;
  }
}

async function start() {
  const snapshot = await load();
  if (!snapshot) {
    quotesList.replaceChildren();
    return;
  }
  const viewModel = buildViewModel(snapshot, DEFAULT_PREFERENCES);
  renderQuotes(viewModel.quotes, quotesList);
  renderStatus(status, `Snapshot fetched ${fetchedLabel(snapshot.fetchedAt)}`);
}

start();
