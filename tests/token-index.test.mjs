import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const window = {};
const context = {window, TextEncoder, TextDecoder, Uint8Array};
for (const file of ["studio.js","token-contract.js","token-index.js","tokenized.js"]) {
  runInNewContext(readFileSync(new URL("../dist/"+file,import.meta.url),"utf8"),context);
}
const api = window.PairformIndex, encoder = context.PairformContract;
const chain = "0x3e7", start = api.starts[chain], hex = n => "0x"+n.toString(16);
const fresh = () => ({chain, through:start, tokens:[]});
const a = n => "0x"+n.repeat(40), hash = n => "0x"+n.repeat(64);
const topic = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const log = {address:a("a"), transactionHash:hash("b"), blockNumber:hex(start+1), blockHash:hash("c"),
  topics:[topic,hash("0"),"0x"+"0".repeat(24)+a("1").slice(2)], data:"0x"+(100n*10n**18n).toString(16).padStart(64,"0")};
const transaction = {hash:log.transactionHash, blockNumber:log.blockNumber, blockHash:log.blockHash, from:a("1"), to:null,
  input:encoder.encode("Linked trader","PAIR","100",a("2"))};
const receipt = {status:"0x1", transactionHash:transaction.hash, blockHash:transaction.blockHash, contractAddress:log.address};
function fixture({logs=[log], tx=transaction, confirmation=receipt, head=start+3}={}) {
  return async (method,params) => {
    if (method==="eth_blockNumber") return hex(head);
    if (method==="eth_getLogs") {
      const q=params[0];
      assert.equal(q.topics[1],hash("0"));
      return logs.filter(l => Number(l.blockNumber)>=Number(q.fromBlock) && Number(l.blockNumber)<=Number(q.toBlock));
    }
    if (method==="eth_getTransactionByHash") return tx;
    assert.equal(method,"eth_getTransactionReceipt");
    return confirmation;
  };
}
test("the public index finds a confirmed wallet-linked deployment without issuer history",async()=>{
  const index=await api.scan(fresh(),fixture({logs:[log,log]}),encoder);
  assert.equal(index.through,start+1);
  assert.equal(index.tokens.length,1);
  assert.deepEqual({...index.tokens[0]},{trader:a("2"),contract:a("a"),name:"Linked trader",symbol:"PAIR",tx:transaction.hash,block:start+1});
  assert.equal(api.validIndex(index,chain),true);
});
test("unrelated, reverted, unlinked and malformed deployments stay out",async()=>{
  for (const args of [{tx:{...transaction,to:a("3")}}, {tx:{...transaction,input:transaction.input+"00"}},
    {tx:{...transaction,input:encoder.encode("Old","OLD","100",a("0"))}}, {tx:{...transaction,from:a("4")}},
    {confirmation:{...receipt,status:"0x0"}},{confirmation:{...receipt,contractAddress:a("3")}},
    {logs:[{...log,removed:true}]},{logs:[{...log,data:"0x"+"0".repeat(63)+"1"}]}]) {
    assert.equal((await api.scan(fresh(),fixture(args),encoder)).tokens.length,0);
  }
});
test("failed or inconsistent RPC reads never advance past the affected range",async()=>{
  for (const inputs of [{tx:null},{confirmation:null},{tx:{...transaction,blockHash:hash("d")}}]) {
    const accepted=[];
    await assert.rejects(api.scan(fresh(),fixture(inputs),encoder,{onRange:r=>accepted.push(r)}));
    assert.equal(accepted.length,0);
  }
});
test("an interrupted scan resumes after the last complete range and adapts to smaller RPC limits",async()=>{
  const read=fixture({head:start+130,logs:[]});
  const windows=[];
  const limited=async(method,params)=>{
    if(method==="eth_getLogs"){
      const {fromBlock,toBlock}=params[0];
      if(Number(toBlock)-Number(fromBlock)>=50)throw Error("query exceeds max block range");
      windows.push([Number(fromBlock),Number(toBlock)]);
    }
    return read(method,params);
  };
  const partial=await api.scan(fresh(),limited,encoder,{active:()=>windows.length<1});
  const completed=await api.scan(partial,limited,encoder);
  assert.equal(windows[0][0],start+1);
  for (let i=1;i<windows.length;i++)assert.equal(windows[i][0],windows[i-1][1]+1);
  assert.equal(completed.through,start+128);
});
test("display groups different issuers and networks under the right trader and filters contracts",async()=>{
  const base=(await api.scan(fresh(),fixture(),encoder)).tokens[0];
  const testnet={...base,contract:a("4"),symbol:"DEMO"};
  const indexes={[chain]:{tokens:[base,{...base,contract:a("5"),trader:a("6")}]}, "0x3e6":{tokens:[testnet]}};
  const groups=window.PairformTokenized.groups;
  assert.equal(groups(indexes,"all","").length,2);
  assert.equal(groups(indexes,"all",a("2"))[0][1].length,2);
  assert.equal(groups(indexes,"0x3e6","demo")[0][1][0].contract,testnet.contract);
  assert.equal(groups(indexes,chain,"demo").length,0);
  assert.equal(groups(indexes,"all",a("5"))[0][0],a("6"));
});
test("malformed shared checkpoints cannot inject explorer destinations or duplicate contracts",async()=>{
  const verified=await api.scan(fresh(),fixture(),encoder);
  const row=verified.tokens[0];
  for(const tokens of [[{...row,contract:'javascript:example'}],[row,row],[{...row,trader:a("0")}],[{...row,block:verified.through+1}]]){
    assert.equal(api.validIndex({...verified,tokens},chain),false);
  }
});
test("contract links use the deployed network's address viewer",()=>{
  const {contractUrl}=window.PairformStudio;
  assert.equal(contractUrl("0x3e7",a("a")),"https://hyperevmscan.io/address/"+a("a"));
  assert.equal(contractUrl("0x3e6",a("a")),"https://thirdweb.com/HyperEVM-testnet/"+a("a"));
  assert.throws(()=>contractUrl("0x1",a("a")));
  assert.throws(()=>contractUrl("0x3e7","https://example.com"));
});
