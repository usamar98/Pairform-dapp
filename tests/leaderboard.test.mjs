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
});

test("ties are deterministic, partial records do not block valid windows, empty snapshots fail",()=>{
  const a=row(1,trade(0,2)),b=row(2,trade(0,2)),c=row(3,trade(-4,0),trade(4,3));
  const {periods}=summarize({leaderboardRows:[b,c,a]},100);
  assert.equal(periods.day.highest.id,a.ethAddress);assert.equal(periods.day.lowest.id,a.ethAddress);
  assert.equal(periods.day.profitable,0);assert.equal(periods.week.active,3);
  assert.throws(()=>summarize({leaderboardRows:[]},100));
  assert.throws(()=>summarize({leaderboardRows:[a]},NaN));
});
