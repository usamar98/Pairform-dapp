# Imprint trader vaults

Imprint lets holders pool test USDC in independently issued HyperEVM vaults. Each trader has one vault in the shared factory on chain 998. Deposits issue transferable shares and redemptions pay from the vault’s assets. The trader supplies a public trading signal and has no access to deposited funds. The app reads public chain state and serves from `dist/` without a database.

## Project token launch

The **Imprint token** page at `/#project-token` tracks the planned launch on Elysium mainnet (chain 99901) through Montra. Its status is “Awaiting launch” until the operator publishes the confirmed market. The vault factory, collateral, shares and keeper use HyperEVM testnet (chain 998).

Open the [Montra launch form](https://montraxyz.com/launch) with the intended creator wallet. Use **Imprint** for the name, [the transparent orange Imprint logo](dist/imprint-logo.png) for the image and `https://pairform-dapp.vercel.app/` for the website. The draft description reads “Imprint is a trader research and vault app. Its project token is planned for Elysium mainnet. Its trader vaults use test USDC on HyperEVM testnet.” Choose the ticker, supply, quote asset, trading fee, fee recipients, anti-snipe settings and any first buy during the creator's review. Montra puts the supply into its public pool and fixes the metadata at launch. [Montra launch mechanics](https://montraxyz.com/docs/launching)

After signing on Elysium, run `node contracts/verify-project-launch.mjs ELYSIUM_TRANSACTION_HASH EXPECTED_CREATOR_ADDRESS` from the repo root with the existing contract dependencies installed. The command reads the receipt, resolves the factory from Montra's registry and checks its launch event, creator and token identity. Review its JSON output, replace `dist/project-token.json` with that record and publish it to show the official contract, market and receipt. The verification command only reads public state.

## Testnet vaults

Open **Terminal**. The first user can install the common factory through MetaMask. All browsers derive its address from the same CREATE2 deployment proxy, salt and constructor data. The interface verifies the proxy before installation and verifies the factory bytecode before preparing vault actions. The factory accepts the exact compiled Pairform vault creation code, once per active HyperCore testnet trader.

1. Choose a wallet from **Recent traders** or enter a testnet address. Review creation and confirm in MetaMask. The creator becomes the allocator.
2. Approve an amount of chain-998 USDC, then deposit. The opening rate is one share per USDC. Subsequent deposits and redemptions use net assets and outstanding supply with virtual assets/shares for rounding protection. Shares have 12 decimals and test USDC has six.
3. The creator enters at least 10 available test USDC and selects **Fund trading account**. This moves the amount into the vault’s HyperCore perp account through Circle’s deposit wallet. The hosted keeper confirms the credit and checks for trader position changes even with the app closed. The contract scales the trader’s signed position to the vault’s Core equity and submits an IOC limit order through CoreWriter. The target gross exposure is scaled down when the trader exceeds 1x. Venue minimums, latency, available collateral and partial fills affect tracking.
4. Redeem against available EVM cash, or queue shares. Queued shares stay exposed to vault P&L until settlement and can be cancelled. If available cash cannot cover the queue, mirror targets change to zero. Once positions are flat, return withdrawable USDC to Core spot and then to the vault on HyperEVM. Confirm each credit before the next leg. Core-to-EVM transfers require test HYPE in the vault’s Core spot account for gas. Anyone can select **Settle next exit** to set aside the payout for its holder. The holder selects **Claim settled USDC** to receive it in their wallet.

NAV includes EVM USDC, Core spot USDC and signed default-perp account equity. Deposits and payouts pause while a cross-layer transfer is awaiting its destination balance. The contract does not let the allocator edit NAV, select a payout address or pass arbitrary orders. This build targets the default USDC perpetual market on testnet. A mainnet trader’s positions are separate from their testnet account.

### Terminal and Vault tokens

**Terminal** has a searchable vault list, share backing over 1, 7 and 30 days, and the selected vault’s latest HyperCore perpetual fills. The fill feed refreshes every 20 seconds while the page is visible. A terminal link includes the trader address so another user can open the same vault. **Vault tokens** separates vaults with outstanding shares from vaults awaiting funding, including fully redeemed vaults. Rows rank by cumulative deposited USDC. The backing total reflects current net assets.

The read-only analytics workflow targets 15-minute intervals. It replays confirmed deposit and ERC-20 transfer logs, reconciles balances against total supply, and records NAV per outstanding share at the same block. Holder counts cover nonzero share balances outside the vault escrow. The 24-hour return compares the current share value with an observation within 30 minutes of the previous day’s value. Missing observations and unsettled transfers appear as gaps. The public history is published on the `vault-analytics-cache` branch. The browser independently verifies the live registry before displaying or transacting with its vaults.

### Automatic testnet mirroring

The hosted keeper discovers new vaults from the verified factory on chain 998. GitHub Actions schedules a scan every five minutes and may delay runs. The keeper checks markets held by either account so it can also close positions the trader has exited. Each order is a sampled adjustment to the current position. A trade that opens and closes between scans can be missed. Run times and transaction hashes appear in the [keeper history](https://github.com/usamar98/Pairform-dapp/actions/workflows/testnet-vault-keeper.yml).

The dedicated gas wallet is `0xe86dF8f650C069f8418ca9B67c7544Ab11F33e05`. Fund this address with **test HYPE on HyperEVM chain 998** before the first adjustment and replenish it as needed. The app shows its on-chain balance. Test USDC belongs in the vault. The signer lives in the main-only GitHub Actions environment `pairform-testnet-keeper` under `PAIRFORM_TESTNET_KEEPER_KEY`. The Vercel frontend reads public chain state.

Each run checks the chain, factory, registered trader/vault pair and pending signer nonce. It simulates calls before submitting, waits for receipts and rotates the scan order. A pass allows up to three market adjustments per vault and 24 transactions in total. The keeper also confirms transfers, retries eligible returns and processes queued exits. The creator controls the initial collateral allocation and holders claim their settled USDC. Use **Run workflow** for an on-demand scan. GitHub can pause scheduled workflows after 60 days of public repository inactivity. [GitHub scheduling behavior](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

For local inspection, run these commands from the repository root.

```sh
npm ci --include=dev --prefix contracts
node contracts/keeper-testnet.mjs --all
node contracts/keeper-testnet.mjs TRADER_ADDRESS --watch
```

Local scans are read-only by default. For a separately operated signer, set `PAIRFORM_TESTNET_KEEPER_KEY` in its local process environment and add `--execute`. The local `--watch` option repeats scans after 30 seconds.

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

Imprint discovers MetaMask through EIP-6963 or the injected provider. Account access opens the terminal. Refreshing the same tab checks current permission again. Exiting the session, revoking permission or disconnecting returns the visitor to the entry screen. The session marker contains no address.

The connection controls the interface of this static app. The bundled trader data is public. Serve the deployed site over HTTPS for use with the extension or the MetaMask mobile browser. The button uses the [official MetaMask fox](https://github.com/MetaMask/metamask-extension/blob/main/app/images/logo/metamask-fox.svg).

## Data and storage

**Trader performance** leads Overview with the highest and lowest trading P&L, the volume leader, and the percentage of profitable wallets on Hyperliquid’s public mainnet leaderboard. Choose 24 hours, 7 days or 30 days. A wallet counts once per period when it reports positive volume and a numeric P&L. A profitable wallet has P&L above zero. The three wallet cards open the corresponding trader profile. [Hyperliquid leaderboard](https://app.hyperliquid.xyz/leaderboard)

The top 10 table ranks those active wallets by dollar P&L for the selected period. It shows the wallet address, P&L, reported ROI and dollar volume. Select a wallet to open its profile. Equal P&L is ordered by wallet address.

A scheduled GitHub Action reads the leaderboard twice an hour and publishes a compact JSON summary on the `trader-performance-cache` branch. Overview checks for updates every five minutes while visible and displays the source file’s modification time in UTC. If the download fails, the browser keeps the newest snapshot it has from an earlier read or the app bundle.

Overview reads the connected wallet’s default mainnet perpetuals account every 20 seconds while the page is visible. It shows account equity, withdrawable funds, exposure, margin used and unrealized P&L. Expand **Open positions** to inspect the individual longs and shorts. The account refreshes when the connected address changes. [Hyperliquid perpetuals API](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint/perpetuals)

The same wallet’s native HYPE balances appear below its positions. Imprint reads HyperEVM mainnet and testnet independently every minute while Overview is visible.

The featured portfolio cards summarize 12 public wallets originally selected by monthly trading volume from positive-equity accounts on the Hyperliquid leaderboard. The directory opens with its last saved readings and checks each featured and saved portfolio on entry and every five minutes while visible. **Refresh data** starts an immediate check. The timestamp shows the oldest featured observation. When a wallet cannot be refreshed, Imprint keeps its last reading and marks it in the directory. [Hyperliquid leaderboard data](https://stats-data.hyperliquid.xyz/Mainnet/leaderboard) · [Portfolio API](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint)

Select a featured wallet to chart its account equity over a day, week or month. The profile and comparison views calculate dollar P&L from the first and last cumulative trading-profit observations for each period. Deposits and withdrawals can change account equity independently of trading P&L.

Paste another wallet’s full address into search to fetch its public profile. Save profiles to the watchlist, compare two traders, or choose **Open testnet vault** from a profile. The snapshot, watchlist and saved profiles use browser storage. The bundled profiles remain available when Hyperliquid is unreachable. An address outside the directory needs a connection for its first lookup.

Overview, the ticker and Markets share a 20-second Hyperliquid perpetuals feed. The market cards total reported 24-hour volume and dollar open interest across priced instruments, count advancing markets and identify the volume leader. Chain activity samples the latest HyperEVM mainnet block every six seconds and shows its transaction count, gas utilization and base fee. Both feeds pause in background tabs and back off on errors. Search across markets, trader addresses, and workspace pages using Ctrl+K or Cmd+K.

## Earlier reference tokens

**Reference contracts** groups confirmed Pairform contracts by their referenced trader wallet across HyperEVM mainnet and testnet. Search by trader address, contract address, token name or symbol. Each row opens the contract in its network explorer. Multiple issuers can independently reference the same trader.

The directory reads public ERC-20 mint logs from the original studio launch blocks. It checks the creation transaction against the exact Pairform template and constructor data, and checks the receipt for a successful deployment at the emitting address. It includes earlier releases with a nonzero trader reference. The page shows its block coverage on each network and checks for new contracts while open. A deployment becomes eligible two blocks after inclusion.

The static app ships a verified snapshot. An hourly GitHub Actions job publishes a newer JSON checkpoint to the data-only `token-directory-cache` branch. The browser can continue from the bundled snapshot if the shared copy is unavailable. No database, wallet signature or production environment variable is needed to read the directory.

Open **Reference token studio** and enter a trader wallet. These earlier fixed-supply tokens record an address as metadata and have no share of vault assets. Choose a name, symbol and fixed supply. Imprint checks the address against a public trader profile before showing the testnet review. Approve deployment in MetaMask on HyperEVM testnet (chain 998), using test HYPE for gas. The ERC-20 uses 18 decimals and has no post-deployment mint function.

Once the test confirms, select **Launch on mainnet** in **My tokens**, or paste the testnet deployment transaction hash in **Reference token studio → Launch on mainnet**. The issuing wallet can use a hash from an earlier release or a different browser. Imprint reads the transaction and receipt from testnet, verifies the deploying account and Pairform contract template, and recovers the original constructor settings. Review the network, supply, recipient, and fee before approving the new contract on HyperEVM mainnet (chain 999) in MetaMask. Mainnet gas is paid in real HYPE. The new contract issues the original full supply to the deploying wallet. Testnet balances and transfers stay on testnet.

**My tokens** stores each submission in the issuing account’s history in this browser. It tracks receipts on the submission network and links mainnet launches to their test transactions. Entries created before network labels were introduced are treated as testnet deployments. Earlier confirmed tests without a linked wallet remain eligible for mainnet verification. **View trader profile** opens a linked wallet directly from the token history. [HyperEVM network details](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/hyperevm)

For each confirmed token in **My tokens**, Imprint reads the connected wallet’s ERC-20 balance from the deployment network and checks it every minute while the page is visible. Select **Add to MetaMask** and approve the network switch if prompted to see that balance in MetaMask. Importing a token is free.

The contract source is in `contracts/PairformToken.sol`. To rebuild the bundled encoder and creation bytecode, run the following commands from the repository root.

```sh
npm ci --include=dev --prefix contracts
npm run build --prefix contracts
npm test --prefix contracts
node --test tests/wallet.test.mjs tests/terminal.test.mjs tests/traders.test.mjs tests/token-index.test.mjs tests/leaderboard.test.mjs
```
