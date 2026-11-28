(() => {
  "use strict";
  // Blocks immediately before the original testnet and mainnet token studios went live.
  const starts = {"0x3e6":70827263, "0x3e7":52471944};
  const mintTopic = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  const zeroTopic = "0x" + "0".repeat(64);
  const zeroAddress = "0x" + "0".repeat(40);
  const address = value => typeof value === "string" && /^0x[0-9a-f]{40}$/.test(value) && value !== zeroAddress;
  const hash = value => typeof value === "string" && /^0x[0-9a-f]{64}$/.test(value);
  const hex = n => "0x" + n.toString(16);
  const whole = 10n ** 18n;

  function validIndex(index, chain) {
    if (!index || index.chain !== chain || !Object.hasOwn(starts, chain) || !Number.isSafeInteger(index.through) ||
        index.through < starts[chain] || !Array.isArray(index.tokens)) return false;
    const contracts = new Set();
    return index.tokens.every(t => {
      if (!t || !address(t.contract) || contracts.has(t.contract) || !address(t.trader) || !hash(t.tx) ||
          !Number.isSafeInteger(t.block) || t.block <= starts[chain] || t.block > index.through ||
          typeof t.name !== "string" || !t.name.trim() || new TextEncoder().encode(t.name).length > 48 ||
          typeof t.symbol !== "string" || !/^[A-Z][A-Z0-9]{0,7}$/.test(t.symbol)) return false;
      contracts.add(t.contract);
      return true;
    });
  }
  function candidate(log) {
    if (!log || log.removed || !address(log.address) || !hash(log.transactionHash) || !hash(log.blockHash) ||
        log.topics?.length !== 3 || log.topics[0] !== mintTopic || log.topics[1] !== zeroTopic ||
        !/^0x0{24}[0-9a-f]{40}$/.test(log.topics[2]) || !/^0x[0-9a-f]{64}$/.test(log.data)) return false;
    const amount = BigInt(log.data);
    return amount > 0n && amount % whole === 0n && amount / whole <= 1000000000000n;
  }
  async function deployment(log, read, encoder) {
    const tx = await read("eth_getTransactionByHash", [log.transactionHash]);
    if (!tx || tx.hash !== log.transactionHash || tx.blockHash !== log.blockHash || tx.blockNumber !== log.blockNumber)
      throw Error("The node has not returned a matching confirmed transaction.");
    if (tx.to !== null || tx.from !== "0x" + log.topics[2].slice(-40)) return null;
    let token;
    try {
      const decoded = encoder.decodeDeployment(tx.input);
      token = window.PairformStudio.validate(decoded);
      if (token.name !== decoded.name || token.symbol !== decoded.symbol) return null;
    } catch { return null; }
    const trader = token.reference.toLowerCase();
    if (!address(trader) || BigInt(token.supply) * whole !== BigInt(log.data)) return null;
    const receipt = await read("eth_getTransactionReceipt", [tx.hash]);
    if (!receipt || receipt.transactionHash !== tx.hash || receipt.blockHash !== tx.blockHash)
      throw Error("The node has not returned a matching transaction receipt.");
    if (receipt.status !== "0x1" || receipt.contractAddress !== log.address) return null;
    return {trader, contract:log.address, tx:tx.hash, block:Number(log.blockNumber), name:token.name, symbol:token.symbol};
  }

  // Advance only after every candidate in the range has been checked.
  async function scan(index, read, encoder, {onRange = () => {}, active = () => true} = {}) {
    if (!validIndex(index, index.chain)) throw Error("Invalid directory checkpoint.");
    const head = await read("eth_blockNumber", []);
    if (typeof head !== "string" || !/^0x[0-9a-f]+$/i.test(head)) throw Error("Invalid chain height.");
    const target = Number(head) - 2;
    const checked = new Set(index.tokens.map(t => t.contract));
    let size = 500;
    while (index.through < target && active()) {
      const from = index.through + 1, to = Math.min(target, from + size - 1);
      let logs;
      try {
        logs = await read("eth_getLogs", [{fromBlock:hex(from), toBlock:hex(to), topics:[mintTopic, zeroTopic]}]);
      } catch (error) {
        if ((size > 1 && /range|too many (results|logs)|response size/i.test(error.message)) ||
            (size > 50 && /rate limit|HTTP 429/i.test(error.message))) {
          size = Math.max(1, Math.floor(size / 2));
          continue;
        }
        throw error;
      }
      if (!Array.isArray(logs)) throw Error("Mint events are unavailable.");
      const additions = [];
      for (const log of logs) {
        if (!active()) return index;
        if (!candidate(log) || checked.has(log.address)) continue;
        const block = Number(log.blockNumber);
        if (!Number.isSafeInteger(block) || block < from || block > to) throw Error("Unexpected log block.");
        const token = await deployment(log, read, encoder);
        checked.add(log.address);
        if (token) additions.push(token);
      }
      index = {...index, through:to, tokens:[...index.tokens, ...additions]};
      onRange(index, target);
    }
    return index;
  }
  const nextRead = new Map();
  async function request(url, method, params) {
    const slot = Math.max(Date.now(), nextRead.get(url) || 0);
    nextRead.set(url, slot + 900);
    if (slot > Date.now()) await new Promise(resolve => setTimeout(resolve, slot - Date.now()));
    const response = await fetch(url, {method:"POST", credentials:"omit", signal:AbortSignal.timeout(18000),
      headers:{"Content-Type":"application/json"}, body:JSON.stringify({jsonrpc:"2.0", id:1, method, params})});
    if (response.status === 429) nextRead.set(url, Date.now()+60000);
    if (!response.ok) throw Error("HyperEVM RPC returned HTTP " + response.status);
    const payload = await response.json();
    if (payload.error) {
      if (/rate limit/i.test(payload.error.message)) nextRead.set(url, Date.now()+60000);
      throw Error(payload.error.message);
    }
    return payload.result;
  }
  let archiveRetryAt = 0;
  async function rpc(chain, method, params) {
    const official = window.PairformStudio.networkFor(chain).rpc;
    if (chain === "0x3e7" && Date.now() >= archiveRetryAt) {
      try { return await request("https://rpc.hypurrscan.io",method,params); }
      catch (error) {
        if (/range|too many (results|logs)|response size/i.test(error.message)) throw error;
        archiveRetryAt = Date.now() + 60000;
      }
    }
    return request(official,method,params);
  }
  window.PairformIndex = {starts, validIndex, scan, rpc};
})();
