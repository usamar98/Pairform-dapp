# Pairform trader vaults

Pairform lets holders pool test USDC in independently issued HyperEVM vaults. Each trader has one vault in the shared factory on chain 998. Deposits issue transferable shares and redemptions pay from the vault’s assets. The trader supplies a public trading signal and has no access to deposited funds. The app reads public chain state and serves from `dist/` without a database.

## Testnet vaults

Open **Trader vaults**. The first user can install the common factory through MetaMask. All browsers derive its address from the same CREATE2 deployment proxy, salt and constructor data. The interface verifies the proxy before installation and verifies the factory bytecode before preparing vault actions. The factory accepts the exact compiled Pairform vault creation code, once per active HyperCore testnet trader.

1. Choose a wallet from **Recent testnet traders** or enter a testnet address. Review creation and confirm in MetaMask. The creator becomes the allocator.
2. Approve an amount of chain-998 USDC, then deposit. The opening rate is one share per USDC. Subsequent deposits and redemptions use net assets and outstanding supply with virtual assets/shares for rounding protection. Shares have 12 decimals and test USDC has six.
3. The allocator moves idle USDC into the vault’s own HyperCore perp account through Circle’s deposit wallet. Confirm the observed credit. Anyone can sync an eligible perpetual market. The contract reads the trader’s signed position, scales it to the vault’s funded Core equity and submits an IOC limit order through CoreWriter. The target gross exposure is scaled down when the trader exceeds 1x. Venue minimums, latency, available collateral and partial fills affect tracking.
4. Redeem against available EVM cash, or queue shares. Queued shares stay exposed to vault P&L until settlement and can be cancelled. If available cash cannot cover the queue, mirror targets change to zero. Once positions are flat, return withdrawable USDC to Core spot and then to the vault on HyperEVM. Confirm each credit before the next leg. Core-to-EVM transfers require test HYPE in the vault’s Core spot account for gas. Anyone can select **Settle next exit** to set aside the payout for its holder. The holder selects **Claim settled USDC** to receive it in their wallet.

NAV includes EVM USDC, Core spot USDC and signed default-perp account equity. Deposits and payouts pause while a cross-layer transfer is awaiting its destination balance. The contract does not let the allocator edit NAV, select a payout address or pass arbitrary orders. This build targets the default USDC perpetual market on testnet. A mainnet trader’s positions are separate from their testnet account.

### Running a mirror keeper

Market changes need a transaction. The browser exposes manual sync and settlement, and a local keeper can follow an active vault. From the repository root:

```sh
npm ci --include=dev --prefix contracts
node contracts/keeper-testnet.mjs TRADER_ADDRESS
node contracts/keeper-testnet.mjs TRADER_ADDRESS --watch --execute
```

The first command using the keeper only inspects executable actions. For signed operation set `PAIRFORM_TESTNET_KEEPER_KEY` in the keeper process environment using a dedicated wallet with test HYPE. The keeper verifies chain 998 and the shared factory, observes both accounts, and waits for each receipt. It cannot allocate deposits. It may service a queue or a confirmed bridge movement. Running the website alone does not keep an operator online.

### Verifying the protocol

```sh
npm run build --prefix contracts
npm test --prefix contracts
node contracts/probe-testnet.mjs
```

Local EVM tests exercise collateral transfers, pricing, Core action encoding and delayed settlement using controlled test doubles. The live probe uses chain 998’s read-only RPC to simulate factory installation, vault creation for a recent trader, and reads from the actual margin and position precompiles. Persistent deployments, fills and payouts require signed transactions funded with test assets.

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

Paste another wallet’s full address into search to fetch its public profile. Save profiles to the watchlist, compare two traders, or choose **Open testnet vault** from a profile. The snapshot, watchlist and saved profiles use browser storage. The bundled profiles remain available when Hyperliquid is unreachable. An address outside the directory needs a connection for its first lookup.

The ticker and Markets view share a 20-second Hyperliquid perpetuals feed. Chain activity samples the latest HyperEVM mainnet block every six seconds. Both feeds pause in background tabs and back off on errors. Search across markets, trader addresses, and workspace pages using Ctrl+K or Cmd+K.

## Earlier reference tokens

**Reference contracts** groups confirmed Pairform contracts by their referenced trader wallet across HyperEVM mainnet and testnet. Search by trader address, contract address, token name or symbol. Each row opens the contract in its network explorer. Multiple issuers can independently reference the same trader.

The directory reads public ERC-20 mint logs from the original studio launch blocks. It checks the creation transaction against the exact Pairform template and constructor data, and checks the receipt for a successful deployment at the emitting address. It includes earlier releases with a nonzero trader reference. The page shows its block coverage on each network and checks for new contracts while open. A deployment becomes eligible two blocks after inclusion.

The static app ships a verified snapshot. An hourly GitHub Actions job publishes a newer JSON checkpoint to the data-only `token-directory-cache` branch. The browser can continue from the bundled snapshot if the shared copy is unavailable. No database, wallet signature or production environment variable is needed to read the directory.

Open **Reference token studio** and enter a trader wallet. These earlier fixed-supply tokens record an address as metadata and have no share of vault assets. Choose a name, symbol and fixed supply. Pairform checks the address against a public trader profile before showing the testnet review. Approve deployment in MetaMask on HyperEVM testnet (chain 998), using test HYPE for gas. The ERC-20 uses 18 decimals and has no post-deployment mint function.

Once the test confirms, select **Launch on mainnet** in **My tokens**, or paste the testnet deployment transaction hash in **Reference token studio → Launch on mainnet**. The issuing wallet can use a hash from an earlier release or a different browser. Pairform reads the transaction and receipt from testnet, verifies the deploying account and Pairform contract template, and recovers the original constructor settings. Review the network, supply, recipient, and fee before approving the new contract on HyperEVM mainnet (chain 999) in MetaMask. Mainnet gas is paid in real HYPE. The new contract issues the original full supply to the deploying wallet. Testnet balances and transfers stay on testnet.

**My tokens** stores each submission in the issuing account’s history in this browser. It tracks receipts on the submission network and links mainnet launches to their test transactions. Entries created before network labels were introduced are treated as testnet deployments. Earlier confirmed tests without a linked wallet remain eligible for mainnet verification. **View trader profile** opens a linked wallet directly from the token history. [HyperEVM network details](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/hyperevm)

Select **Add to MetaMask** beside a confirmed token in **My tokens**. Approve the network switch if prompted, then confirm the token import to see your balance in MetaMask on that HyperEVM network. Importing a token is free.

The contract source is in `contracts/PairformToken.sol`. To rebuild the bundled encoder and creation bytecode, run the following commands from the repository root.

```sh
npm ci --include=dev --prefix contracts
npm run build --prefix contracts
npm test --prefix contracts
node --test tests/wallet.test.mjs tests/terminal.test.mjs tests/traders.test.mjs tests/token-index.test.mjs
```
