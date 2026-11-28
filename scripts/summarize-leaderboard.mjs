import {writeFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";

const source="https://stats-data.hyperliquid.xyz/Mainnet/leaderboard";
const windows=["day","week","month"];
const rankings=[["lowest","pnl",-1],["mostVolume","volume",1]];
function numeric(value){
  if(typeof value!=="number" && (typeof value!=="string" || !value.trim()))return null;
  const result=Number(value);
  return Number.isFinite(result)?result:null;
}

export function summarize(payload,asOf){
  if(!Array.isArray(payload?.leaderboardRows) || !Number.isSafeInteger(asOf) || asOf<=0)throw Error("Invalid leaderboard snapshot");
  const periods={},tradersByWindow={};
  for(const key of windows){
    periods[key]={active:0,profitable:0,highest:null,lowest:null,mostVolume:null};
    tradersByWindow[key]=new Map();
  }
  for(const raw of payload.leaderboardRows){
    if(typeof raw?.ethAddress!=="string" || !/^0x[0-9a-f]{40}$/i.test(raw.ethAddress) || !Array.isArray(raw.windowPerformances))continue;
    const id=raw.ethAddress.toLowerCase();
    for(const pair of raw.windowPerformances){
      if(!Array.isArray(pair))continue;
      const [key,values]=pair;
      if(!windows.includes(key) || tradersByWindow[key].has(id))continue;
      const pnl=numeric(values?.pnl),volume=numeric(values?.vlm);
      if(pnl===null || !(volume>0))continue;
      const trader={id,pnl,volume,roi:numeric(values.roi)},p=periods[key];
      tradersByWindow[key].set(id,trader);
      p.active++;
      if(pnl>0)p.profitable++;
      for(const [rank,field,dir] of rankings){
        const prev=p[rank];
        if(!prev || dir*(trader[field]-prev[field])>0 || trader[field]===prev[field] && id<prev.id)p[rank]=trader;
      }
    }
  }
  if(windows.some(key=>!periods[key].active))throw Error("Missing active leaderboard window");
  for(const key of windows){
    const traders=[...tradersByWindow[key].values()];
    traders.sort((a,b)=>b.pnl-a.pnl || a.id.localeCompare(b.id));
    periods[key].topTraders=traders.slice(0,10);
    periods[key].highest=periods[key].topTraders[0];
  }
  return {asOf,periods};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const response=await fetch(source,{signal:AbortSignal.timeout(90000)});
  if(!response.ok)throw Error("Leaderboard returned HTTP "+response.status);
  const asOf=Date.parse(response.headers.get("last-modified"));
  const summary=summarize(await response.json(),asOf);
  await writeFile(process.argv[2],JSON.stringify(summary)+"\n");
  console.log("Source snapshot",new Date(asOf).toISOString(),"· active wallets",windows.map(key=>key+" "+summary.periods[key].active).join(", "));
}
