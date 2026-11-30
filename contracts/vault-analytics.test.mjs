import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {Common} from "@ethereumjs/common";
import {VM} from "@ethereumjs/vm";
import {bytesToHex,hexToBytes} from "@ethereumjs/util";
import {sample,publicSnapshot} from "../scripts/sample-vaults.mjs";

const readDist=name=>readFileSync(new URL("../dist/"+name,import.meta.url),"utf8");
const p=runInNewContext(readDist("vault-protocol.js")+";PairformProtocol",{TextEncoder,TextDecoder,Uint8Array});
const market=runInNewContext(readDist("vault-market.js")+";window.PairformVaultMarket",{window:{}});
const vm=await VM.create({common:Common.custom({chainId:998})});
const deploy=await vm.evm.runCall({data:hexToBytes("0x"+p.installData.slice(66)),gasLimit:3000000n});
const runtime=bytesToHex(deploy.execResult.returnValue);
const address=n=>"0x"+n.toString(16).padStart(40,"0"), vault=address(301),alice=address(302),bob=address(303),zero=address(0);
const anchor=70857210,scale=10n**12n;
const hex=n=>"0x"+n.toString(16);
function provider(){
  let height=anchor+1,time=1800000000,movement=0,logs=[],supply=10n*scale;
  function emit(name,args){
    const e=p.vault.encodeEventLog(name,args);
    logs.push({...e,address:vault,blockNumber:hex(height),logIndex:hex(logs.length)});
  }
  emit("Transfer",[zero,alice,supply]);emit("Deposited",[alice,10000000,supply]);emit("Transfer",[alice,bob,scale]);
  async function rpc(method,params){
    if(method==="eth_chainId")return "0x3e6";
    if(method==="eth_blockNumber")return hex(height+3);
    if(method==="eth_getBlockByNumber")return {hash:"hash-"+params[0],timestamp:hex(time)};
    if(method==="eth_getCode")return runtime;
    if(method==="eth_getLogs"){
      assert.ok(Number(params[0].toBlock)-Number(params[0].fromBlock)<=999);
      const result=logs.filter(l=>Number(l.blockNumber)>=Number(params[0].fromBlock)&&Number(l.blockNumber)<=Number(params[0].toBlock));
      return result.length?[...result,result[0]].reverse():[];
    }
    assert.equal(method,"eth_call");assert.equal(params[1],hex(height));
    const abi=params[0].to===p.factoryAddress?p.factory:p.vault;
    const name=abi.parseTransaction({data:params[0].data}).name;
    return abi.encodeFunctionResult(name,[{count:1,vaults:vault,totalSupply:supply,movement,totalAssets:12000000}[name]]);
  }
  return {rpc,advance(){height+=2;time+=900;},emit,setMovement:n=>movement=n,breakSupply:()=>supply++};
}
test("confirmed sampling accumulates deposits, reconciles transfers, excludes escrow, resumes and records transfer gaps",async()=>{
  const net=provider();
  const first=await sample(null,net.rpc);
  let data=publicSnapshot(first).vaults[vault];
  assert.equal(data.deposits,"10000000");assert.equal(data.holders,2);assert.equal(data.points[0][1],1.2);
  net.advance();net.emit("Transfer",[bob,vault,scale]);net.setMovement(1);
  const next=await sample(structuredClone(first),net.rpc);
  data=publicSnapshot(next).vaults[vault];
  assert.equal(data.holders,1);assert.equal(data.deposits,"10000000");assert.equal(data.points.length,2);assert.equal(data.points[1][1],null);
  net.advance();net.breakSupply();await assert.rejects(sample(structuredClone(next),net.rpc),/supply mismatch/);
});
test("a factory change starts a fresh testnet history",async()=>{
  const net=provider();
  const prior={chain:998,factory:address(501),block:anchor+100,vaults:{[address(502)]:{}}};
  assert.deepEqual(await sample(prior,net.rpc),await sample(null,net.rpc));
  await assert.rejects(sample({...prior,chain:999},net.rpc),/Invalid testnet/);
});
test("directory ranks lifetime deposits, treats unknown values separately and requires an observed 24-hour baseline",()=>{
  const day=86400000,now=2*day;
  assert.equal(market.change24([[day,1]],1.25,now),25);
  assert.equal(market.change24([[day,1]],0,now),-100);
  assert.equal(market.change24([[day,0],[day+3600000,1]],1.1,now),null);
  assert.equal(market.change24([[day,1]],null,now),null);
  const ranked=market.ranked([{index:0},{index:1,stats:{deposits:0n}},{index:2,stats:{deposits:20n}}]);
  assert.equal(Array.from(ranked,r=>r.index).join(","),"2,1,0");
  assert.throws(()=>market.normalize({chain:999},p.factoryAddress),/Invalid/);
});
test("fill feed preserves individual confirmed executions and filters spot, repeated or invalid data",()=>{
  const f={coin:"BTC",side:"B",time:100,sz:"0.02",px:"70000",tid:7,hash:"0x123"};
  const list=market.fills([f,{...f}, {...f,tid:8}, {...f,coin:"@3"}, {...f,px:"bad"}, {...f,coin:"X/USDC"}]);
  assert.equal(Array.from(list,e=>e.tid).join(","),"8,7");
});
