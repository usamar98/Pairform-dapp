# Pairform trader tokens

Pairform helps people discover public Hyperliquid traders, compare their track records and issue independent ERC-20 tokens linked to a trader’s wallet. The issuer receives the fixed supply. The token records the trader address on-chain. It carries no rights to the trader’s funds or profits and does not copy trades. Production serves `dist/` directly, with no database, API key or server-side signer.

## Run locally

Run the command below from this directory, then open `http://localhost:8000` in a browser with MetaMask enabled. Select **Connect wallet** and approve sharing your public account address to enter the dashboard.

```sh
python -m http.server 8000 --directory dist
```

## Wallet connection

Pairform discovers MetaMask through EIP-6963 or the injected provider. Account access opens the terminal. Refreshing the same tab checks current permission again. Exiting the session, revoking permission or disconnecting returns the visitor to the entry screen. The session marker contains no address.

The connection controls the interface of this static app. The bundled trader data is public. Serve the deployed site over HTTPS for use with the extension or the MetaMask mobile browser. The button uses the [official MetaMask fox](https://github.com/MetaMask/metamask-extension/blob/main/app/images/logo/metamask-fox.svg).

## Data and storage

The directory opens with a dated snapshot of 12 public wallets selected by monthly trading volume from positive-equity accounts on the Hyperliquid leaderboard. **Refresh data** retrieves a fresh portfolio for each featured wallet. The app keeps the previous snapshot if the refresh fails. [Hyperliquid leaderboard data](https://stats-data.hyperliquid.xyz/Mainnet/leaderboard) · [Portfolio API](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint)

Select a featured wallet to chart its account equity over a day, week or month. The profile and comparison views calculate dollar P&L from the first and last cumulative trading-profit observations for each period. Deposits and withdrawals can change account equity independently of trading P&L.

Paste another wallet’s full address into search to fetch its public profile. Save profiles to the watchlist, compare two traders, or choose **Create linked token** from a profile. The snapshot, watchlist and saved profiles use browser storage. The bundled profiles remain available when Hyperliquid is unreachable. An address outside the directory needs a connection for its first lookup.

The ticker and Markets view share a 20-second Hyperliquid perpetuals feed. Chain activity samples the latest HyperEVM mainnet block every six seconds. Both feeds pause in background tabs and back off on errors. Search across markets, trader addresses, and workspace pages using Ctrl+K or Cmd+K.

## Token studio

**Tokenized traders** groups confirmed Pairform contracts by their referenced trader wallet across HyperEVM mainnet and testnet. Search by trader address, contract address, token name or symbol. Each row opens the contract in its network explorer. Multiple issuers can independently reference the same trader.

The directory reads public ERC-20 mint logs from the original studio launch blocks. It checks the creation transaction against the exact Pairform template and constructor data, and checks the receipt for a successful deployment at the emitting address. It includes earlier releases with a nonzero trader reference. The page shows its block coverage on each network and checks for new contracts while open. A deployment becomes eligible two blocks after inclusion.

The static app ships a verified snapshot. An hourly GitHub Actions job publishes a newer JSON checkpoint to the data-only `token-directory-cache` branch. The browser can continue from the bundled snapshot if the shared copy is unavailable. No database, wallet signature or production environment variable is needed to read the directory.

From a trader profile, select **Create linked token**, or open **Tokenize** and enter a trader wallet directly. Choose a name, symbol and fixed supply. Pairform checks the address against a public trader profile before showing the testnet review. Approve deployment in MetaMask on HyperEVM testnet (chain 998), using test HYPE for gas. The ERC-20 uses 18 decimals and has no post-deployment mint function.

Once the test confirms, select **Launch on mainnet** in **My tokens**, or paste the testnet deployment transaction hash in **Tokenize → Launch on mainnet**. The issuing wallet can use a hash from an earlier release or a different browser. Pairform reads the transaction and receipt from testnet, verifies the deploying account and Pairform contract template, and recovers the original constructor settings. Review the network, supply, recipient, and fee before approving the new contract on HyperEVM mainnet (chain 999) in MetaMask. Mainnet gas is paid in real HYPE. The new contract issues the original full supply to the deploying wallet. Testnet balances and transfers stay on testnet.

**My tokens** stores each submission in the issuing account’s history in this browser. It tracks receipts on the submission network and links mainnet launches to their test transactions. Entries created before network labels were introduced are treated as testnet deployments. Earlier confirmed tests without a linked wallet remain eligible for mainnet verification. **View trader profile** opens a linked wallet directly from the token history. [HyperEVM network details](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/hyperevm)

Select **Add to MetaMask** beside a confirmed token in **My tokens**. Approve the network switch if prompted, then confirm the token import to see your balance in MetaMask on that HyperEVM network. Importing a token is free.

The contract source is in `contracts/PairformToken.sol`. To rebuild the bundled encoder and creation bytecode, run the following commands from the repository root.

```sh
npm ci --include=dev --prefix contracts
npm run build --prefix contracts
npm test --prefix contracts
node --test tests/wallet.test.mjs tests/terminal.test.mjs tests/traders.test.mjs tests/token-index.test.mjs
```
