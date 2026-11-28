import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

function load(file, key) {
  const window=new EventTarget();
  runInNewContext(readFileSync(new URL("../dist/"+file,import.meta.url),"utf8"),{window,document:new EventTarget(),TextEncoder});
  return window[key];
}
const studio=load("studio.js","PairformStudio");
const feed=load("feed.js","PairformFeed");
const owner="0x"+"1".repeat(40);
test("token inputs reject invalid supplies and metadata",()=>{
  const base={name:"Research",symbol:"pair",supply:"100",reference:""};
  assert.equal(studio.validate(base).symbol,"PAIR");
  for(const change of [{name:" "},{name:"日".repeat(20)},{symbol:"Z Z"},{supply:"0"},{supply:"1e9"},{supply:"1000000000001"},{reference:"garbage"}])assert.throws(()=>studio.validate({...base,...change}));
});
test("only the reviewed issuer on HyperEVM testnet can reach the transaction request",async()=>{
  let network="0x3e7",account=owner;
  const calls=[];
  const wallet={get account(){return account;},request:async a=>{
    if(a.method==="eth_accounts")return [account];
    if(a.method==="eth_chainId")return network;
    calls.push(a);return "submitted";
  }};
  const review={owner,data:"0x1234"};
  await assert.rejects(studio.sendReviewed(wallet,review),/testnet/);
  network="0x3e6";account="0x"+"2".repeat(40);
  await assert.rejects(studio.sendReviewed(wallet,review),/account changed/i);
  assert.equal(calls.length,0);
  account=owner;assert.equal(await studio.sendReviewed(wallet,review),"submitted");
  assert.equal(calls[0].params[0].chainId,"0x3e6");assert.equal(calls[0].params[0].value,"0x0");
});
test("quotes retain universe alignment and missing values, block stats come from the RPC response",()=>{
  const data=feed.parseMarkets([{universe:[{name:"OLD",isDelisted:true},{name:"HYPE"}]},[{}, {markPx:"22",prevDayPx:"20",openInterest:"4",dayNtlVlm:"100",funding:null}]]);
  assert.equal(data.length,1);assert.equal(data[0].oi,88);assert.equal(data[0].funding,null);assert.ok(Math.abs(data[0].change-10)<1e-9);
  assert.throws(()=>feed.parseMarkets([{},[]]));
  const b=feed.parseBlock({result:{number:"0x2a",timestamp:"0x60",hash:"0x"+"a".repeat(64),transactions:["tx"],gasUsed:"0x10",baseFeePerGas:null}});
  assert.equal(b.number,42);assert.equal(b.count,1);assert.equal(b.baseFee,null);
});
