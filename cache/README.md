# cache/

Every engine and simulator result is cached here so the demo never depends on a live
API call (`CACHE_ONLY=1` makes a cache miss an error). Namespaces: `real/` (engine
answers), `simulated/` (simulator answers), `snapshots/` (frozen pages).
`raw/` is git-ignored scratch. Never cache API keys or tokens.
