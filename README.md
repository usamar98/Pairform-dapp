# Pairform Vault Analytics

Pairform is a browser-based Hyperliquid research terminal with live market quotes, HyperEVM block activity, vault comparisons, and an independent ERC-20 token studio for HyperEVM testnet. Production serves the static files in `dist/`. No database, API key or server-side signer is required.

## Run locally

Run the command below from this directory, then open `http://localhost:8000` in a browser with MetaMask enabled. Select **Connect wallet** and approve sharing your public account address to enter the dashboard.

```sh
python -m http.server 8000 --directory dist
```

## Wallet connection

Pairform discovers MetaMask through EIP-6963 or the injected provider. Account access opens the terminal. Refreshing the same tab checks current permission again. Exiting the session, revoking permission or disconnecting returns the visitor to the entry screen. The session marker contains no address.

The connection controls the interface of this static app. The bundled vault data is public. Serve the deployed site over HTTPS for use with the extension or the MetaMask mobile browser. The button uses the [official MetaMask fox](https://github.com/MetaMask/metamask-extension/blob/main/app/images/logo/metamask-fox.svg).

## Data and storage

The bundled snapshot contains real public vault histories and its UTC retrieval time. **Refresh data** reads Hyperliquid’s vault directory and fetches day, week and month histories for the current top 24. A refresh replaces the snapshot after all histories have loaded. [Vault directory](https://stats-data.hyperliquid.xyz/Mainnet/vaults) · [Hyperliquid API](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint)

The TVL chart traces the vaults in the selected snapshot back through time. It aligns historical account values by timestamp and excludes child vaults to avoid double counting. P&L is the change in cumulative trading profit for each time window. APR comes from the public directory.

Search and compare vaults in the explorer. The bookmark beside each vault saves it to the watchlist for this browser. Watchlist preferences and the last successful refresh use local storage. The local copy works offline from the bundled files. Deploy the contents of `dist/` to any static web host.

The ticker and Markets view share a 20-second Hyperliquid perpetuals feed. Chain activity samples the latest HyperEVM mainnet block every six seconds. Both feeds pause in background tabs and back off on errors. Search across markets, vault addresses, and workspace pages using Ctrl+K or Cmd+K.

## Token studio

Each issuance deploys a separate fixed-supply ERC-20 on HyperEVM testnet (chain 998). The editable starting design is **Pairform Research (PAIR)** with a fixed supply of **1,000,000 tokens**. Set a name, symbol, whole-token supply, and optional reference wallet before issuance. Review the recipient, network, and fee in the app, then authorize deployment in MetaMask using test HYPE for gas. All units go to the deploying account. The token has 18 decimals, no post-deployment mint function, and no vault backing. The reference wallet is public metadata.

**My tokens** stores submitted transaction hashes and public issuance metadata for the issuing account in this browser. Confirmation and contract addresses come from on-chain receipts. [HyperEVM network details](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/hyperevm)

The contract source is in `contracts/PairformToken.sol`. To rebuild the bundled encoder and creation bytecode, run the following commands from the repository root.

```sh
npm ci --include=dev --prefix contracts
npm run build --prefix contracts
npm test --prefix contracts
node --test tests/wallet.test.mjs tests/terminal.test.mjs
```
