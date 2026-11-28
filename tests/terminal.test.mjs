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
const testHash="0x"+"a".repeat(64);
const testContract="0x"+"d".repeat(40);
const blockHash="0x"+"c".repeat(64);
const encoder=runInNewContext(readFileSync(new URL("../dist/token-contract.js",import.meta.url),"utf8")+";PairformContract",{TextEncoder,TextDecoder,Uint8Array});
const data=encoder.encode("Pairform Δ","PAIR","125000",owner);
const creation={hash:testHash,blockHash,to:null,from:owner,input:data};
const confirmation={status:"0x1",blockHash,transactionHash:testHash,contractAddress:testContract};
function rpcFixture(tx,receipt){
  return async (network,method,params)=>{
    assert.equal(network.id,"0x3e6");assert.deepEqual([...params],[testHash]);
    if(method==="eth_getTransactionByHash")return tx;
    assert.equal(method,"eth_getTransactionReceipt");return receipt;
  };
}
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

test("account metrics retain reported zeroes, signed positions and unknown P&L",()=>{
  const raw={marginSummary:{accountValue:"0",totalNtlPos:"12",totalMarginUsed:"0"},assetPositions:[],withdrawable:"0",time:42};
  const empty=feed.parseAccount(raw);
  assert.equal(empty.equity,0);assert.equal(empty.withdrawable,0);assert.equal(empty.pnl,0);
  raw.assetPositions=[{position:{coin:"BTC",szi:"-2",positionValue:"12",unrealizedPnl:"-0.25"}},{position:{coin:"ETH",szi:"0"}}];
  const active=feed.parseAccount(raw);
  assert.equal(active.positions.length,1);assert.equal(active.positions[0].size,-2);assert.equal(active.pnl,-0.25);
  delete raw.assetPositions[0].position.unrealizedPnl;delete raw.withdrawable;
  assert.equal(feed.parseAccount(raw).pnl,null);assert.equal(feed.parseAccount(raw).withdrawable,null);
  assert.throws(()=>feed.parseAccount({...raw,assetPositions:undefined}));
  assert.throws(()=>feed.parseAccount({...raw,marginSummary:{accountValue:""}}));
});

test("market cards aggregate only reported readings and select the highest volume",()=>{
  const totals=feed.marketTotals([{symbol:"A",volume:0,oi:18,change:1},{symbol:"B",volume:22,oi:null,change:0},{symbol:"C",volume:null,oi:0,change:null}]);
  assert.deepEqual({...totals.volume},{value:22,count:2});assert.deepEqual({...totals.interest},{value:18,count:2});
  assert.equal(totals.leader.symbol,"B");assert.equal(totals.gainers,1);assert.equal(totals.movers,2);
  assert.equal(feed.marketTotals([]).volume.value,null);assert.equal(feed.marketTotals([]).leader,null);
  const block=feed.parseBlock({result:{hash:blockHash,number:"0x20",timestamp:"0x42",gasUsed:"0x2",gasLimit:"0x4",baseFeePerGas:"0x0",transactions:[]}});
  assert.equal(block.gas/block.gasLimit,0.5);assert.equal(block.baseFee,0);assert.equal(block.count,0);
});

test("native HYPE balances retain wei precision and distinguish a failed RPC read from zero",()=>{
  assert.equal(feed.nativeBalance({result:"0x0"}),"0");
  assert.equal(feed.nativeBalance({result:"0x1"}),"0.000000000000000001");
  assert.equal(feed.nativeBalance({result:"0x"+(1000n*10n**18n).toString(16)}),"1,000");
  assert.throws(()=>feed.nativeBalance({error:{code:-32000}}));
  assert.throws(()=>feed.nativeBalance({result:"0x"}));
});

test("confirmed reference-token balances use the deployment chain and preserve 18 decimals",async()=>{
  for(const chain of ["0x3e6","0x3e7"]){
    const balance=await studio.tokenBalance(chain,testContract,owner,async(network,method,params)=>{
      assert.equal(network.id,chain);assert.equal(method,"eth_call");assert.equal(params[1],"latest");
      assert.equal(params[0].to,testContract);assert.equal(params[0].data,"0x70a08231"+owner.slice(2).padStart(64,"0"));
      return "0x"+(1001n*10n**18n+3n).toString(16).padStart(64,"0");
    });
    assert.equal(balance,"1,001.000000000000000003");
  }
  assert.equal(await studio.tokenBalance(undefined,testContract,owner,async()=>"0x"+"0".repeat(64)),"0");
  await assert.rejects(studio.tokenBalance("0x3e6",testContract,owner,async()=>"0x"),/unavailable/);
});

test("mainnet promotion recovers all settings from the confirmed test even without browser history",async()=>{
  const proof=await studio.verifiedTest(testHash,owner,encoder,rpcFixture(creation,confirmation));
  assert.deepEqual({...proof.token},{name:"Pairform Δ",symbol:"PAIR",supply:"125000",reference:owner});
  assert.equal(proof.data,data);assert.equal(proof.contract,testContract);
  assert.equal(studio.networkFor(undefined).id,"0x3e6");
  assert.throws(()=>studio.networkFor("0x1"),/Unsupported/);
});
test("a pending, failed, unrelated, or noncanonical test cannot be promoted",async()=>{
  for(const [tx,receipt] of [[creation,null],[null,confirmation],[creation,{...confirmation,status:"0x0"}],
    [{...creation,from:testContract},confirmation],[{...creation,to:testContract},confirmation],
    [{...creation,input:data+"00"},confirmation],[{...creation,input:"0x60ff"},confirmation],
    [creation,{...confirmation,transactionHash:blockHash}],[creation,{...confirmation,blockHash:testHash}]]){
    await assert.rejects(studio.verifiedTest(testHash,owner,encoder,rpcFixture(tx,receipt)));
  }
});
test("mainnet submission is bound to the verified data, current review, chain and issuer",async()=>{
  const proof=await studio.verifiedTest(testHash,owner,encoder,rpcFixture(creation,confirmation));
  const review={chainId:"0x3e7",owner,data,source:proof};
  const sends=[];let network="0x3e6",account=owner;
  const wallet={get account(){return account;},request:async req=>{
    if(req.method==="eth_chainId")return network;
    if(req.method==="eth_accounts")return [account];
    assert.equal(req.method,"eth_sendTransaction");sends.push(req.params[0]);return testHash;
  }};
  await assert.rejects(studio.sendReviewed(wallet,review),/mainnet/);
  network="0x3e7";account=testContract;
  await assert.rejects(studio.sendReviewed(wallet,review),/account changed/i);
  account=owner;
  await assert.rejects(studio.sendReviewed(wallet,{...review,source:null}),/Verify/);
  await assert.rejects(studio.sendReviewed(wallet,{...review,data:data+"00"}),/Verify/);
  await assert.rejects(studio.sendReviewed(wallet,review,()=>false),/review/i);
  assert.equal(sends.length,0);
  assert.equal(await studio.sendReviewed(wallet,review),testHash);
  assert.deepEqual({...sends[0]},{from:owner,data,value:"0x0",chainId:"0x3e7"});
});
test("adding an unknown mainnet supplies chain 999 metadata and requires a separate deployment action",async()=>{
  const calls=[];
  const wallet={request:async req=>{
    calls.push(req);
    if(calls.length===1)throw Object.assign(Error("unknown chain"),{code:4902});
  }};
  await studio.switchNetwork(wallet,studio.networkFor("0x3e7"));
  assert.deepEqual(calls.map(r=>r.method),["wallet_switchEthereumChain","wallet_addEthereumChain","wallet_switchEthereumChain"]);
  const info=calls[1].params[0];
  assert.equal(info.chainId,"0x3e7");assert.equal(info.rpcUrls[0],"https://rpc.hyperliquid.xyz/evm");
  assert.equal(info.nativeCurrency.symbol,"HYPE");assert.equal(info.blockExplorerUrls[0],"https://hyperevmscan.io");
});

const confirmedToken={owner,contract:testContract,symbol:"PAIR",state:"confirmed"};
function importWallet(chain,{switchTo,watchResult=true,switchError}={}) {
  const calls=[];
  const wallet={account:owner,async request({method,params}) {
    calls.push({method,params});
    if(method==="eth_chainId")return chain;
    if(method==="wallet_switchEthereumChain"){
      if(switchError)throw switchError;
      chain=switchTo ?? params[0].chainId;return null;
    }
    assert.equal(method,"wallet_watchAsset");return watchResult;
  }};
  return {wallet,calls};
}
test("MetaMask imports the confirmed contract on its deployment chain, including legacy testnet rows",async()=>{
  for(const chainId of [undefined,"0x3e6","0x3e7"]){
    const target=chainId ?? "0x3e6";
    const {wallet,calls}=importWallet(target);
    assert.equal(await studio.watchToken(wallet,{...confirmedToken,chainId}),true);
    assert.deepEqual(calls.map(c=>c.method),["eth_chainId","wallet_watchAsset"]);
    assert.deepEqual(JSON.parse(JSON.stringify(calls[1].params)),{type:"ERC20",options:{address:testContract,symbol:"PAIR",decimals:18}});
  }
});
test("token import waits for the requested network, handles cancellation, and is retryable",async()=>{
  const mainnetToken={...confirmedToken,chainId:"0x3e7"};
  const {wallet,calls}=importWallet("0x3e6",{watchResult:false});
  assert.equal(await studio.watchToken(wallet,mainnetToken),false);
  assert.deepEqual(calls.map(c=>c.method),["eth_chainId","wallet_switchEthereumChain","eth_chainId","wallet_watchAsset"]);
  assert.equal(calls[1].params[0].chainId,"0x3e7");
  for(const options of [{switchTo:"0x1"},{switchError:Object.assign(Error("user canceled"),{code:4001})}]){
    const attempt=importWallet("0x3e6",options);
    await assert.rejects(studio.watchToken(attempt.wallet,mainnetToken));
    assert.ok(!attempt.calls.some(c=>c.method==="wallet_watchAsset"));
  }
});
test("incomplete deployments, invalid addresses and expired wallet sessions cannot trigger an import",async()=>{
  for(const change of [{state:"pending"},{state:"reverted"},{contract:null},{contract:"0x"+"0".repeat(40)},{owner:testContract},{chainId:"0x1"}]){
    const {wallet,calls}=importWallet("0x3e6");
    await assert.rejects(studio.watchToken(wallet,{...confirmedToken,...change}));
    assert.equal(calls.length,0);
  }
  const {wallet,calls}=importWallet("0x3e6");
  let current=true;
  await assert.rejects(studio.watchToken(wallet,confirmedToken,()=>{const previous=current;current=false;return previous;}));
  assert.ok(!calls.some(c=>c.method==="wallet_watchAsset"));
});
