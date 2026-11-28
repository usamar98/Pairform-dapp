# Pairform Vault Analytics

Pairform is a read-only dashboard for the 24 largest open Hyperliquid vaults by total value locked. It runs entirely in the browser with plain HTML, CSS and JavaScript.

## Run locally

Run the command below from this directory, then open `http://localhost:8000` in a browser with MetaMask enabled. Select **Connect wallet** and approve sharing your public account address to enter the dashboard.

```sh
python -m http.server 8000 --directory dist
```

## Wallet connection

Pairform discovers the MetaMask provider through EIP-6963 or the injected browser provider. It requests public account access only when the visitor selects **Connect wallet**. Refreshing the same tab checks the current account permission again. Exiting the wallet session, losing permission or disconnecting returns the visitor to the entry screen. Wallet addresses stay in memory. The session marker contains no address.

The connection controls the interface of this static app. The bundled vault data is public. Serve the deployed site over HTTPS for use with the extension or the MetaMask mobile browser. The button uses the [official MetaMask fox](https://github.com/MetaMask/metamask-extension/blob/main/app/images/logo/metamask-fox.svg).

## Data and storage

The bundled snapshot contains real public vault histories and its UTC retrieval time. **Refresh data** reads Hyperliquid’s vault directory and fetches day, week and month histories for the current top 24. A refresh replaces the snapshot after all histories have loaded. [Vault directory](https://stats-data.hyperliquid.xyz/Mainnet/vaults) · [Hyperliquid API](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint)

The TVL chart traces the vaults in the selected snapshot back through time. It aligns historical account values by timestamp and excludes child vaults to avoid double counting. P&L is the change in cumulative trading profit for each time window. APR comes from the public directory.

Search and compare vaults in the explorer. The bookmark beside each vault saves it to the watchlist for this browser. Watchlist preferences and the last successful refresh use local storage. The local copy works offline from the bundled files. Deploy the contents of `dist/` to any static web host.
