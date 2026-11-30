// Index only confirmed Pairform vault events and sample each NAV at the same block as its supply.
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {runInNewContext} from "node:vm";

const p=runInNewContext(readFileSync(new URL("../dist/vault-protocol.js",import.meta.url),"utf8")+";PairformProtocol",{TextEncoder,TextDecoder,Uint8Array});
const anchor=70857210; // The canonical factory had no bytecode on chain 998 at this block.
const zero="0x"+"0".repeat(40), day=86400000;
const hex=n=>"0x"+n.toString(16);
const topics=["Transfer","Deposited"].map(name=>p.vault.getEvent(name).topicHash);

export function applyEvent(row,event) {
  if(event.name==="Deposited"){
    row.deposits=(BigInt(row.deposits)+event.args.assets).toString();
    return;
  }
  for(const [account,delta] of [[event.args.from,-event.args.value],[event.args.to,event.args.value]]){
    const address=account.toLowerCase();
    if(address===zero)continue;
    const balance=BigInt(row.balances[address]||0)+delta;
    if(balance<0n)throw Error("Incomplete transfer history");
    if(balance===0n)delete row.balances[address];else row.balances[address]=String(balance);
  }
}
async function request(method,params){
  const response=await fetch("https://rpc.hyperliquid-testnet.xyz/evm",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error("Testnet RPC HTTP "+response.status);
  const value=await response.json();if(value.error)throw Error(value.error.message);return value.result;
}
function fresh(){return {chain:998,factory:p.factoryAddress,block:anchor,hash:null,time:0,vaults:{}};}
export async function sample(previous,rpc=request){
  if(await rpc("eth_chainId",[])!=="0x3e6")throw Error("Wrong network");
  const height=Number(BigInt(await rpc("eth_blockNumber",[])))-3;
  let state=previous||fresh();
  if(state.chain!==998 || !p.isAddress(state.factory))throw Error("Invalid testnet factory checkpoint");
  if(p.getAddress(state.factory)!==p.factoryAddress)state=fresh();
  if(state.hash && (await rpc("eth_getBlockByNumber",[hex(state.block),false]))?.hash!==state.hash)state=fresh();
  if(height<=state.block)return state;
  const block=await rpc("eth_getBlockByNumber",[hex(height),false]);
  const time=Number(BigInt(block.timestamp))*1000;
  const code=await rpc("eth_getCode",[p.factoryAddress,hex(height)]);
  async function call(address,abi,method,args=[]){
    const data=await rpc("eth_call",[{to:address,data:abi.encodeFunctionData(method,args)},hex(height)]);
    return abi.decodeFunctionResult(method,data)[0];
  }
  if(code!=="0x"){
    if(p.keccak256(code)!==p.runtimeHash)throw Error("Unexpected factory runtime");
    const count=Number(await call(p.factoryAddress,p.factory,"count"));
    for(let i=0;i<count;i++){
      const address=(await call(p.factoryAddress,p.factory,"vaults",[i])).toLowerCase();
      if(!state.vaults[address])state.vaults[address]={deposits:"0",balances:{},points:[]};
    }
    const addresses=Object.keys(state.vaults);
    async function logsFor(group,lo,hi){
      try{
        return await rpc("eth_getLogs",[{address:group.length===1?group[0]:group,fromBlock:hex(lo),toBlock:hex(hi),topics:[topics]}]);
      }catch(error){
        if(lo===hi || !/too many results|response size|result limit|more than.*results/i.test(error.message))throw error;
        const mid=Math.floor((lo+hi)/2);
        return [...await logsFor(group,lo,mid),...await logsFor(group,mid+1,hi)];
      }
    }
    for(let pos=0;pos<addresses.length;pos+=20){
      const group=addresses.slice(pos,pos+20);
      for(let lo=state.block+1;lo<=height;lo+=1000){
        const logs=await logsFor(group,lo,Math.min(height,lo+999));
        logs.sort((a,b)=>Number(BigInt(a.blockNumber)-BigInt(b.blockNumber)) || Number(BigInt(a.logIndex)-BigInt(b.logIndex)));
        const seen=new Set();
        for(const log of logs){
          if(log.removed)throw Error("Log changed during indexing");
          const key=log.blockNumber+"/"+log.logIndex;
          if(seen.has(key))continue;
          seen.add(key);
          applyEvent(state.vaults[log.address.toLowerCase()],p.vault.parseLog(log));
        }
      }
    }
    for(const [address,row] of Object.entries(state.vaults)){
      const [supply,movement]=await Promise.all(["totalSupply","movement"].map(name=>call(address,p.vault,name)));
      if(Object.values(row.balances).reduce((sum,n)=>sum+BigInt(n),0n)!==supply)throw Error("Indexed supply mismatch for "+address);
      const assets=supply && movement===0n?await call(address,p.vault,"totalAssets"):null;
      const value=assets===null?null:Number(assets)*1e6/Number(supply);
      row.points=row.points.filter(([t])=>t>=time-31*day);
      row.points.push([time,value]);
    }
  }else if(Object.keys(state.vaults).length)throw Error("Factory disappeared");
  if(!Object.keys(state.vaults).length && state.hash && time-state.time<day)return state;
  if((await rpc("eth_getBlockByNumber",[hex(height),false])).hash!==block.hash)throw Error("Chain changed during indexing");
  return {...state,block:height,hash:block.hash,time};
}
export function publicSnapshot(state){
  const vaults={};
  for(const [address,row] of Object.entries(state.vaults)){
    vaults[address]={deposits:row.deposits,holders:Object.keys(row.balances).filter(a=>a!==address).length,points:row.points};
  }
  return {chain:998,factory:p.factoryAddress,block:state.block,time:state.time,vaults};
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const [prior,ledger,out]=process.argv.slice(2);
  let old;
  try{old=JSON.parse(readFileSync(prior,"utf8"));}catch(error){if(error.code!=="ENOENT")throw error;}
  const state=await sample(old);
  writeFileSync(ledger,JSON.stringify(state));writeFileSync(out,JSON.stringify(publicSnapshot(state)));
  console.log("Verified",Object.keys(state.vaults).length,"vaults through block",state.block);
}
