// Run read-only simulations against the live test network. No signer is used.
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {runInNewContext} from "node:vm";
import assert from "node:assert/strict";
import solc from "solc";
import {AbiCoder,Interface} from "ethers";

const p=runInNewContext(readFileSync(new URL("../dist/vault-protocol.js",import.meta.url),"utf8")+";PairformProtocol",{TextEncoder,TextDecoder,Uint8Array});
async function post(url,body){
  const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error("HTTP "+r.status);
  return r.json();
}
async function rpc(method,params){
  const o=await post("https://rpc.hyperliquid-testnet.xyz/evm",{jsonrpc:"2.0",id:1,method,params});
  if(o.error)throw Error(o.error.message);return o.result;
}
assert.equal(await rpc("eth_chainId",[]),"0x3e6");
const code=await rpc("eth_getCode",[p.factoryAddress,"latest"]);
if(code==="0x"){
  const tx={to:p.proxy,data:p.installData};
  assert.equal((await rpc("eth_call",[tx,"latest"])).toLowerCase(),p.factoryAddress.toLowerCase());
  const gas=Number(await rpc("eth_estimateGas",[tx]));
  assert.ok(gas<=3000000,`Factory needs ${gas} gas`);
  console.log("Factory installation simulated on chain 998:",p.factoryAddress,"gas",gas);
}else{assert.equal(p.keccak256(code),p.runtimeHash);console.log("Installed factory bytecode verified:",p.factoryAddress);}
const info="https://api.hyperliquid-testnet.xyz/info";
const [trades,meta]=await Promise.all([post(info,{type:"recentTrades",coin:"BTC"}),post(info,{type:"meta"})]);
const asset=meta.universe.findIndex(m=>m.name==="BTC" && !m.isDelisted);
assert.ok(asset>=0 && asset<=65535,"BTC must be an active testnet perpetual");
const trader=trades[0].users[0];
const require=createRequire(import.meta.url);
const source=readFileSync(new URL("PairformVault.sol",import.meta.url),"utf8").replace(/\r\n/g,"\n");
const probe=`pragma solidity 0.8.30;
import {PairformVaultFactory,PairformVault} from "./PairformVault.sol";
contract Probe {
 constructor(address trader,uint16 asset){
   bytes memory vaultCode=type(PairformVault).creationCode;
   PairformVaultFactory f=new PairformVaultFactory(keccak256(vaultCode));
   uint256 gasBefore=gasleft();
   PairformVault v=PairformVault(f.create(trader,vaultCode));
   uint256 createGas=gasBefore-gasleft();
   require(f.vaultFor(trader)==address(v) && f.count()==1);
   require(v.trader()==trader && v.totalSupply()==0);
   require(keccak256(bytes(v.name()))==keccak256(bytes("Imprint Trader Vault")));
   uint nav=v.totalAssets();
   (int64 equity,,)=v.margin(trader);
   bytes memory output=abi.encode(nav,equity,v.position(trader,asset),v.quoteDeposit(1000000),v.decimals(),createGas);
   assembly {return(add(output,32),mload(output))}
 }
}`;
const input={language:"Solidity",sources:{"PairformVault.sol":{content:source},"Probe.sol":{content:probe}},settings:{optimizer:{enabled:true,runs:1},viaIR:true,evmVersion:"paris",outputSelection:{"Probe.sol":{"Probe":["evm.bytecode.object"]}}}};
const result=JSON.parse(solc.compile(JSON.stringify(input),{import:path=>({contents:readFileSync(require.resolve(path),"utf8")})}));
for(const e of result.errors||[])if(e.severity==="error")throw Error(e.formattedMessage);
const args=AbiCoder.defaultAbiCoder().encode(["address","uint16"],[trader,asset]);
const data="0x"+result.contracts["Probe.sol"].Probe.evm.bytecode.object+args.slice(2);
const output=await rpc("eth_call",[{data,gas:"0xb71b00"},"latest"]);
const [assets,equity,position,shares,decimals,createGas]=AbiCoder.defaultAbiCoder().decode(["uint256","int64","int64","uint256","uint8","uint256"],output);
assert.equal(assets,0n);assert.equal(shares,10n**12n);assert.equal(decimals,12n);
const callBytes=Buffer.from(p.factory.encodeFunctionData("create",[trader,p.vaultCode]).slice(2),"hex");
const creationBound=createGas+BigInt(21000+callBytes.reduce((total,b)=>total+(b?16:4),0));
assert.ok(creationBound<3000000n,`Trader vault creation exceeds small block limit: ${creationBound}`);
console.log("Verified the Imprint Trader Vault share name, factory creation, trader registration, testnet margin/position reads and 1-USDC opening quote.",{trader,equity:String(equity),btcSize:String(position),vaultCreationGas:String(creationBound)});
const bridge=new Interface(["function enabledDestinationDexes(uint32) view returns(bool)"]);
const enabled=await rpc("eth_call",[{to:"0x0B80659a4076E9E93C7DbE0f10675A16a3e5C206",data:bridge.encodeFunctionData("enabledDestinationDexes",[0])},"latest"]);
assert.equal(bridge.decodeFunctionResult("enabledDestinationDexes",enabled)[0],true);
const readMarket = async id => rpc("eth_call",[{to:"0x"+id.toString(16).padStart(40,"0"),data:AbiCoder.defaultAbiCoder().encode(["uint32"],[asset])},"latest"]);
const [market,book,markPrice]=await Promise.all([readMarket(0x80a),readMarket(0x80e),readMarket(0x806)]);
const decoder=AbiCoder.defaultAbiCoder();
const [[coin,,sizeDecimals]]=decoder.decode(["tuple(string,uint32,uint8,uint8,bool)"],market);
const [bid,ask]=decoder.decode(["uint64","uint64"],book);
const [mark]=decoder.decode(["uint64"],markPrice);
assert.equal(coin,"BTC");assert.ok(sizeDecimals<=6n && mark>0n && bid>0n && ask>=bid);
console.log("Live perpetual metadata, best bid/ask, mark price and USDC bridge destination verified.");
