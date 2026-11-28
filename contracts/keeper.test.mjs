import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {VM} from "@ethereumjs/vm";
import {Common} from "@ethereumjs/common";
import {hexToBytes,bytesToHex} from "@ethereumjs/util";
import {runPass} from "./keeper-testnet.mjs";

const p = runInNewContext(readFileSync(new URL("../dist/vault-protocol.js",import.meta.url),"utf8")+";PairformProtocol",{TextEncoder,TextDecoder,Uint8Array});
const vm = await VM.create({common:Common.custom({chainId:998})});
const deployment = await vm.evm.runCall({data:hexToBytes("0x"+p.installData.slice(66)), gasLimit:3000000n});
const runtime = bytesToHex(deployment.execResult.returnValue);
assert.equal(p.keccak256(runtime), p.runtimeHash);
const addr = n => "0x"+n.toString(16).padStart(40,"0");

function fixture(count=1) {
  const calls=[], logs=[];
  const wallets=Array.from({length:count},(_,i)=>addr(10+i));
  const getTrader = address => addr(wallets.indexOf(address)+100);
  const entries = new Map();
  for (const address of wallets) {
    const held = new Map(), targets = new Map([[0,2n]]);
    const vault = {
      held,targets,interface:p.vault,trader:()=>getTrader(address),
      movement:()=>0n, head:()=>0n, exitCount:()=>0n,
      margin:()=>[20000000n,0n], exitNeedsCollateral:()=>false,
      position:(_,asset)=>held.get(asset)||0n,
      targetPosition:asset=>targets.get(asset)||0n
    };
    for (const name of ["syncMarket","settleNext","confirmMovement","retryReturn","recall"]) {
      const send = async(...args) => {
        assert.equal(args.pop().chainId,998);
        calls.push([address,name,...args]);
        return {hash:"0x01",wait:async()=>({status:1})};
      };
      send.staticCall=async()=>{};
      vault[name]=send;
    }
    entries.set(address,vault);
  }
  return {calls,logs,entries,wallets, options:{
    epoch:0, signer:{address:addr(500)}, log:(...values)=>logs.push(values.join(" ")),
    factory:{count:()=>wallets.length, vaults:i=>wallets[i], vaultFor:trader=>wallets.find(w=>getTrader(w)===trader)},
    provider:{send:()=>"0x3e6",getCode:()=>runtime,getBalance:()=>10n**18n,getTransactionCount:()=>0},
    vaultAt:address=>entries.get(address),
    getInfo:async body=>body.type==="metaAndAssetCtxs"
      ? [{universe:[{name:"BTC",szDecimals:0},{name:"ETH",szDecimals:0}]},[{markPx:"100"},{markPx:"20"}]]
      : {assetPositions:[{position:{coin:wallets.includes(body.user)?"ETH":"BTC"}}]}
  }};
}

test("discovers multiple vaults, follows new trades and closes positions the trader exited", async()=>{
  const {options,calls,entries,wallets}=fixture(2);
  entries.get(wallets[0]).held.set(1,-1n);
  await runPass(options);
  assert.deepEqual(calls,[[wallets[0],"syncMarket",1],[wallets[0],"syncMarket",0],[wallets[1],"syncMarket",0]]);
});

test("cash, subminimum and aligned positions do not consume keeper gas", async()=>{
  const {options,calls,entries,wallets}=fixture(3);
  entries.get(wallets[0]).margin=()=>[0n,0n];
  const original=options.getInfo;
  options.getInfo=async body=>{
    const result=await original(body);
    if(body.type==="metaAndAssetCtxs")result[1][0].markPx="4";
    return result;
  };
  entries.get(wallets[2]).held.set(0,2n);
  await runPass(options);
  assert.deepEqual(calls,[]);
});

test("services collateral transfers and funded redemptions ahead of trading", async()=>{
  const {options,calls,entries,wallets}=fixture(4);
  Object.assign(entries.get(wallets[0]),{movement:()=>1n,movementArrived:()=>true});
  Object.assign(entries.get(wallets[1]),{movement:()=>2n,movementArrived:()=>false});
  Object.assign(entries.get(wallets[2]),{exitCount:()=>1n});
  Object.assign(entries.get(wallets[3]),{exitNeedsCollateral:()=>true});
  await runPass(options);
  assert.deepEqual(calls,[[wallets[0],"confirmMovement"],[wallets[1],"retryReturn"],[wallets[2],"settleNext"],[wallets[3],"recall"]]);
});

test("standby, pending nonce and dry run are read-only; wrong network, factory or depleted gas fails", async()=>{
  const {options,calls}=fixture();
  const provider=options.provider;
  await runPass({...options,provider:{...provider,getCode:()=>"0x"}});
  await runPass({...options,provider:{...provider,getTransactionCount:(_,tag)=>tag==="pending"?1:0}});
  await runPass({...options,signer:null});
  await assert.rejects(runPass({...options,provider:{...provider,send:()=>"0x3e7"}}),/998/);
  await assert.rejects(runPass({...options,provider:{...provider,getCode:()=>"0x01"}}),/bytecode/);
  await assert.rejects(runPass({...options,provider:{...provider,getBalance:()=>0n}}),/Fund the keeper/);
  assert.deepEqual(calls,[]);
});

test("a busy market or failing vault does not starve healthy vaults; ambiguous sends stop the signer", async()=>{
  const {options,calls,entries,wallets}=fixture(3);
  entries.get(wallets[0]).syncMarket.staticCall=()=>{ throw Object.assign(Error("order pending"),{code:"CALL_EXCEPTION",data:p.vault.encodeErrorResult("OrderPending")}); };
  entries.get(wallets[1]).margin=()=>{throw Error("Test RPC failure");};
  await assert.rejects(runPass(options),/1 vault checks failed/);
  assert.deepEqual(calls,[[wallets[2],"syncMarket",0]]);
  const tx=entries.get(wallets[0]).syncMarket=async()=>({hash:"0x02",wait:async()=>{throw Error("Receipt timed out");}});
  tx.staticCall=async()=>{};
  await assert.rejects(runPass(options),/Receipt timed out/);
  assert.equal(calls.length,1);
});
