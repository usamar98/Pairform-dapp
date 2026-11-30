import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {runInNewContext} from "node:vm";
import {VM} from "@ethereumjs/vm";
import {Common} from "@ethereumjs/common";
import {Block} from "@ethereumjs/block";
import {Address,bytesToHex,hexToBytes} from "@ethereumjs/util";
import {Interface,AbiCoder,ZeroAddress} from "ethers";
import solc from "solc";
import {runPass} from "./keeper-testnet.mjs";

const p=runInNewContext(readFileSync(new URL("../dist/vault-protocol.js",import.meta.url),"utf8")+";PairformProtocol",{TextEncoder,TextDecoder,Uint8Array});
const trader="0x2222222222222222222222222222222222222222", alice="0x1111111111111111111111111111111111111111", bob="0x4444444444444444444444444444444444444444";
const bridge="0x0B80659a4076E9E93C7DbE0f10675A16a3e5C206",writer="0x3333333333333333333333333333333333333333";
const addr=n=>"0x"+n.toString(16).padStart(40,"0"), coder=AbiCoder.defaultAbiCoder();
const mockSource=`pragma solidity ^0.8.30;
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
contract Cash is ERC20 {constructor() ERC20("Test","USDC"){} function mint(address to,uint n) external {_mint(to,n);}}
contract Reader {mapping(bytes=>bytes) values;
function set(bytes memory k,bytes memory v) external{values[k]=v;}
fallback(bytes calldata k) external returns(bytes memory){return values[k];}}
contract Bridge {function newCoreAccountFee() external pure returns(uint64){return 0;}
function deposit(uint n,uint32) external{Cash(0x2B3370eE501B4a559b57D449569354196457D8Ab).transferFrom(msg.sender,address(this),n);}}
contract Writer {bytes public last;function sendRawAction(bytes calldata b) external {last=b;}}`;
const require=createRequire(import.meta.url);
const compiled=JSON.parse(solc.compile(JSON.stringify({language:"Solidity",sources:{"Mocks.sol":{content:mockSource}},
 settings:{optimizer:{enabled:true,runs:1},evmVersion:"paris",outputSelection:{"*":{"*":["abi","evm.deployedBytecode.object"]}}}}),
 {import:key=>({contents:readFileSync(require.resolve(key),"utf8")})}));
const mocks=compiled.contracts["Mocks.sol"];
async function fixture(id=998){
  const common=Common.custom({chainId:id});
  const vm=await VM.create({common}); let timestamp=2000000n;
  async function raw(to,data,from=alice){
    const block=Block.fromBlockData({header:{timestamp}},{common});
    const r=await vm.evm.runCall({block,caller:Address.fromString(from),to:to?Address.fromString(to):undefined,data:hexToBytes(data),gasLimit:15000000n});
    if(r.execResult.exceptionError)throw Error("reverted "+bytesToHex(r.execResult.returnValue));
    return {address:r.createdAddress?.toString(),out:bytesToHex(r.execResult.returnValue)};
  }
  async function call(to,abi,fn,args=[],from=alice){
    const {out}=await raw(to,abi.encodeFunctionData(fn,args),from);
    const result=abi.decodeFunctionResult(fn,out);return result.length===1?result[0]:result;
  }
  async function mock(to,key){
    const artifact=mocks[key];await vm.stateManager.putContractCode(Address.fromString(to),hexToBytes("0x"+artifact.evm.deployedBytecode.object));
    return new Interface(artifact.abi);
  }
  const factory=(await raw(null,"0x"+p.installData.slice(66))).address;
  const cash=await mock(p.collateral,"Cash"), wr=await mock(writer,"Writer");
  await mock(bridge,"Bridge");
  for(const n of [0x800,0x801,0x803,0x806,0x80a,0x80e,0x80f,0x810])await mock(addr(n),"Reader");
  const reader=new Interface(mocks.Reader.abi);
  async function set(n,input,args,output,result){
    await call(addr(n),reader,"set",[coder.encode(input,args),coder.encode(output,result)]);
  }
  const exists=user=>set(0x810,["address"],[user],["bool"],[true]);
  await exists(trader);
  const vault=await call(factory,p.factory,"create",[trader,p.vaultCode]);
  await exists(vault);
  const margin=(user,equity,gross=0)=>set(0x80f,["uint32","address"],[0,user],["int64","uint64","uint64","int64"],[equity,0,gross,equity]);
  const spot=n=>set(0x801,["address","uint64"],[vault,0],["uint64","uint64","uint64"],[n,0,0]);
  const withdraw=n=>set(0x803,["address"],[vault],["uint64"],[n]);
  const position=(user,n)=>set(0x800,["address","uint16"],[user,0],["int64","uint64","int64","uint32","bool"],[n,0,0,1,false]);
  await margin(vault,0);await margin(trader,1000000000);await spot(0);await withdraw(0);
  await position(vault,0);await position(trader,1000);
  await set(0x80a,["uint32"],[0],["tuple(string,uint32,uint8,uint8,bool)"],[["BTC",0,5,20,false]]);
  await set(0x806,["uint32"],[0],["uint64"],[600000]);
  await set(0x80e,["uint32"],[0],["uint64","uint64"],[599990,600010]);
  const v=(fn,args=[],from=alice)=>call(vault,p.vault,fn,args,from);
  const mint=(to,n)=>call(p.collateral,cash,"mint",[to,n]);
  const deposit=async(user,n)=>{await mint(user,n);await call(p.collateral,cash,"approve",[vault,n],user);return v("deposit",[n,0],user);};
  return {v,call,factory,vault,margin,spot,withdraw,position,mint,deposit,wr,vm,tick:n=>{timestamp+=BigInt(n);}};
}
test("testnet factory registers one vault per active trader and refuses chain 999",async()=>{
  const t=await fixture();
  assert.equal(await t.call(t.factory,p.factory,"count"),1n);
  assert.equal(await t.call(t.factory,p.factory,"vaultFor",[trader]),t.vault);
  assert.equal(await t.v("name"),"Imprint Trader Vault");
  await assert.rejects(t.call(t.factory,p.factory,"create",[trader,p.vaultCode]));
  await assert.rejects(t.call(t.factory,p.factory,"create",[ZeroAddress,p.vaultCode]));
  await assert.rejects(t.call(t.factory,p.factory,"create",[bob,"0x1234"]));
  await assert.rejects(fixture(999));
});
test("registry keeper confirms funding and submits both entry and exit orders through the compiled vault",async()=>{
  const t=await fixture();
  await t.deposit(alice,100000000n);
  await t.v("allocate",[100000000n]);
  await t.margin(t.vault,100000000);
  let leaderOpen=true;
  const reg=name=>(...args)=>t.call(t.factory,p.factory,name,args);
  const adapter={interface:p.vault};
  for(const name of ["trader","movement","movementArrived","exitNeedsCollateral","head","exitCount","margin","position","targetPosition"]){
    adapter[name]=(...args)=>t.v(name,args);
  }
  for(const name of ["confirmMovement","syncMarket"]){
    const method=async(...args)=>{
      assert.equal(args.pop().chainId,998);
      await t.v(name,args,bob);
      return {hash:"0x01",wait:async()=>({status:1})};
    };
    method.staticCall=async(...args)=>{
      const {from}=args.pop();
      await t.vm.stateManager.checkpoint();
      try{return await t.v(name,args,from);}finally{await t.vm.stateManager.revert();}
    };
    adapter[name]=method;
  }
  const options={epoch:0,log:()=>{},signer:{address:bob},
    provider:{send:()=>"0x3e6",getBalance:()=>10n**18n,getTransactionCount:()=>0,
      getCode:async()=>bytesToHex(await t.vm.stateManager.getContractCode(Address.fromString(t.factory)))},
    factory:{vaultFor:reg("vaultFor"),vaults:reg("vaults"),count:reg("count")},vaultAt:()=>adapter,
    getInfo:async body=>body.type==="metaAndAssetCtxs"
      ? [{universe:[{name:"BTC",szDecimals:5}]},[{markPx:"60000"}]]
      : {assetPositions:((body.user===trader)===leaderOpen)?[{position:{coin:"BTC"}}]:[]}};
  await runPass(options);
  assert.equal(await t.v("movement"),0n);
  const order=async()=>coder.decode(["uint32","bool","uint64","uint64","bool","uint8","uint128"],
    "0x"+(await t.call(writer,t.wr,"last")).slice(10));
  await runPass(options);
  const entry=await order();
  assert.equal(entry[1],true);assert.equal(entry[3],100000n);
  // The venue reports a fill, then the leader exits the market before the next scan.
  leaderOpen=false;t.tick(100);
  await t.position(t.vault,100);await t.position(trader,0);await t.margin(t.vault,100000000,60000000);
  await runPass(options);
  const close=await order();
  assert.equal(close[1],false);assert.equal(close[3],100000n);assert.equal(close[4],true);
});
test("share prices track actual cash, gains and losses, and redemptions pay holders",async()=>{
  const t=await fixture();const initial=await t.deposit(alice,100000000n);
  assert.equal(initial,100000000000000n);
  await t.mint(t.vault,20000000n);
  const quote=await t.v("quoteDeposit",[120000000n]);await t.deposit(bob,120000000n);
  assert.equal(await t.v("balanceOf",[bob]),quote);
  await t.margin(t.vault,-20000000);
  assert.equal(await t.v("totalAssets"),220000000n);
  const exitQuote=await t.v("quoteRedeem",[initial]);
  await assert.rejects(t.v("redeem",[initial,exitQuote+1n]));
  await t.v("redeem",[initial,exitQuote]);assert.equal(await t.v("balanceOf",[alice]),0n);
});
test("Core movements wait for arrival; queued shares settle only against received EVM USDC",async()=>{
  const t=await fixture(),shares=await t.deposit(alice,100000000n);
  await assert.rejects(t.v("allocate",[100000000],bob));
  await t.v("allocate",[100000000]);
  await assert.rejects(t.v("totalAssets"));await assert.rejects(t.v("confirmMovement"));
  await t.margin(t.vault,100000000); await t.v("confirmMovement");
  await assert.rejects(t.v("redeem",[shares,0]));
  await t.v("requestExit",[shares]);await assert.rejects(t.v("cancelExit",[0],bob));
  await assert.rejects(t.v("settleNext"));assert.equal(await t.v("head"),0n);
  await t.withdraw(100000000);await t.v("recall",[],bob);await assert.rejects(t.v("confirmMovement"));
  await t.withdraw(0);await t.margin(t.vault,0);await t.spot(10000000000n);await t.v("confirmMovement");
  await t.v("recall",[],bob);await assert.rejects(t.v("confirmMovement"));await t.spot(0);
  await t.mint(t.vault,100000000);await t.v("confirmMovement");await t.v("settleNext",[],bob);
  assert.equal(await t.v("queuedShares"),0n);assert.equal(await t.v("totalSupply"),0n);
  assert.equal(await t.v("freeCash"),0n);assert.equal(await t.v("claimable",[alice]),100000000n);
  await assert.rejects(t.v("claim",[],bob));await t.v("claim");assert.equal(await t.v("reserved"),0n);
});
test("mirror orders scale signed positions, honor book precision, and only reduce during exits",async()=>{
  const t=await fixture();const shares=await t.deposit(alice,100000000n);
  await t.margin(t.vault,200000000,0);await t.margin(trader,500000000,1000000000);
  assert.equal(await t.v("targetPosition",[0]),200n);
  await t.v("syncMarket",[0],bob);
  function order(raw){assert.ok(raw.startsWith("0x01000001"));return coder.decode(["uint32","bool","uint64","uint64","bool","uint8","uint128"],"0x"+raw.slice(10));}
  let args=order(await t.call(writer,t.wr,"last"));
  assert.equal(args[1],true);assert.equal(args[2],6000100000000n);assert.equal(args[3],200000n);assert.equal(args[5],3n);
  await assert.rejects(t.v("syncMarket",[0]));await t.position(t.vault,200);t.tick(100);
  await t.v("requestExit",[shares]);await t.v("syncMarket",[0],bob);args=order(await t.call(writer,t.wr,"last"));
  assert.equal(args[1],false);assert.equal(args[4],true);
  await t.v("cancelExit",[0]);assert.equal(await t.v("balanceOf",[alice]),shares);
});
test("a cash-covered exit leaves the short target active and reserves only the claimant's payout",async()=>{
  const t=await fixture();
  await t.deposit(alice,100000000n);
  await t.position(trader,-1000);await t.margin(t.vault,100000000);
  await t.v("requestExit",[10n**12n]);
  assert.equal(await t.v("exitNeedsCollateral"),false);
  assert.equal(await t.v("targetPosition",[0]),-100n);
  await assert.rejects(t.v("recall",[],bob));
  const due=await t.v("quoteRedeem",[10n**12n]);
  await t.v("settleNext",[],bob);
  assert.equal(await t.v("claimable",[alice]),due);
  assert.equal(await t.v("freeCash"),100000000n-due);
  const remaining=await t.v("totalAssets");
  await t.v("claim");
  assert.equal(await t.v("totalAssets"),remaining);
});
