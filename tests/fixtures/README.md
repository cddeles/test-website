# Test fixtures

Real documents, captured on 2026-12-11 and trimmed to their first few items so the
repo stays small. Do not hand-edit them: they exist to prove the parsers cope with
what the outlets actually publish.

| File | Source |
| --- | --- |
| `bbc-*.xml` | `https://feeds.bbci.co.uk/news/<topic>/rss.xml` |
| `guardian-*.xml` | `https://www.theguardian.com/uk/<topic>/rss`, `https://www.theguardian.com/world/rss` |
| `sky-world.xml` | `https://feeds.skynews.com/feeds/rss/world.xml` |
| `yahoo-gspc.json` | `https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?range=1d&interval=1d` |
| `cnbc-quotes.json` | CNBC `restQuote` for `.SPX\|.IXIC\|.DJI\|AAPL` |
| `coingecko-btc.json` | `https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_24hr_change=true` |

Guardian feeds answer `403` from some networks (including GitHub-hosted runners).
That is a source-side block, not a parser bug — the Refresh logs it as a failed
**Feed** and publishes the rest.
