// Each pass uses public registry and position data. Only --execute enables testnet transactions.
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {runInNewContext} from "node:vm";
import {setTimeout as sleep} from "node:timers/promises";
import {Contract, FetchRequest, JsonRpcProvider, Wallet, ZeroAddress, formatEther, getAddress, isAddress} from "ethers";

const chainId = 998;
const protocol = runInNewContext(
  readFileSync(new URL("../dist/vault-protocol.js", import.meta.url), "utf8") + ";PairformProtocol",
  {TextEncoder, TextDecoder, Uint8Array}
);
const readOnlyCaller = "0x0000000000000000000000000000000000000001";
const maxTransactions = 24;
const normalSkips = new Set(["OrderPending", "PositionAligned", "UnsupportedPrecision", "BookOutsidePriceLimit",
  "InsufficientIdleCash", "QueueEmpty", "TransferPending", "NoExitRequested", "NoReturnableCash",
  "ReturnNotRetryable", "ReturnAlreadyDebited", "AlreadyArrived", "NotArrived", "TradingNotSettled"]);

class SignerUnavailable extends Error {}

function expectedRevert(vault, error) {
  if (error.code !== "CALL_EXCEPTION") return false;
  const data = error.data || error.info?.error?.data;
  try { return normalSkips.has(vault.interface.parseError(data)?.name); }
  catch { return false; }
}

async function info(body) {
  const response = await fetch("https://api.hyperliquid-testnet.xyz/info", {
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body),
    signal:AbortSignal.timeout(15000)
  });
  if (!response.ok) throw Error("Testnet portfolio feed returned HTTP " + response.status);
  return response.json();
}

function marketMap([meta, contexts]) {
  if (!Array.isArray(meta.universe) || contexts.length !== meta.universe.length) throw Error("Incomplete market feed");
  const markets = new Map();
  for (const [id, market] of meta.universe.entries()) {
    if (!market.isDelisted) markets.set(market.name, {id, decimals:market.szDecimals, mark:Number(contexts[id].markPx)});
  }
  return markets;
}

async function serviceVault(vault, address, trader, markets, getInfo, attempt, epoch) {
  const movement = await vault.movement();
  if (movement !== 0n) {
    if (await vault.movementArrived()) await attempt("confirmMovement");
    else if (movement === 2n || movement === 3n) await attempt("retryReturn");
    return;
  }
  if (await vault.head() < await vault.exitCount() && await attempt("settleNext")) return;
  const [equity, gross] = await vault.margin(address);
  if (await vault.exitNeedsCollateral() && gross === 0n && await attempt("recall")) return;
  if (equity <= 0n && gross === 0n) return;

  // Include the vault's positions so a market the trader exited can be closed.
  const accounts = await Promise.all([address, trader].map(user => getInfo({type:"clearinghouseState", user})));
  const open = [...new Set(accounts.flatMap(account => account.assetPositions.map(entry => entry.position.coin)))];
  const available = await markets();
  let submitted = 0;
  for (let n = 0; n < open.length && submitted < 3; ++n) {
    const market = available.get(open[(n + epoch) % open.length]);
    if (!market) continue;
    const [held, target] = await Promise.all([vault.position(address, market.id), vault.targetPosition(market.id)]);
    if (held === target) continue;
    // Cross through flat, as syncMarket does. The venue can close dust positions.
    const closing = held !== 0n && (target === 0n || (held > 0n) !== (target > 0n));
    const notional = Math.abs(Number(target - held)) * market.mark / 10 ** market.decimals;
    if (!closing && !(notional >= 10)) continue;
    if (await attempt("syncMarket", [market.id])) submitted++;
  }
}

// Adapters are explicit so tests exercise discovery and submission without a live signer.
export async function runPass({provider, factory, vaultAt, signer, onlyTrader, getInfo=info,
  epoch=Math.floor(Date.now()/300000), log=console.log}) {
  if (BigInt(await provider.send("eth_chainId", [])) !== BigInt(chainId)) throw Error("Keeper requires HyperEVM testnet (998)");
  if (signer) {
    const balance = await provider.getBalance(signer.address);
    log("Keeper gas wallet", signer.address, formatEther(balance), "test HYPE");
  }
  const code = await provider.getCode(protocol.factoryAddress);
  if (code === "0x") { log("Standing by for the shared testnet factory", protocol.factoryAddress); return; }
  if (protocol.keccak256(code) !== protocol.runtimeHash) throw Error("Unexpected testnet factory bytecode");
  const selected = onlyTrader ? await factory.vaultFor(onlyTrader) : null;
  if (selected === ZeroAddress) { log("Standing by for trader", onlyTrader); return; }
  const count = selected ? 1 : Number(await factory.count());
  if (!Number.isSafeInteger(count)) throw Error("Invalid factory count");
  if (!count) { log("Factory ready. Waiting for its first vault."); return; }
  if (signer) {
    const [pending, latest] = await Promise.all(["pending","latest"].map(tag => provider.getTransactionCount(signer.address, tag)));
    if (pending > latest) { log("Waiting for the keeper's previous transaction."); return; }
  }
  let marketData;
  const markets = () => marketData ??= getInfo({type:"metaAndAssetCtxs"}).then(marketMap);
  let actions = 0, visited = 0, failures = 0;
  for (let i = 0; i < count && actions < maxTransactions; ++i) {
    const index = (epoch + i) % count;
    try {
      const address = selected || await factory.vaults(index);
      const vault = vaultAt(address);
      const trader = await vault.trader();
      if (getAddress(await factory.vaultFor(trader)) !== getAddress(address)) throw Error("Unregistered trader/vault pair");
      visited++;
      async function attempt(name, args=[]) {
        if (actions >= maxTransactions) return false;
        const method = vault[name];
        try { await method.staticCall(...args, {from:signer?.address || readOnlyCaller}); }
        catch (error) { if (expectedRevert(vault, error)) return false; throw error; }
        ++actions;
        if (!signer) { log("Available", address, name, ...args); return true; }
        if (await provider.getBalance(signer.address) === 0n) {
          throw new SignerUnavailable("Fund the keeper gas wallet " + signer.address + " with test HYPE on chain 998.");
        }
        try {
          const tx = await method(...args, {chainId});
          log("Submitted", address, name, ...args, tx.hash);
          const receipt = await tx.wait(1, 60000);
          if (receipt?.status !== 1) throw Error("Receipt did not confirm execution.");
          log("Confirmed", tx.hash);
        } catch (error) {
          if (expectedRevert(vault, error)) return false;
          // Stop this signer pass after any ambiguous submission. The next scan checks its pending nonce.
          throw new SignerUnavailable(name + " on " + address + ": " + (error.shortMessage || error.message));
        }
        return true;
      }
      await serviceVault(vault, address, trader, markets, getInfo, attempt, epoch);
    } catch (error) {
      if (error instanceof SignerUnavailable) throw error;
      failures++;
      log("Vault index", index, error.shortMessage || error.message);
    }
  }
  log("Scanned", visited, "of", count, "vaults;", actions, signer ? "transaction attempts." : "actions available.");
  if (failures) throw Error(failures + " vault checks failed. Other eligible vaults were processed.");
}

async function main() {
  const [scope, ...flags] = process.argv.slice(2);
  if (!(scope === "--all" || isAddress(scope)) || flags.some(f => !["--watch","--execute"].includes(f))) {
    throw Error("Usage: node contracts/keeper-testnet.mjs --all|TRADER_ADDRESS [--watch] [--execute]");
  }
  const endpoint = new FetchRequest("https://rpc.hyperliquid-testnet.xyz/evm");
  endpoint.timeout = 15000;
  const provider = new JsonRpcProvider(endpoint, chainId, {batchMaxCount:1});
  try {
    let signer;
    if (flags.includes("--execute")) {
      if (!process.env.PAIRFORM_TESTNET_KEEPER_KEY) throw Error("Set PAIRFORM_TESTNET_KEEPER_KEY in the keeper environment.");
      signer = new Wallet(process.env.PAIRFORM_TESTNET_KEEPER_KEY, provider);
      if (process.env.PAIRFORM_TESTNET_KEEPER_ADDRESS && signer.address !== getAddress(process.env.PAIRFORM_TESTNET_KEEPER_ADDRESS)) {
        throw Error("Configured signer differs from the published keeper gas address.");
      }
    }
    const factory = new Contract(protocol.factoryAddress, protocol.factory.fragments.map(f=>f.format("full")), provider);
    const abi = protocol.vault.fragments.map(f=>f.format("full"));
    const vaultAt = address => new Contract(address, abi, signer || provider);
    const watch = flags.includes("--watch");
    do {
      try { await runPass({provider, factory, vaultAt, signer, onlyTrader:scope === "--all" ? null : scope}); }
      catch (error) { if (!watch) throw error; console.error(error.shortMessage || error.message); }
      if (watch) await sleep(30000);
    } while (watch);
  } finally { provider.destroy(); }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch(error => { console.error(error.shortMessage || error.message); process.exitCode=1; });
}
