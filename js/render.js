// Walks the view model into DOM. No decisions live here: every branch the page
// needs is already resolved in the view model.

const QUOTE_ROW = `
  <span class="quote__symbol"></span>
  <span class="quote__price"></span>
  <span class="quote__delta"></span>
  <button class="quote__remove" type="button">×</button>
`;

const NEWS_ROW = `
  <a class="news__link">
    <span class="news__media"></span>
    <span class="news__body">
      <span class="news__title"></span>
      <span class="news__meta"></span>
    </span>
  </a>
`;

function newsMeta(headline) {
  return `${headline.outlet} · ${headline.timeLabel}`;
}

// One pill per Topic. `active` is a view-model decision, so the renderer never
// looks at stored preferences or a raw snapshot here. Topic and Density share
// the shape: a labelled group of pressed buttons, so the loop lives once.
function renderToggle(options, container, { className, dataKey }) {
  container.replaceChildren(
    ...options.map((option) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = className;
      button.dataset[dataKey] = option.slug;
      button.textContent = option.label;
      button.setAttribute("aria-pressed", String(option.active));
      if (option.active) button.classList.add("active-button");
      return button;
    }),
  );
}

export function renderTopics(topics, container) {
  renderToggle(topics, container, { className: "topic", dataKey: "topic" });
}

// The Density control mirrors the Topic pills: one native button per mode, so
// it is keyboard operable for free and `aria-pressed` announces the state.
export function renderDensities(densities, container) {
  renderToggle(densities, container, { className: "density", dataKey: "density" });
}

// The mode rides on <body> so the stylesheet can scope its spacing rules to it.
// Kept here so the wiring layer mutates no presentation state of its own.
export function renderDensityMode(density) {
  document.body.dataset.density = density;
}

export function renderQuotes(quotes, list) {
  list.replaceChildren(
    ...quotes.map((quote) => {
      const row = document.createElement("li");
      row.className = "quote";
      row.dataset.symbol = quote.symbol;
      row.innerHTML = QUOTE_ROW;

      row.querySelector(".quote__symbol").textContent = quote.displaySymbol;
      row.querySelector(".quote__price").textContent = quote.priceLabel;

      const delta = row.querySelector(".quote__delta");
      delta.textContent = quote.changeText;
      delta.dataset.direction = quote.direction;

      const remove = row.querySelector(".quote__remove");
      remove.dataset.symbol = quote.symbol;
      remove.setAttribute("aria-label", `Remove ${quote.displaySymbol}`);

      row.setAttribute("aria-label", quote.rowLabel);

      return row;
    }),
  );
}

export function renderNews(headlines, list) {
  list.replaceChildren(
    ...headlines.map((headline) => {
      const row = document.createElement("li");
      row.className = "news__item";
      row.innerHTML = NEWS_ROW;

      const link = row.querySelector(".news__link");
      link.href = headline.link;
      link.target = "_blank";
      link.rel = "noopener";
      link.title = headline.fullTitle;
      link.setAttribute("aria-label", `${headline.fullTitle}. ${headline.outlet}, ${headline.timeLabel}`);

      const media = row.querySelector(".news__media");
      if (!headline.showMedia) {
        // Compact hides the whole media column; nothing is fetched for it.
        media.hidden = true;
      } else if (headline.hasImage) {
        const image = document.createElement("img");
        image.className = "news__image";
        image.src = headline.imageUrl;
        image.alt = "";
        image.loading = "lazy";
        image.decoding = "async";
        media.append(image);
      } else {
        const placeholder = document.createElement("span");
        placeholder.className = "news__image news__image--placeholder";
        placeholder.setAttribute("aria-hidden", "true");
        media.append(placeholder);
      }

      row.querySelector(".news__title").textContent = headline.title;
      row.querySelector(".news__meta").textContent = newsMeta(headline);
      return row;
    }),
  );
}

// Relative times drift while a tab stays open, so the wiring refreshes just the
// meta line from a view model rebuilt against the current clock.
export function renderNewsTimes(headlines, list) {
  [...list.children].forEach((row, index) => {
    const headline = headlines[index];
    if (headline) row.querySelector(".news__meta").textContent = newsMeta(headline);
  });
}

export function renderStatus(status, text, { stale = false, error = false } = {}) {
  status.textContent = text;
  status.dataset.stale = String(stale);
  status.classList.toggle("error", error);
}