// render.js — walks the view model into DOM.
//
// WHO CALLS THIS: js/app.js only. Nothing here is imported by the view model.
//
// WHAT IT TALKS TO: `document`. It reads no storage, no clock and no network,
// and it makes no decisions: every branch the page needs is already resolved in
// the view model.
//
// BEGINNER NOTE — why the templates below are strings: building a row from a
// string and then filling the text slots is far less code than creating seven
// elements by hand. The strings are constants with no data in them, so nothing
// user-supplied is ever parsed as HTML; every feed or user value is put in with
// `textContent`, which treats it as text rather than markup. That is what keeps
// the *text* of a headline safe.
//
// Two assignments below are not text and are the only real trust boundary in
// this file: `link.href` and `image.src`. A URL is not escaped by anything, and
// parseSnapshot (scripts/parsers.js) only checks that they are non-empty
// strings — so a `javascript:` link would pass. That is acceptable because the
// only writer is the Refresh job fetching named public feeds; if feeds ever stop
// being trusted, a scheme allow-list belongs at those two lines, not here.

// The markup of one quote row. `innerHTML` is only ever given these constants.
const QUOTE_ROW = `
  <span class="quote__symbol"></span>
  <span class="quote__price"></span>
  <span class="quote__delta"></span>
  <button class="quote__remove" type="button">×</button>
`;

// The markup of one news row. The whole row is a single link, so the clickable
// area is the row rather than only the headline text.
const NEWS_ROW = `
  <a class="news__link">
    <span class="news__media"></span>
    <span class="news__body">
      <span class="news__title"></span>
      <span class="news__meta"></span>
    </span>
  </a>
`;

// "BBC · 12 min ago" — the outlet first so provenance leads.
function newsMeta(headline) {
  return `${headline.outlet} · ${headline.timeLabel}`;
}

// One pill per Topic. `active` is a view-model decision, so the renderer never
// looks at stored preferences or a raw snapshot here. Topic and Density share
// the shape: a labelled group of pressed buttons, so the loop lives once.
//
// `dataKey` ("topic" or "density") is used as a computed property name —
// `button.dataset[dataKey]` — so this one function serves both controls without
// knowing which it is drawing.
function renderToggle(options, container, { className, dataKey }) {
  // `replaceChildren` swaps the whole contents in one call: no loop of
  // removeChild, and no moment where the container is half-filled.
  container.replaceChildren(
    ...options.map((option) => {
      const button = document.createElement("button");
      // Without an explicit type, a button inside a form defaults to "submit".
      button.type = "button";
      button.className = className;
      // `dataset.topic = "world"` writes the attribute `data-topic="world"`,
      // which is how the delegated click handlers in app.js know what was hit.
      button.dataset[dataKey] = option.slug;
      button.textContent = option.label;
      // aria-pressed is the accessible spelling of "this option is selected";
      // a `active` CSS class alone would be invisible to a screen reader.
      button.setAttribute("aria-pressed", String(option.active));
      if (option.active) button.classList.add("active-button");
      return button;
    }),
  );
}

/**
 * Draw the Topic pills.
 *
 * @param {Array<{slug: string, label: string, active: boolean}>} topics - from
 *   `topicOptions()` in the view model
 * @param {HTMLElement} container - the `#topic-chooser` nav
 * @returns {void}
 */
export function renderTopics(topics, container) {
  renderToggle(topics, container, { className: "topic", dataKey: "topic" });
}

/**
 * Draw the Density buttons.
 *
 * @param {Array<{slug: string, label: string, active: boolean}>} densities
 * @param {HTMLElement} container - the `#density-chooser` div
 * @returns {void}
 *
 * The Density control mirrors the Topic pills: one native button per mode, so
 * it is keyboard operable for free and `aria-pressed` announces the state.
 */
export function renderDensities(densities, container) {
  renderToggle(densities, container, { className: "density", dataKey: "density" });
}

/**
 * Put the active Density on `<body>` so the stylesheet can scope its rules.
 *
 * @param {"comfortable"|"compact"} density
 * @returns {void}
 *
 * The mode rides on <body> so the stylesheet can scope its spacing rules to it
 * (`body[data-density="compact"] .quote`). Kept here so the wiring layer mutates
 * no presentation state of its own.
 */
export function renderDensityMode(density) {
  document.body.dataset.density = density;
}

/**
 * Draw the quote panel's rows.
 *
 * @param {object[]} quotes - view-model rows, hit or miss
 * @param {HTMLUListElement} list - the `#quotes` list
 * @returns {void}
 *
 * Each row is built once from the constant template and then filled. Text goes
 * in via `textContent`, never `innerHTML`, so a symbol containing markup
 * characters could not become markup.
 */
export function renderQuotes(quotes, list) {
  list.replaceChildren(
    ...quotes.map((quote) => {
      const row = document.createElement("li");
      row.className = "quote";
      // The symbol is on the row so the remove handler can read it from the
      // clicked button's nearest ancestor, and so tests can find a row.
      row.dataset.symbol = quote.symbol;
      row.innerHTML = QUOTE_ROW;

      row.querySelector(".quote__symbol").textContent = quote.displaySymbol;
      row.querySelector(".quote__price").textContent = quote.priceLabel;

      const delta = row.querySelector(".quote__delta");
      delta.textContent = quote.changeText;
      // Direction is carried as a data attribute, not a colour-inline: the
      // stylesheet decides what "up" looks like.
      delta.dataset.direction = quote.direction;

      const remove = row.querySelector(".quote__remove");
      remove.dataset.symbol = quote.symbol;
      // The button's visible glyph is "×", which says nothing aloud, so it gets
      // its own label. `${quote.displaySymbol}` rather than the raw symbol,
      // because the reader hears "Remove S&P 500".
      remove.setAttribute("aria-label", `Remove ${quote.displaySymbol}`);

      row.setAttribute("aria-label", quote.rowLabel);

      return row;
    }),
  );
}

/**
 * Draw the news panel's rows.
 *
 * @param {object[]} headlines - view-model rows, newest first
 * @param {HTMLUListElement} list - the `#news` list
 * @returns {void}
 */
export function renderNews(headlines, list) {
  list.replaceChildren(
    ...headlines.map((headline) => {
      const row = document.createElement("li");
      row.className = "news__item";
      row.innerHTML = NEWS_ROW;

      const link = row.querySelector(".news__link");
      // URL sink #1. Assigned as-is: see the trust-boundary note in the file
      // header — this is safe only because the refresh job fetches named feeds.
      link.href = headline.link;
      // Open in a new tab so the dashboard never becomes the place you read
      // news. `noopener` stops the opened page from reaching back through
      // `window.opener`, which is both a privacy and a security issue.
      link.target = "_blank";
      link.rel = "noopener";
      // The tooltip shows the untruncated headline on hover.
      link.title = headline.fullTitle;
      // `aria-label` overrides the link's text content for assistive tech, so it
      // must contain everything the row conveys — hence title, outlet and time.
      link.setAttribute("aria-label", `${headline.fullTitle}. ${headline.outlet}, ${headline.timeLabel}`);

      const media = row.querySelector(".news__media");
      if (!headline.showMedia) {
        // Compact hides the whole media column; nothing is fetched for it.
        // `hidden` also removes it from the accessibility tree, so no empty
        // image slot is announced.
        media.hidden = true;
      } else if (headline.hasImage) {
        const image = document.createElement("img");
        image.className = "news__image";
        // URL sink #2, same trust boundary as the link above.
        image.src = headline.imageUrl;
        // alt is empty on purpose: the headline beside it already names the
        // story, and a described thumbnail would make the row read twice.
        image.alt = "";
        // lazy/async keep an off-screen image from delaying the first paint.
        image.loading = "lazy";
        image.decoding = "async";
        media.append(image);
      } else {
        const placeholder = document.createElement("span");
        placeholder.className = "news__image news__image--placeholder";
        // Hidden from assistive tech: it is a layout spacer, not content.
        placeholder.setAttribute("aria-hidden", "true");
        media.append(placeholder);
      }

      row.querySelector(".news__title").textContent = headline.title;
      row.querySelector(".news__meta").textContent = newsMeta(headline);
      return row;
    }),
  );
}

/**
 * Rewrite just the "Outlet · time" line of every news row.
 *
 * @param {object[]} headlines - freshly built view-model rows, same order
 * @param {HTMLUListElement} list - the `#news` list
 * @returns {void}
 *
 * Relative times drift while a tab stays open, so the wiring refreshes just the
 * meta line from a view model rebuilt against the current clock. Redrawing the
 * rows instead would reload every image and drop keyboard focus.
 *
 * The correspondence is positional: index N of the list is index N of the array.
 * That holds because both come from the same view model and nothing reorders the
 * DOM in between.
 */
export function renderNewsTimes(headlines, list) {
  [...list.children].forEach((row, index) => {
    const headline = headlines[index];
    // A shorter array than the list would leave stale rows; skipping the missing
    // ones is safer than rewriting them with `undefined`.
    if (headline) row.querySelector(".news__meta").textContent = newsMeta(headline);
  });
}

/**
 * Write the status line, including its Stale and error styling.
 *
 * @param {HTMLElement} status - the `#status` paragraph, marked `role="status"`
 *   and `aria-live="polite"` in index.html so changes are announced
 * @param {string} text - the whole sentence to show
 * @param {{stale?: boolean, error?: boolean}} [flags]
 * @returns {void}
 *
 * The flag is written as a `data-stale` attribute for the stylesheet rather than
 * as a class, because the colour is presentation and the attribute is state.
 */
export function renderStatus(status, text, { stale = false, error = false } = {}) {
  status.textContent = text;
  status.dataset.stale = String(stale);
  status.classList.toggle("error", error);
}
