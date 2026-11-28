// Inspect by default. Explicit --execute submits only constrained calls to the registered testnet vault.
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {Contract,JsonRpcProvider,Wallet,isAddress,getAddress,ZeroAddress} from "ethers";
import {setTimeout as sleep} from "node:timers/promises";

const [trader,...flags]=process.argv.slice(2);
if(!isAddress(trader)||flags.some(s=>!["--watch","--execute"].includes(s)))throw Error("Usage: node contracts/keeper-testnet.mjs TRADER [--watch] [--execute]");
const p=runInNewContext(readFileSync(new URL("../dist/vault-protocol.js",import.meta.url),"utf8")+";PairformProtocol",{TextEncoder,TextDecoder,Uint8Array});
const provider=new JsonRpcProvider("https://rpc.hyperliquid-testnet.xyz/evm",998,{batchMaxCount:1});
if((await provider.getNetwork()).chainId!==998n)throw Error("Wrong chain");
if(p.keccak256(await provider.getCode(p.factoryAddress))!==p.runtimeHash)throw Error("Initialize the Pairform testnet factory first.");
let runner=provider;
if(flags.includes("--execute")){
  if(!process.env.PAIRFORM_TESTNET_KEEPER_KEY)throw Error("Set the testnet keeper key in the local process environment.");
  runner=new Wallet(process.env.PAIRFORM_TESTNET_KEEPER_KEY,provider);
}
const factory=new Contract(p.factoryAddress,p.factory.fragments.map(f=>f.format("full")),provider);
const address=await factory.vaultFor(trader);
if(address===ZeroAddress)throw Error("Create this trader's testnet vault first.");
const vault=new Contract(address,p.vault.fragments.map(f=>f.format("full")),runner);
const simulationFrom=runner.address || "0x0000000000000000000000000000000000000001";
async function info(body){
  const r=await fetch("https://api.hyperliquid-testnet.xyz/info",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error("Testnet portfolio feed returned HTTP "+r.status);
  return r.json();
}
const meta=await info({type:"meta"});
const markets=new Map(meta.universe.map((m,i)=>[m.name,i]));
async function attempt(name,args=[]){
  try {await vault[name].staticCall(...args,{from:simulationFrom});}
  catch(error){
    if(error.code==="CALL_EXCEPTION")return false;
    throw error;
  }
  console.log(new Date().toISOString(),getAddress(address),name,...args);
  if(flags.includes("--execute")){
    const tx=await vault[name](...args);
    console.log("Submitted",tx.hash);await tx.wait(1);
  }
  return true;
}
async function step(){
  if(await vault.movement()!==0n){
    if(await vault.movementArrived())return attempt("confirmMovement");
    return attempt("retryReturn");
  }
  if(await vault.head()<await vault.exitCount() && await attempt("settleNext"))return true;
  const [leader,own]=await Promise.all([trader,address].map(user=>info({type:"clearinghouseState",user})));
  const open=new Set([...own.assetPositions,...leader.assetPositions].map(x=>markets.get(x.position.coin)).filter(Number.isInteger));
  for(const asset of open)if(await attempt("syncMarket",[asset]))return true;
  if(await vault.queuedShares()>0n)return attempt("recall");
  return false;
}
do{
  try{if(!await step())console.log("No executable adjustment or settlement.");}
  catch(error){if(!flags.includes("--watch"))throw error;console.error(error.shortMessage||error.message);}
  if(flags.includes("--watch"))await sleep(30000);
}while(flags.includes("--watch"));
