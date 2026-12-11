# Keyless public sources only

Quotes come from the Yahoo Finance chart endpoint and headlines from publisher RSS feeds (BBC, Guardian, Sky News), all fetched server-side by the refresh job. No paid, keyed, or account-bearing provider is used.

**Considered Options**: Finnhub, Alpha Vantage, Polygon, NewsAPI — all need keys, and their free tiers block browser-side calls, so they'd force either a proxy or a secret in the repo. Consequence: the Yahoo endpoint is unofficial and may break without notice; if it does, the failure is confined to `scripts/refresh.py` and the last good snapshot keeps serving. CNBC's RSS and Al Jazeera were tested and excluded: CNBC's feeds return 403, Al Jazeera's feed carries no images.

**Known throttling behaviour**: Yahoo rate-limits on TLS fingerprint as well as IP — Python's `urllib` sees `429` while `curl --http2` from the same host succeeds, and sustained traffic throttles both for a while. The refresh job therefore shells out to `curl`, fails over between `query1` and `query2`, and treats a 429 wave as a degraded run rather than a fatal one. CNBC's keyless quote endpoint (equities and indices) and CoinGecko (crypto) are the verified fallbacks; Stooq is dead and returns 404.
