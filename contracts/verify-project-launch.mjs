import {pathToFileURL} from "node:url";
import {Interface, ZeroAddress, ZeroHash, encodeBytes32String, getAddress, isHexString} from "ethers";

// Montra's published Elysium registry and LaunchFactory ABI.
// https://montraxyz.com/docs/contracts and https://montraxyz.com/docs/abis/LaunchFactory.json
const registry="0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7";
const abi=new Interface([
  "function get(bytes32) view returns (address)",
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "event TokenLaunched(address indexed token,address indexed creator,bytes32 indexed poolId,uint256 configId,address quote,bool quoteIsCurrency0,uint256 supply,int24 startTick,address feeRecipient,bool feeLocked,uint256 firstBuyIn,uint256 firstBuyOut)"
]);
async function read(method,params){
  const response=await fetch("https://rpc.elysium.kinetiq.xyz",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error("Elysium RPC returned HTTP "+response.status);
  const answer=await response.json();
  if(answer.error)throw Error(answer.error.message);
  return answer.result;
}

export async function verifyLaunch(hash,expectedCreator,rpc=read){
  if(!isHexString(hash,32))throw Error("Supply the confirmed Elysium launch transaction hash.");
  const creator=getAddress(expectedCreator);
  if(creator===ZeroAddress)throw Error("Supply the creator wallet used on Montra.");
  if(BigInt(await rpc("eth_chainId",[]))!==99901n)throw Error("Expected Elysium mainnet.");
  const receipt=await rpc("eth_getTransactionReceipt",[hash]);
  if(receipt?.status!=="0x1" || receipt.transactionHash?.toLowerCase()!==hash.toLowerCase())throw Error("Successful launch receipt unavailable.");
  async function call(to,method,args=[]){
    const raw=await rpc("eth_call",[{to,data:abi.encodeFunctionData(method,args)},"latest"]);
    return abi.decodeFunctionResult(method,raw)[0];
  }
  const factory=await call(registry,"get",[encodeBytes32String("factory")]);
  if(factory===ZeroAddress)throw Error("Montra factory unavailable.");
  const topic=abi.getEvent("TokenLaunched").topicHash;
  const events=receipt.logs.filter(log=>!log.removed && getAddress(log.address)===factory && log.topics[0]===topic)
    .map(log=>abi.parseLog(log).args).filter(event=>event.creator===creator);
  if(events.length!==1 || events[0].token===ZeroAddress || events[0].poolId===ZeroHash || events[0].supply===0n)
    throw Error("Expected one Montra pool launch from the specified creator.");
  const token=events[0].token;
  const [name,symbol]=await Promise.all([call(token,"name"),call(token,"symbol")]);
  if(name!=="Pairform" || !symbol.trim())throw Error("The launched token does not match the Pairform project identity.");
  return {chainId:99901,launch:{token,creator,symbol,transaction:hash.toLowerCase()}};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(await verifyLaunch(...process.argv.slice(2)),null,2));}
  catch(error){console.error(error.message);process.exitCode=1;}
}
