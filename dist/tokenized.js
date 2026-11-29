(() => {
  "use strict";
  const shared = "https://raw.githubusercontent.com/usamar98/Pairform-dapp/token-directory-cache/token-directory.json";
  const chains = ["0x3e7", "0x3e6"];
  const labels = {"0x3e7":"Mainnet", "0x3e6":"Testnet"};
  const pageSize = 10;

  function groups(indexes, network, query) {
    const wallets = new Map(), q = query.trim().toLowerCase();
    for (const chain of chains) {
      if (network !== "all" && chain !== network) continue;
      for (const token of [...(indexes[chain]?.tokens || [])].sort((a,b) => b.block-a.block)) {
        if (q && ![token.trader, token.contract, token.name, token.symbol].some(v => v.toLowerCase().includes(q))) continue;
        if (!wallets.has(token.trader)) wallets.set(token.trader, []);
        wallets.get(token.trader).push({...token, chain});
      }
    }
    return [...wallets.entries()].sort(([a],[b]) => a.localeCompare(b));
  }

  function init(esc) {
    const $ = id => document.getElementById(id);
    const api = window.PairformIndex, studio = window.PairformStudio;
    const indexes = {}, statuses = {};
    let page = 1, running = false, timer, lastCheck = 0, lastCheckpoint = 0;
    const active = () => !$("tokenized-view").hidden && !$("dashboard").hidden && !document.hidden;
    const short = value => value.slice(0,8) + "…" + value.slice(-6);
    function render() {
      const network = $("tokenized-network").value, query = $("tokenized-query").value;
      const matches = groups(indexes, network, query);
      const totalPages = Math.max(1, Math.ceil(matches.length / pageSize));
      page = Math.min(page, totalPages);
      const visible = matches.slice((page-1)*pageSize, page*pageSize);
      $("tokenized-rows").innerHTML = visible.map(([trader, tokens]) => tokens.map((token,i) => {
        const traderCell = i === 0 ? `<td rowspan="${tokens.length}"><button class="row-name" data-lookup="${trader}" title="${trader}"><span><strong>Wallet ${trader.slice(2,8).toUpperCase()}</strong><small>${short(trader)}</small></span></button></td>` : "";
        const url = studio.contractUrl(token.chain, token.contract);
        return `<tr>${traderCell}<td><strong>${esc(token.name)}</strong><small class="sub-cell">${esc(token.symbol)}</small></td><td>${labels[token.chain]}</td><td><a class="inline-link" href="${url}" target="_blank" rel="noopener noreferrer" title="${token.contract}" aria-label="Open ${esc(token.symbol)} contract on ${labels[token.chain]}: ${token.contract}">${short(token.contract)} ↗</a></td></tr>`;
      }).join("")).join("");
      const selected = chains.filter(chain => network === "all" || network === chain);
      $("tokenized-status").textContent = selected.map(chain => {
        const height = indexes[chain]?.through;
        return labels[chain] + (height !== undefined ? " through block " + height.toLocaleString("en-US") : "") +
          (statuses[chain] ? " · " + statuses[chain] : "");
      }).join("  /  ");
      $("tokenized-empty").hidden = matches.length > 0;
      const hasData = selected.every(chain => indexes[chain]?.through > api.starts[chain]);
      $("tokenized-empty").textContent = query.trim() && hasData ? "No matching traders or contracts in the indexed blocks." :
        running ? "Checking for confirmed trader-linked contracts…" :
        hasData ? "No trader-linked reference contracts found through the blocks shown." : "Directory unavailable. Refresh to try again.";
      const contracts = matches.reduce((n,[,tokens]) => n + tokens.length, 0);
      $("tokenized-count").textContent = matches.length+" trader"+(matches.length===1?"":"s")+" · "+contracts+" contract"+(contracts===1?"":"s");
      $("tokenized-back").hidden = page === 1;
      $("tokenized-next").hidden = page === totalPages;
      $("tokenized-refresh").disabled = running;
    }
    function accept(chain, index) {
      if (api.validIndex(index, chain) && (!indexes[chain] || index.through > indexes[chain].through)) indexes[chain] = index;
    }
    async function loadCheckpoint(url, timeout) {
      try {
        const response = await fetch(url, {credentials:"omit", signal:AbortSignal.timeout(timeout)});
        if (!response.ok) return;
        const data = await response.json();
        for (const chain of chains) accept(chain, data[chain]);
        if (active()) render();
      } catch { /* A finalized range can also be read directly from HyperEVM. */ }
    }
    async function update(chain, encoder) {
      const start = indexes[chain] || {chain, through:api.starts[chain], tokens:[]};
      const deadline = Date.now() + 60000;
      statuses[chain] = "Checking chain";
      try {
        const result = await api.scan(start, (method,params) => api.rpc(chain,method,params), encoder, {
          active:() => active() && Date.now() < deadline, onRange(index) { accept(chain,index); if (active()) render(); }
        });
        accept(chain, result);
        statuses[chain] = Date.now() >= deadline ? "Catching up" : "";
      } catch { statuses[chain] = "Update unavailable"; }
    }
    async function refresh(checkShared = false) {
      if (running || !active()) return;
      running = true;
      try {
        for (const chain of chains) statuses[chain] = "Checking chain";
        render();
        if (checkShared || Date.now() - lastCheckpoint >= 300000) {
          lastCheckpoint = Date.now();
          await Promise.all([loadCheckpoint("token-directory.json",5000), loadCheckpoint(shared,5000)]);
        }
        if (!active()) return;
        const encoder = await studio.loadContract();
        await Promise.all(chains.map(chain => update(chain,encoder)));
        if (active()) lastCheck = Date.now();
      } catch {
        for (const chain of chains) statuses[chain] = "Update unavailable";
      } finally {
        running = false;
        if (active()) render();
        schedule();
      }
    }
    function schedule() {
      clearTimeout(timer);
      if (active()) timer = setTimeout(refresh,60000);
    }
    function show() {
      clearTimeout(timer);
      if (!active()) return;
      render();
      if (Date.now() - lastCheck >= 60000) refresh();
      else schedule();
    }
    $("tokenized-query").oninput = $("tokenized-network").onchange = () => { page=1; render(); };
    $("tokenized-refresh").onclick = () => refresh(true);
    $("tokenized-back").onclick = () => { page--; render(); };
    $("tokenized-next").onclick = () => { page++; render(); };
    document.addEventListener("visibilitychange",show);
    window.addEventListener("pairform:close",() => clearTimeout(timer));
    function filterTrader(trader) {
      $("tokenized-query").value = trader;
      $("tokenized-network").value = "all";
      page = 1;
      render();
    }
    return {show, filterTrader};
  }
  window.PairformTokenized = {groups, init};
})();
