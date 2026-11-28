import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const id = "0x" + "ab".repeat(20);
const windows = ["day", "week", "month"];
function app(file, extra = {}) {
  const context = {window:{}, TextEncoder, ...extra};
  runInNewContext(readFileSync(new URL("../dist/" + file, import.meta.url), "utf8"), context);
  return context.window;
}
function portfolio(equity, pnl, vlm = "2400") {
  return windows.map(period => [period, {accountValueHistory:equity, pnlHistory:pnl, vlm}]);
}
const data = app("data.js").TraderData;
test("the bundled directory contains twelve distinct, usable trader profiles", () => {
  const snapshot = app("snapshot.js").TRADER_SNAPSHOT;
  assert.equal(snapshot.traders.length, 12);
  assert.ok(data.validate(snapshot));
  assert.ok(snapshot.traders.every(t => t.volume >= 0 && windows.every(w => t.history[w].length > 1)));
  assert.equal(data.validate({...snapshot, traders:[snapshot.traders[0],snapshot.traders[0]]}), false);
});
test("profiles align and sort observations by time and keep deposits out of trading P&L", () => {
  const row = data.fromPortfolio(id.toUpperCase(), portfolio([[3,"5025"],[1,"1000"],[2,"3000"]], [["1","0"],[3,"25"]]), 1234);
  assert.equal(row.id,id);
  assert.equal(row.name,"Wallet ABABAB");
  assert.equal(row.equity,5025);
  assert.equal(row.history.day.length,2);
  assert.equal(data.change(row),25);
});
test("unavailable history, inactive wallets and malformed volumes cannot produce tradable profiles", () => {
  assert.throws(() => data.fromPortfolio(id, []), /history/);
  assert.throws(() => data.fromPortfolio(id, portfolio([[1,0]], [[2,0]])), /insufficient/);
  assert.throws(() => data.fromPortfolio(id, portfolio([[1,0]], [[1,0]], "0")), /No recent/);
  assert.throws(() => data.fromPortfolio(id, portfolio([[1,1]], [[1,0]], "")), /volume/);
});
test("refresh only publishes a complete batch and requests each portfolio by canonical address", async () => {
  let fail=false;
  const addresses=[id, "0x"+"cd".repeat(20)];
  const calls=[];
  const api=app("data.js",{AbortController,setTimeout,clearTimeout,fetch:async (url,options)=>{
    const request=JSON.parse(options.body);
    assert.equal(url,"https://api.hyperliquid.xyz/info");
    assert.equal(request.type,"portfolio");
    calls.push(request.user);
    return {ok:!fail || request.user!==id,json:async()=>portfolio([[1,100],[2,90]],[[1,0],[2,-10]])};
  }}).TraderData;
  const complete=await api.refresh(addresses);
  assert.ok(api.validate(complete));
  assert.deepEqual(calls,addresses);
  fail=true;
  await assert.rejects(api.refresh(addresses), /could not supply/);
});
test("a failed portfolio can keep its cached row while other wallets update, including inactive wallets",async()=>{
  const inactive="0x"+"cd".repeat(20),broken="0x"+"ef".repeat(20);
  const api=app("data.js",{AbortController,setTimeout,clearTimeout,fetch:async(_,options)=>{
    const {user}=JSON.parse(options.body);
    const value=user===inactive?"0":"18";
    return {ok:user!==broken,json:async()=>portfolio([[1,value],[2,value]],[[1,"0"],[2,"0"]],"0")};
  }}).TraderData;
  const result=await api.portfolios([broken,inactive,id],{allowInactive:true});
  assert.equal(result.rows.size,2);assert.equal(result.rows.get(inactive).equity,0);
  assert.equal(result.rows.get(id).equity,18);assert.equal(result.errors.has(broken),true);
  await assert.rejects(api.loadTrader(inactive),/No recent/);
});

test("new tokens require a trader address while earlier unlinked settings still decode", () => {
  const studio=app("studio.js").PairformStudio;
  const token={name:"Research",symbol:"PAIR",supply:"100",reference:id};
  assert.equal(studio.validateDraft(token).reference,id);
  for (const reference of ["","0x"+"0".repeat(40)]) {
    assert.throws(()=>studio.validateDraft({...token,reference}),/Choose a trader/);
    assert.equal(studio.validate({...token,reference}).reference,"0x"+"0".repeat(40));
  }
});
