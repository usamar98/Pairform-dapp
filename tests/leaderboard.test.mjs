import assert from "node:assert/strict";
import test from "node:test";
import {summarize} from "../scripts/summarize-leaderboard.mjs";

const wallet=n=>"0x"+n.toString(16).padStart(40,"0");
const row=(n,day,week=day,month=week)=>({ethAddress:wallet(n),windowPerformances:Object.entries({day,week,month})});
const trade=(pnl,volume,roi=null)=>({pnl,vlm:volume,roi});

test("ranks each window independently and counts each active wallet once",()=>{
  const a=row(1,trade("10","200","0.04"),trade("-1","40"));
  const b=row(2,trade("-5","300"),trade("0","9"));
  const c=row(3,trade("0","1"),trade("11","900"));
  const {periods}=summarize({leaderboardRows:[a,b,c,a,row(4,trade("99999","0")),row(5,trade("","1")),row(6,trade("18",null))]},42);
  assert.equal(periods.day.active,3);assert.equal(periods.day.profitable,1);
  assert.equal(periods.day.highest.id,a.ethAddress);assert.equal(periods.day.highest.roi,.04);
  assert.equal(periods.day.lowest.id,b.ethAddress);assert.equal(periods.day.mostVolume.volume,300);
  assert.equal(periods.week.highest.id,c.ethAddress);assert.equal(periods.week.lowest.pnl,-1);
  assert.equal(periods.month.mostVolume.id,c.ethAddress);
  assert.deepEqual(periods.day.topTraders.map(t=>t.id),[a.ethAddress,c.ethAddress,b.ethAddress]);
});

test("each top ten uses its period's P&L, ROI and volume with a stable tie at the cutoff",()=>{
  const rows=Array.from({length:12},(_,i)=>{
    const n=i+1;
    return row(n,trade(n<=3?0:n,n*1000,n===12?null:n/100),trade(-n,n*200,0),trade(n%2,13-n,-0.1));
  });
  const {periods}=summarize({leaderboardRows:[...rows].reverse().concat(rows[11],row(13,trade(1000,0)))},42);
  const ids=window=>periods[window].topTraders.map(r=>r.id);
  assert.deepEqual(ids("day"),[12,11,10,9,8,7,6,5,4,1].map(wallet));
  assert.deepEqual(ids("week"),[1,2,3,4,5,6,7,8,9,10].map(wallet));
  assert.deepEqual(ids("month"),[1,3,5,7,9,11,2,4,6,8].map(wallet));
  assert.deepEqual(periods.day.topTraders[0],{id:wallet(12),pnl:12,volume:12000,roi:null});
  assert.deepEqual(periods.week.topTraders[0],{id:wallet(1),pnl:-1,volume:200,roi:0});
  assert.deepEqual(periods.month.topTraders[0],{id:wallet(1),pnl:1,volume:12,roi:-0.1});
});

test("ties are deterministic, partial records do not block valid windows, empty snapshots fail",()=>{
  const a=row(1,trade(0,2)),b=row(2,trade(0,2)),c=row(3,trade(-4,0),trade(4,3));
  const {periods}=summarize({leaderboardRows:[b,c,a]},100);
  assert.equal(periods.day.highest.id,a.ethAddress);assert.equal(periods.day.lowest.id,a.ethAddress);
  assert.equal(periods.day.profitable,0);assert.equal(periods.week.active,3);
  assert.throws(()=>summarize({leaderboardRows:[]},100));
  assert.throws(()=>summarize({leaderboardRows:[a]},NaN));
});
