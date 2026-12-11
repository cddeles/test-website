# Keyless public sources only

Quotes come from the Yahoo Finance chart endpoint and headlines from publisher RSS feeds (BBC, Guardian, Sky News), all fetched server-side by the refresh job. No paid, keyed, or account-bearing provider is used.

**Considered Options**: Finnhub, Alpha Vantage, Polygon, NewsAPI — all need keys, and their free tiers block browser-side calls, so they'd force either a proxy or a secret in the repo. Consequence: the Yahoo endpoint is unofficial and may break without notice; if it does, the failure is confined to `scripts/refresh.py` and the last good snapshot keeps serving. CNBC and Al Jazeera were tested and excluded: CNBC returns 403, Al Jazeera's feed carries no images.
