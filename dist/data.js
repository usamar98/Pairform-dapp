(() => {
  "use strict";
  const info = "https://api.hyperliquid.xyz/info";
  const feed = "https://stats-data.hyperliquid.xyz/Mainnet/leaderboard";
  const periods = ["day", "week", "month"];
  const validId = value => typeof value === "string" && /^0x[a-f0-9]{40}$/i.test(value);
  const finite = value => (typeof value === "string" && value.trim() !== "" || typeof value === "number") && Number.isFinite(Number(value));
  const nameFor = id => "Wallet " + id.slice(2, 8).toUpperCase();

  function validTrader(row) {
    return row && validId(row.id) && row.id === row.id.toLowerCase() && row.name === nameFor(row.id) && Number.isFinite(row.volume) && row.volume >= 0 &&
      Number.isFinite(row.asOf) && periods.every(period => {
        const points = row.history?.[period];
        return Array.isArray(points) && points.length > 0 && points.every((p, i) =>
          Array.isArray(p) && p.length === 3 && p.every(Number.isFinite) && (!i || p[0] > points[i-1][0]));
      }) && row.equity === row.history.month.at(-1)[1];
  }
  function validate(snapshot) {
    return snapshot && Number.isFinite(snapshot.asOf) && Array.isArray(snapshot.traders) &&
      snapshot.traders.length > 0 && snapshot.traders.length <= 24 && snapshot.traders.every(validTrader) &&
      new Set(snapshot.traders.map(t => t.id)).size === snapshot.traders.length;
  }
  function read(key, fallback) {
    try { return JSON.parse(localStorage.getItem("vaultscope." + key)) ?? fallback; }
    catch { return fallback; }
  }
  function write(key, value) {
    try { localStorage.setItem("vaultscope." + key, JSON.stringify(value)); return true; }
    catch { return false; }
  }
  function change(trader, period = "month") {
    const points = trader.history[period];
    return points.at(-1)[2] - points[0][2];
  }
  function fromPortfolio(address, payload, asOf = Date.now(), allowInactive = false) {
    const windows = new Map(payload);
    const history = {};
    for (const period of periods) {
      const record = windows.get(period);
      if (!Array.isArray(record?.accountValueHistory) || !Array.isArray(record.pnlHistory))
        throw Error("No portfolio history is available for this wallet.");
      const pnl = new Map(record.pnlHistory.filter(([time]) => finite(time)).map(([time, value]) => [Number(time), value]));
      const aligned = new Map();
      for (const [time, equity] of record.accountValueHistory) {
        if (finite(time) && finite(equity) && finite(pnl.get(Number(time)))) aligned.set(Number(time), [Number(time), Number(equity), Number(pnl.get(Number(time)))]);
      }
      history[period] = [...aligned.values()].sort((a,b) => a[0] - b[0]);
      if (!history[period].length) throw Error("This wallet has insufficient portfolio history.");
    }
    const id = address.toLowerCase(), volume = windows.get("month").vlm;
    if (!finite(volume)) throw Error("The monthly volume is unavailable.");
    const row = {id, name:nameFor(id), asOf, equity:history.month.at(-1)[1], volume:Number(volume), history};
    if (!validTrader(row)) throw Error("The portfolio response is incomplete.");
    if (!allowInactive && row.volume === 0 && !history.month.some(p => p[1] !== 0 || p[2] !== 0))
      throw Error("No recent Hyperliquid portfolio activity was found for this wallet.");
    return row;
  }
  async function loadTrader(id, {signal, allowInactive=false} = {}) {
    if (!validId(id)) throw Error("Enter a full 0x wallet address.");
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 18000);
    const cancel=()=>controller.abort();
    if(signal?.aborted)cancel();
    signal?.addEventListener("abort",cancel,{once:true});
    try {
      const response = await fetch(info, {method:"POST", credentials:"omit", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({type:"portfolio", user:id.toLowerCase()}), signal:controller.signal});
      if (!response.ok) throw Error("Hyperliquid could not supply this portfolio. Try again.");
      return fromPortfolio(id, await response.json(), Date.now(), allowInactive);
    } catch (error) {
      if (error.name === "AbortError" || error instanceof TypeError)
        throw Error("Hyperliquid is unreachable. Try this wallet again in a moment.");
      throw error;
    } finally { clearTimeout(timer);signal?.removeEventListener("abort",cancel); }
  }
  async function portfolios(ids, {signal,onProgress=()=>{},allowInactive=false}={}) {
    const rows=new Map(),errors=new Map();
    let index=0,done=0;
    async function worker() {
      while (!signal?.aborted && index<ids.length) {
        const id=ids[index++].toLowerCase();
        try{rows.set(id,await loadTrader(id,{signal,allowInactive}));}
        catch(error){errors.set(id,error);}
        if(!signal?.aborted)onProgress(++done,ids.length);
      }
    }
    await Promise.all(Array.from({length:Math.min(3, ids.length)}, worker));
    return {rows,errors};
  }
  async function refresh(ids, onProgress = () => {}) {
    const {rows,errors}=await portfolios(ids,{onProgress,allowInactive:true});
    if(errors.size)throw errors.values().next().value;
    const snapshot = {asOf:Date.now(), traders:ids.map(id=>rows.get(id.toLowerCase()))};
    if (!validate(snapshot)) throw Error("Incomplete trader snapshot.");
    return snapshot;
  }
  window.TraderData = {validate, validTrader, read, write, change, loadTrader, fromPortfolio, portfolios, refresh, validId, feed, info};
})();
