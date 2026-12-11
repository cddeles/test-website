# Market & News Aggregator

A single-page dashboard: market data in the left panel, news headlines in the right.
This glossary defines the language the code, specs, and tickets use.

## Market data

**Symbol**:
An identifier the quote provider recognises, e.g. `^GSPC` or `BTC-USD`. Displayed by its friendly name where one is known (S&P 500, Nasdaq, Dow, Bitcoin), otherwise with its caret prefix stripped.
_Avoid_: Ticker, ticker symbol

**Quote**:
The latest price for a **Symbol** together with its previous close, from which the delta is derived.
_Avoid_: Price, value, rate

**Delta**:
The change between a **Quote**'s price and its previous close, shown as an absolute number and a percentage, coloured by sign.
_Avoid_: Change, movement, difference

**Watchlist**:
The ordered set of **Symbol**s rendered in the left panel. User-editable and persisted in `localStorage`.
_Avoid_: Portfolio, holdings, favourites

## News

**Outlet**:
The organisation that publishes a feed, e.g. BBC, Guardian, Sky News.
_Avoid_: Source, publisher, provider

**Feed**:
One RSS document fetched from an **Outlet**, belonging to exactly one **Topic**.
_Avoid_: Source, stream, channel

**Topic**:
A user-facing grouping of **Feed**s: Business, World, Technology, Politics.
_Avoid_: Category, section, channel

**Headline**:
A single feed item: title, **Outlet**, publication time, link, and image where the feed supplies one.
_Avoid_: Article, story, post

## Machine

**Refresh**:
The scheduled job that fetches every **Feed** and **Quote** and writes a **Snapshot**.
_Avoid_: Fetch, sync, update job

**Snapshot**:
The JSON document a **Refresh** produces: all **Quote**s and **Headline**s at one moment, published with a fetch timestamp.
_Avoid_: Cache, payload, dump

**Stale**:
A **Snapshot** older than 45 minutes, surfaced in the UI so the user knows the data is not current.
_Avoid_: Expired, outdated, old

## Display

**Density**:
The layout mode for both panels: `comfortable` (default) or `compact`, persisted in `localStorage`.
_Avoid_: Spacing, size, zoom
