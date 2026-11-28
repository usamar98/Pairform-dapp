import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {VM} from "@ethereumjs/vm";
import {Address,hexToBytes,bytesToHex} from "@ethereumjs/util";
import {Interface} from "ethers";

const encoder=runInNewContext(readFileSync(new URL("../dist/token-contract.js",import.meta.url),"utf8")+"; PairformContract",{TextEncoder,TextDecoder,Uint8Array});
const owner=Address.fromString("0x"+"1".repeat(40));
const reference=Address.fromString("0x"+"2".repeat(40));
const abi=new Interface(["function name() view returns(string)","function symbol() view returns(string)","function decimals() view returns(uint8)","function totalSupply() view returns(uint256)","function balanceOf(address) view returns(uint256)","function referenceWallet() view returns(address)","function transfer(address,uint256) returns(bool)"]);
async function create(vm,supply){
  const data=encoder.encode("Pairform Δ","PAIR",supply,reference.toString());
  return vm.evm.runCall({caller:owner,data:hexToBytes(data),gasLimit:5000000n});
}
test("production encoder deploys the exact fixed supply, metadata and transferable balances in an EVM",async()=>{
  const vm=await VM.create(),result=await create(vm,"1000000");
  assert.equal(result.execResult.exceptionError,undefined);
  const to=result.createdAddress;
  assert.ok(to);
  async function call(name,args=[]){
    const result=await vm.evm.runCall({to,caller:owner,data:hexToBytes(abi.encodeFunctionData(name,args)),gasLimit:200000n});
    assert.equal(result.execResult.exceptionError,undefined);
    return abi.decodeFunctionResult(name,bytesToHex(result.execResult.returnValue))[0];
  }
  assert.equal(await call("name"),"Pairform Δ");
  assert.equal(await call("symbol"),"PAIR");
  assert.equal(await call("decimals"),18n);
  const supply=1000000n*10n**18n;
  assert.equal(await call("totalSupply"),supply);
  assert.equal(await call("referenceWallet"),reference.toString());
  assert.equal(await call("balanceOf",[owner.toString()]),supply);
  assert.equal(await call("transfer",[reference.toString(),12n]),true);
  assert.equal(await call("balanceOf",[reference.toString()]),12n);
  assert.equal(await call("balanceOf",[owner.toString()]),supply-12n);
  assert.equal(await call("totalSupply"),supply);
});
test("the on-chain constructor enforces supply bounds",async()=>{
  const vm=await VM.create();
  for(const supply of ["0","1000000000001"]) assert.ok((await create(vm,supply)).execResult.exceptionError);
});
