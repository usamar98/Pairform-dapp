(()=> {
  "use strict";
  const marketUrl = "https://api.hyperliquid.xyz/info";
  const blockUrl = "https://rpc.hyperliquid.xyz/evm";
  let markets = [], blocks = [];
  const status = {market:"Connecting", chain:"Connecting", marketTime:0, chainTime:0};
  let enabled = false;
  const jobs = new Map();

  async function post(url, body, signal) {
    const response = await fetch(url, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body), credentials:"omit", signal});
    if (!response.ok) throw Error(`Feed returned ${response.status}`);
    return response.json();
  }
  const num = n => n !== null && n !== undefined && n !== "" && Number.isFinite(Number(n)) ? Number(n) : null;
  function parseMarkets(result) {
    if (!Array.isArray(result?.[0]?.universe) || !Array.isArray(result[1])) throw Error("Incomplete market response");
    const rows = [];
    result[0].universe.forEach((asset,i) => {
      const c = result[1][i];
      if (!c || asset.isDelisted || typeof asset.name !== "string") return;
      const price=num(c.markPx), previous=num(c.prevDayPx);
      if (price===null || price<=0) return;
      const interest=num(c.openInterest);
      rows.push({symbol:asset.name, price, change:previous>0?(price/previous-1)*100:null,
        volume:num(c.dayNtlVlm), oi:interest===null?null:interest*price, funding:num(c.funding)});
    });
    if (!rows.length) throw Error("No market quotes");
    return rows.sort((a,b)=>(b.volume??0)-(a.volume??0));
  }
  function parseBlock(raw) {
    const b = raw?.result;
    if (!b || !/^0x[0-9a-f]{64}$/i.test(b.hash) || !Array.isArray(b.transactions)) throw Error("Incomplete block");
    const block = {number:num(b.number), time:num(b.timestamp), gas:num(b.gasUsed), baseFee:num(b.baseFeePerGas), count:b.transactions.length, hash:b.hash};
    if (!Number.isSafeInteger(block.number)||!Number.isSafeInteger(block.time)||block.number<0||block.time<=0) throw Error("Invalid block");
    return block;
  }
  function signalChange(source) {
    window.dispatchEvent(new CustomEvent("pairform:feed",{detail:source}));
  }
  async function poll(kind,job) {
    if (jobs.get(kind)!==job) return;
    job.controller = new AbortController();
    const deadline = setTimeout(()=>job.controller.abort(),9000);
    try {
      if (kind==="market") {
        const rows=parseMarkets(await post(marketUrl,{type:"metaAndAssetCtxs"},job.controller.signal));
        if (jobs.get(kind)!==job) return;
        markets=rows;
      } else {
        const block=parseBlock(await post(blockUrl,{jsonrpc:"2.0",id:1,method:"eth_getBlockByNumber",params:["latest",false]},job.controller.signal));
        if(jobs.get(kind)!==job)return;
        blocks=[block,...blocks.filter(old=>old.number<block.number)].slice(0,25);
      }
      status[kind+"Time"]=Date.now();
      status[kind]=kind==="chain" && Date.now()/1000-blocks[0].time>60?"Delayed":"Live";
      job.failures=0;
    } catch {
      if (jobs.get(kind)!==job)return;
      status[kind]=status[kind+"Time"]?"Stale":"Unavailable";
      job.failures++;
    } finally {
      clearTimeout(deadline);
      if (jobs.get(kind)===job) {
        signalChange(kind);
        const interval=kind==="market"?20000:6000;
        job.timer=setTimeout(()=>poll(kind,job),Math.min(60000,interval*2**Math.min(job.failures,3)));
      }
    }
  }
  function sync() {
    for(const kind of ["market","chain"]) {
      const job=jobs.get(kind);
      if (!enabled || document.hidden) {
        if (job) {jobs.delete(kind);clearTimeout(job.timer);job.controller?.abort();}
        status[kind]=status[kind+"Time"]?"Paused":"Connecting";
      } else if (!job) {
        const next={failures:0};
        jobs.set(kind,next);
        status[kind]=status[kind+"Time"]?"Updating":"Connecting";
        signalChange(kind);
        poll(kind,next);
      }
    }
  }
  document.addEventListener("visibilitychange",sync);
  window.addEventListener("pairform:open",()=>{enabled=true;sync();});
  window.addEventListener("pairform:close",()=>{enabled=false;sync();});
  window.PairformFeed={get markets(){return markets;},get blocks(){return blocks;},status,parseMarkets,parseBlock};
})();
