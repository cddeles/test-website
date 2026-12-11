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
      delta.dataset.direction = quote.direction;

      const remove = row.querySelector(".quote__remove");
      remove.dataset.symbol = quote.symbol;
      remove.setAttribute("aria-label", `Remove ${quote.displaySymbol}`);

      // hasQuote is the view model's call; a row without one still needs to be
      // removable, so it says why the price column is empty.
      if (quote.hasQuote) {
        delta.textContent = `${quote.deltaLabel} (${quote.deltaPercentLabel})`;
        row.setAttribute(
          "aria-label",
          `${quote.displaySymbol} ${quote.priceLabel}, ${quote.direction} ${quote.deltaLabel}, ${quote.deltaPercentLabel}`,
        );
      } else {
        delta.textContent = "not in this snapshot";
        row.setAttribute("aria-label", `${quote.displaySymbol}, no quote in this snapshot`);
      }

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
      if (headline.hasImage) {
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