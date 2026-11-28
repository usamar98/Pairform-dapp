import assert from "node:assert/strict";
import test from "node:test";
import {AbiCoder, ZeroAddress, id, zeroPadValue} from "ethers";
import {verifyLaunch} from "./verify-project-launch.mjs";

const abi=AbiCoder.defaultAbiCoder();
const addr=n=>"0x"+String(n).padStart(40,"0");
const tx="0x"+"12".repeat(32), pool="0x"+"34".repeat(32);
const factory=addr(1),token=addr(2),creator=addr(3);
const event=id("TokenLaunched(address,address,bytes32,uint256,address,bool,uint256,int24,address,bool,uint256,uint256)");
function rpc({chain="0x1863d",status="0x1",emitter=factory,name="Pairform"}={}){
  return async(method,params)=>{
    if(method==="eth_chainId")return chain;
    if(method==="eth_getTransactionReceipt")return {transactionHash:tx,status,logs:[{address:emitter,
      topics:[event,zeroPadValue(token,32),zeroPadValue(creator,32),pool],
      data:abi.encode(["uint256","address","bool","uint256","int24","address","bool","uint256","uint256"],[0,ZeroAddress,true,10n**27n,0,creator,false,0,0])}]};
    assert.equal(method,"eth_call");
    if(params[0].to!==token)return abi.encode(["address"],[factory]);
    return abi.encode(["string"],[params[0].data===id("name()").slice(0,10)?name:"EXAMPLE"]);
  };
}
test("project market record is bound to the Elysium factory, creator, receipt and token",async()=>{
  assert.deepEqual(await verifyLaunch(tx,creator,rpc()),{chainId:99901,launch:{token,creator,symbol:"EXAMPLE",transaction:tx}});
  await assert.rejects(verifyLaunch(tx,creator,rpc({chain:"0x3e6"})),/Elysium/);
  await assert.rejects(verifyLaunch(tx,creator,rpc({status:"0x0"})),/receipt/);
  await assert.rejects(verifyLaunch(tx,addr(4),rpc()),/creator/);
  await assert.rejects(verifyLaunch(tx,creator,rpc({emitter:addr(4)})),/Montra/);
  await assert.rejects(verifyLaunch(tx,creator,rpc({name:"Another token"})),/identity/);
});
