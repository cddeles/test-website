// Walks the view model into DOM. No decisions live here: every branch the page
// needs is already resolved in the view model.

const QUOTE_ROW = `
  <span class="quote__symbol"></span>
  <span class="quote__price"></span>
  <span class="quote__delta"></span>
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

export function renderQuotes(quotes, list) {
  list.replaceChildren(
    ...quotes.map((quote) => {
      const row = document.createElement("li");
      row.className = "quote";
      row.innerHTML = QUOTE_ROW;
      row.querySelector(".quote__symbol").textContent = quote.displaySymbol;
      row.querySelector(".quote__price").textContent = quote.priceLabel;
      const delta = row.querySelector(".quote__delta");
      delta.textContent = `${quote.deltaLabel} (${quote.deltaPercentLabel})`;
      delta.dataset.direction = quote.direction;
      row.setAttribute(
        "aria-label",
        `${quote.displaySymbol} ${quote.priceLabel}, ${quote.direction} ${quote.deltaLabel}, ${quote.deltaPercentLabel}`,
      );
      return row;
    }),
  );
}

export function renderNews(headlines, list) {
  list.replaceChildren(
    ...headlines.map((story) => {
      const row = document.createElement("li");
      row.className = "news__item";
      row.innerHTML = NEWS_ROW;

      const link = row.querySelector(".news__link");
      link.href = story.link;
      link.target = "_blank";
      link.rel = "noopener";
      link.title = story.fullTitle;
      link.setAttribute("aria-label", `${story.fullTitle}. ${story.outlet}, ${story.timeLabel}`);

      const media = row.querySelector(".news__media");
      if (story.hasImage) {
        const image = document.createElement("img");
        image.className = "news__image";
        image.src = story.imageUrl;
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

      row.querySelector(".news__title").textContent = story.title;
      row.querySelector(".news__meta").textContent = `${story.outlet} · ${story.timeLabel}`;
      return row;
    }),
  );
}

export function renderStatus(status, text, { stale = false, error = false } = {}) {
  status.textContent = text;
  status.dataset.stale = String(stale);
  status.classList.toggle("error", error);
}
