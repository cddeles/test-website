// Walks the view model into DOM. No decisions live here: every branch the page
// needs is already resolved in the view model.

const QUOTE_ROW = `
  <span class="quote__symbol"></span>
  <span class="quote__price"></span>
  <span class="quote__delta"></span>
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

export function renderStatus(status, text, { stale = false, error = false } = {}) {
  status.textContent = text;
  status.dataset.stale = String(stale);
  status.classList.toggle("error", error);
}
