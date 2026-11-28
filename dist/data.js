(() => {
  "use strict";
  const feed = "https://stats-data.hyperliquid.xyz/Mainnet/vaults";
  const info = "https://api.hyperliquid.xyz/info";
  const periods = {day: 1, week: 7, month: 30};
  const limit = 24;
  const validId = value => /^0x[a-f0-9]{40}$/i.test(value);
  const finite = value => value !== null && value !== "" && Number.isFinite(Number(value));

  function validate(snapshot) {
    if (!snapshot || !Number.isFinite(snapshot.asOf) || !Array.isArray(snapshot.vaults) ||
        !snapshot.vaults.length || snapshot.vaults.length > limit) return false;
    return snapshot.vaults.every(v => validId(v.id) && typeof v.name === "string" &&
      Number.isFinite(v.tvl) && v.tvl >= 0 && (v.apr === null || Number.isFinite(v.apr)) &&
      Number.isFinite(v.created) && Object.keys(periods).every(key => {
        const points = v.history?.[key];
        return Array.isArray(points) && points.length > 0 && points.every((p, i) =>
          Array.isArray(p) && p.length === 3 && p.every(Number.isFinite) && (!i || p[0] > points[i-1][0]));
      }));
  }
  function read(key, fallback) {
    try { return JSON.parse(localStorage.getItem("vaultscope." + key)) ?? fallback; }
    catch { return fallback; }
  }
  function write(key, value) {
    try { localStorage.setItem("vaultscope." + key, JSON.stringify(value)); return true; }
    catch { return false; }
  }
  function change(vault, period = "month") {
    const values = vault.history[period];
    return values[values.length - 1][2] - values[0][2];
  }
  function series(vaults, period, column = 1) {
    // Evaluate each history at the same UTC instant before adding dollar values.
    const histories = vaults.map(v => v.history[period]);
    const end = Math.min(...histories.map(h => h[h.length-1][0]));
    const nominal = end - periods[period] * 86400000;
    const existing = vaults.filter(v => v.created <= nominal);
    const start = Math.max(nominal, ...existing.map(v => v.history[period][0][0]));
    if (end <= start) return [];
    const cursors = histories.map(() => 0);
    const steps = 120;
    return Array.from({length: steps + 1}, (_, index) => {
      const time = start + (end-start) * index / steps;
      const value = histories.reduce((sum, points, n) => {
        if (time < vaults[n].created) return sum;
        while (cursors[n] < points.length - 1 && points[cursors[n]+1][0] <= time) cursors[n]++;
        const a = points[cursors[n]], b = points[cursors[n]+1];
        const k = b ? Math.max(0, Math.min(1, (time-a[0]) / (b[0]-a[0]))) : 0;
        return sum + a[column] + (b ? (b[column]-a[column])*k : 0);
      }, 0);
      return [time, value];
    });
  }
  async function request(url, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch(url, {...options, credentials: "omit", signal: controller.signal});
      if (!res.ok) throw Error("Source returned " + res.status);
      return await res.json();
    } finally { clearTimeout(timer); }
  }
  async function refresh(onProgress) {
    const raw = await request(feed);
    if (!Array.isArray(raw)) throw Error("Invalid directory");
    const rows = raw.filter(({summary: s}) => s && !s.isClosed && s.relationship?.type !== "child" &&
      validId(s.vaultAddress) && finite(s.tvl) && Number(s.tvl) > 0)
      .sort((a,b) => Number(b.summary.tvl) - Number(a.summary.tvl)).slice(0,limit);
    if (!rows.length) throw Error("Empty directory");
    const vaults = new Array(rows.length);
    let next = 0, done = 0, failed = false;
    async function load() {
      while (next < rows.length && !failed) {
        const i = next++, {summary: s, apr} = rows[i];
        const detail = await request(info, {method: "POST", headers: {"Content-Type":"application/json"},
          body: JSON.stringify({type:"vaultDetails", vaultAddress:s.vaultAddress})});
        const portfolio = new Map(detail.portfolio);
        const history = {};
        for (const period of Object.keys(periods)) {
          const record = portfolio.get(period);
          const pnl = new Map(record.pnlHistory);
          const byTime = new Map();
          for (const [t,value] of record.accountValueHistory) {
            if (finite(t) && finite(value) && finite(pnl.get(t))) byTime.set(Number(t), [Number(t), Number(value), Number(pnl.get(t))]);
          }
          history[period] = [...byTime.values()].sort((a,b) => a[0]-b[0]);
        }
        vaults[i] = {id:s.vaultAddress.toLowerCase(), name:s.name, tvl:Number(s.tvl),
          apr:finite(apr) ? Number(apr) : null, created:Number(s.createTimeMillis), history};
        onProgress(++done, rows.length);
      }
    }
    await Promise.all(Array.from({length:3}, () => load().catch(error => {failed = true; throw error;})));
    const snapshot = {asOf:Date.now(), vaults};
    if (!validate(snapshot)) throw Error("Incomplete vault histories");
    return snapshot;
  }
  window.VaultData = {validate, read, write, change, series, refresh, validId, feed, info};
})();
