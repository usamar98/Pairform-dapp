# Pairform Vault Analytics

Pairform is a read-only dashboard for the 24 largest open Hyperliquid vaults by total value locked. It runs entirely in the browser with plain HTML, CSS and JavaScript.

## Run locally

Open `dist/index.html` in a browser. To serve it over HTTP from this directory, run the command below and visit `http://localhost:8000`.

```sh
python -m http.server 8000 --directory dist
```

## Data and storage

The bundled snapshot contains real public vault histories and its UTC retrieval time. **Refresh data** reads Hyperliquid’s vault directory and fetches day, week and month histories for the current top 24. A refresh replaces the snapshot after all histories have loaded. [Vault directory](https://stats-data.hyperliquid.xyz/Mainnet/vaults) · [Hyperliquid API](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint)

The TVL chart traces the vaults in the selected snapshot back through time. It aligns historical account values by timestamp and excludes child vaults to avoid double counting. P&L is the change in cumulative trading profit for each time window. APR comes from the public directory.

Search and compare vaults in the explorer. The bookmark beside each vault saves it to the watchlist for this browser. Watchlist preferences and the last successful refresh use local storage. The local copy works offline from the bundled files. Deploy the contents of `dist/` to any static web host.
