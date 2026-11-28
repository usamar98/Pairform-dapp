import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import solc from "solc";
import {build} from "esbuild";
import {getCreate2Address,id,keccak256} from "ethers";

const require=createRequire(import.meta.url);
const source=readFileSync(new URL("PairformVault.sol",import.meta.url),"utf8").replace(/\r\n/g,"\n");
const input={language:"Solidity",sources:{"PairformVault.sol":{content:source}},settings:{
  optimizer:{enabled:true,runs:1},viaIR:true,evmVersion:"paris",
  outputSelection:{"*":{"*":["abi","evm.bytecode.object","evm.deployedBytecode.object"]}}
}};
const result=JSON.parse(solc.compile(JSON.stringify(input),{import:path=>({contents:readFileSync(require.resolve(path),"utf8")})}));
for(const error of result.errors || [])if(error.severity==="error")throw Error(error.formattedMessage);
const {PairformVault:vault,PairformVaultFactory:factory}=result.contracts["PairformVault.sol"];
const proxy="0x4e59b44847b379578588920cA78FbF26c0B4956C";
const salt=id("Pairform independent testnet vaults v1");
const vaultCode="0x"+vault.evm.bytecode.object;
const code="0x"+factory.evm.bytecode.object+keccak256(vaultCode).slice(2);
const factoryAddress=getCreate2Address(proxy,salt,keccak256(code));
const entry=`
import {Interface,formatUnits,parseUnits,getAddress,isAddress,keccak256} from "ethers";
export {formatUnits,parseUnits,getAddress,isAddress,keccak256};
export const factoryAddress=${JSON.stringify(factoryAddress)}, proxy=${JSON.stringify(proxy)};
export const installData=${JSON.stringify(salt+code.slice(2))};
export const vaultCode=${JSON.stringify(vaultCode)};
export const runtimeHash=${JSON.stringify(keccak256("0x"+factory.evm.deployedBytecode.object))};
export const vault=new Interface(${JSON.stringify(vault.abi)});
export const factory=new Interface(${JSON.stringify(factory.abi)});
export const usdc=new Interface(["function approve(address,uint256) returns(bool)","function allowance(address,address) view returns(uint256)","function balanceOf(address) view returns(uint256)"]);
export const collateral="0x2B3370eE501B4a559b57D449569354196457D8Ab";
`;
await build({stdin:{contents:entry,resolveDir:fileURLToPath(new URL(".",import.meta.url))},
 outfile:fileURLToPath(new URL("../dist/vault-protocol.js",import.meta.url)),bundle:true,minify:true,format:"iife",
 globalName:"PairformProtocol",target:"es2022",legalComments:"eof"});
console.log("Testnet factory",factoryAddress,"creation bytes",(code.length-2)/2);
