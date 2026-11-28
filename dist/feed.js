(()=> {
  "use strict";
  const marketUrl = "https://api.hyperliquid.xyz/info";
  const blockUrl = "https://rpc.hyperliquid.xyz/evm";
  const balanceNetworks={mainnetHype:blockUrl,testnetHype:"https://rpc.hyperliquid-testnet.xyz/evm"};
  const privateFeeds=["account",...Object.keys(balanceNetworks)];
  const balances={mainnetHype:null,testnetHype:null};
  let markets = [], blocks = [], leaderboard=null,seedLoaded=false;
  const leaderboardUrl="https://raw.githubusercontent.com/usamar98/Pairform-dapp/trader-performance-cache/trader-performance.json";
  const status = {market:"Connecting", chain:"Connecting", account:"Connecting", performance:"Connecting", marketTime:0, chainTime:0, accountTime:0, performanceTime:0};
  let enabled=false,showAccount=false,owner="",account=null;
  const jobs = new Map();
  for(const kind of Object.keys(balanceNetworks)){status[kind]="Connecting";status[kind+"Time"]=0;}

  async function post(url, body, signal) {
    const response = await fetch(url, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body), credentials:"omit", signal});
    if (!response.ok) throw Error(`Feed returned ${response.status}`);
    return response.json();
  }
  const num = n => (typeof n==="number" || typeof n==="string" && n.trim()!=="") && Number.isFinite(Number(n)) ? Number(n) : null;
  function validateLeaderboard(board){
    if(!Number.isSafeInteger(board?.asOf) || board.asOf<=0 || board.asOf>Date.now()+60000)throw Error("Invalid leaderboard time");
    for(const key of ["day","week","month"]){
      const p=board.periods?.[key];
      if(!Number.isSafeInteger(p?.active) || p.active<1 || !Number.isSafeInteger(p.profitable) || p.profitable<0 || p.profitable>p.active)throw Error("Invalid leaderboard counts");
      const top=p.topTraders;
      if(!Array.isArray(top) || top.length!==Math.min(10,p.active))throw Error("Incomplete trader rankings");
      for(const row of [p.highest,p.lowest,p.mostVolume,...top]){
        if(!/^0x[0-9a-f]{40}$/.test(row?.id) || !Number.isFinite(row.pnl) || !Number.isFinite(row.volume) || row.volume<=0 || !(row.roi===null || Number.isFinite(row.roi)))throw Error("Invalid leaderboard trader");
      }
      if(top[0].id!==p.highest.id || top[0].pnl!==p.highest.pnl || new Set(top.map(row=>row.id)).size!==top.length ||
        top.some((row,i)=>i>0 && top[i-1].pnl<row.pnl))throw Error("Invalid trader ranking order");
    }
    return board;
  }
  try{leaderboard=validateLeaderboard(window.TraderData?.read("leaderboard.v2",null));}catch{/* Missing or obsolete browser snapshot. */}
  async function readLeaderboard(url,signal){
    const response=await fetch(url,{credentials:"omit",signal,cache:"no-cache"});
    if(!response.ok)throw Error("Leaderboard unavailable");
    return validateLeaderboard(await response.json());
  }
  function nativeBalance(raw){
    if(typeof raw?.result!=="string" || !/^0x[0-9a-f]+$/i.test(raw.result))throw Error("Missing HYPE balance");
    const wei=BigInt(raw.result),unit=10n**18n;
    const fraction=String(wei%unit).padStart(18,"0").replace(/0+$/,"");
    return (wei/unit).toLocaleString("en-US")+(fraction?"."+fraction:"");
  }
  function parseAccount(raw) {
    const summary=raw?.marginSummary;
    if(num(summary?.accountValue)===null || !Array.isArray(raw.assetPositions))throw Error("Incomplete perpetual account");
    const open=[];
    for(const entry of raw.assetPositions){
      const p=entry?.position,size=num(p?.szi);
      if(size===null || typeof p.coin!=="string")throw Error("Incomplete position");
      if(size!==0)open.push({symbol:p.coin,size,value:num(p.positionValue),pnl:num(p.unrealizedPnl)});
    }
    const pnl=open.every(p=>p.pnl!==null)?open.reduce((sum,p)=>sum+p.pnl,0):null;
    return {equity:num(summary.accountValue),margin:num(summary.totalMarginUsed),exposure:num(summary.totalNtlPos),
      withdrawable:num(raw.withdrawable),time:num(raw.time),positions:open,pnl};
  }
  function marketTotals(rows) {
    function reported(field){
      const values=rows.map(row=>row[field]).filter(Number.isFinite);
      return {value:values.length?values.reduce((a,b)=>a+b,0):null,count:values.length};
    }
    const movers=rows.filter(row=>Number.isFinite(row.change));
    const leader=rows.reduce((best,row)=>Number.isFinite(row.volume) && (!best || row.volume>best.volume)?row:best,null);
    return {volume:reported("volume"),interest:reported("oi"),gainers:movers.filter(row=>row.change>0).length,
      movers:movers.length,leader};
  }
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
    const block = {number:num(b.number), time:num(b.timestamp), gas:num(b.gasUsed), gasLimit:num(b.gasLimit), baseFee:num(b.baseFeePerGas), count:b.transactions.length, hash:b.hash};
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
      } else if(kind==="performance"){
        if(!seedLoaded){
          try{
            const saved=await readLeaderboard("trader-performance.json",job.controller.signal);
            if(jobs.get(kind)!==job)return;
            if(!leaderboard || saved.asOf>leaderboard.asOf)leaderboard=saved;
            seedLoaded=true;status.performance="Saved snapshot";signalChange(kind);
          }catch{/* The published snapshot can still be available. */}
        }
        if(jobs.get(kind)!==job)return;
        const next=await readLeaderboard(leaderboardUrl,job.controller.signal);
        if(jobs.get(kind)!==job)return;
        if(!leaderboard || next.asOf>=leaderboard.asOf){
          leaderboard=next;window.TraderData?.write("leaderboard.v2",next);
        }
      } else if(kind==="account"){
        const reading=parseAccount(await post(marketUrl,{type:"clearinghouseState",user:job.owner},job.controller.signal));
        if(jobs.get(kind)!==job)return;
        account=reading;
      } else if(balanceNetworks[kind]){
        const raw=await post(balanceNetworks[kind],{jsonrpc:"2.0",id:1,method:"eth_getBalance",params:[job.owner,"latest"]},job.controller.signal);
        if(jobs.get(kind)!==job)return;
        balances[kind]=nativeBalance(raw);
      } else {
        const block=parseBlock(await post(blockUrl,{jsonrpc:"2.0",id:1,method:"eth_getBlockByNumber",params:["latest",false]},job.controller.signal));
        if(jobs.get(kind)!==job)return;
        blocks=[block,...blocks.filter(old=>old.number<block.number)].slice(0,25);
      }
      status[kind+"Time"]=Date.now();
      const reported=kind==="chain"?blocks[0].time*1000:kind==="account"?account.time:null;
      status[kind]=kind==="performance"?"Snapshot":reported && Date.now()-reported>60000?"Delayed":"Live";
      job.failures=0;
    } catch {
      if (jobs.get(kind)!==job)return;
      status[kind]=kind==="performance" && leaderboard?"Saved snapshot":status[kind+"Time"]?"Stale":"Unavailable";
      job.failures++;
    } finally {
      clearTimeout(deadline);
      if (jobs.get(kind)===job) {
        signalChange(kind);
        const interval=kind==="chain"?6000:balanceNetworks[kind]?60000:20000;
        const delay=kind==="performance"?(job.failures?60000:300000):Math.min(60000,interval*2**Math.min(job.failures,3));
        job.timer=setTimeout(()=>poll(kind,job),delay);
      }
    }
  }
  function sync() {
    const nextOwner=enabled?window.PairformWallet?.account?.toLowerCase() || "":"";
    if(nextOwner!==owner){
      owner=nextOwner;account=null;
      for(const kind of privateFeeds){
        const old=jobs.get(kind);
        if(old){jobs.delete(kind);clearTimeout(old.timer);old.controller?.abort();}
        status[kind+"Time"]=0;status[kind]="Connecting";
        if(balanceNetworks[kind])balances[kind]=null;
      }
      signalChange("account");
    }
    for(const kind of ["market","chain","performance",...privateFeeds]) {
      const job=jobs.get(kind);
      if (!enabled || document.hidden || kind==="performance" && !showAccount || privateFeeds.includes(kind) && (!showAccount || !owner)) {
        if (job) {jobs.delete(kind);clearTimeout(job.timer);job.controller?.abort();}
        status[kind]=status[kind+"Time"]?"Paused":"Connecting";
      } else if (!job) {
        const next={failures:0,owner};
        jobs.set(kind,next);
        status[kind]=status[kind+"Time"]?"Updating":"Connecting";
        signalChange(kind);
        poll(kind,next);
      }
    }
  }
  document.addEventListener("visibilitychange",sync);
  window.addEventListener("pairform:account",sync);
  window.addEventListener("pairform:open",()=>{enabled=true;sync();});
  window.addEventListener("pairform:close",()=>{enabled=false;sync();});
  window.PairformFeed={get markets(){return markets;},get blocks(){return blocks;},get account(){return account;},get leaderboard(){return leaderboard;},
    refresh(){for(const [kind,job] of jobs){jobs.delete(kind);clearTimeout(job.timer);job.controller?.abort();}sync();},
    setAccountVisible(value){if(value!==showAccount){showAccount=value;sync();}},
    status,balances,nativeBalance,parseMarkets,parseBlock,parseAccount,marketTotals};
})();
