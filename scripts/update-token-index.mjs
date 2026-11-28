import {readFile, writeFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
import {setTimeout as sleep} from "node:timers/promises";

const shipped = new URL("../dist/", import.meta.url);
const window = {};
const context = {window, TextEncoder, TextDecoder, Uint8Array, AbortSignal, fetch, setTimeout};
for (const file of ["studio.js", "token-contract.js", "token-index.js"]) {
  runInNewContext(await readFile(new URL(file, shipped), "utf8"), context, {filename:file});
}
const api = window.PairformIndex;
const [input, output] = process.argv.slice(2);
if (!input || !output) throw Error("Pass a checkpoint JSON path (or '-' for first scan) and an output JSON path.");
const previous = input === "-" ? {} : JSON.parse(await readFile(input, "utf8"));
const bundled = input === "-" ? {} : JSON.parse(await readFile(new URL("token-directory.json", shipped), "utf8"));
// Leave time for the scheduled job to publish completed ranges after a prolonged RPC slowdown.
const deadline = input === "-" ? Infinity : Date.now() + 30 * 60 * 1000;
async function update(chain) {
  let start = input === "-" ? {chain, through:api.starts[chain], tokens:[]} : previous[chain];
  if (!api.validIndex(start, chain)) throw Error("Invalid starting checkpoint for " + chain);
  if (api.validIndex(bundled[chain], chain) && bundled[chain].through > start.through) start = bundled[chain];
  let completed = start;
  async function read(method, params) {
    for (let attempt = 0; ; attempt++) {
      try { return await api.rpc(chain, method, params); }
      catch (error) {
        if (attempt === 3 || /range|too many (results|logs)|response size/i.test(error.message) ||
            (method === "eth_getLogs" && /rate limit|HTTP 429/i.test(error.message) &&
              Number(params[0].toBlock)-Number(params[0].fromBlock) >= 50)) throw error;
        console.warn(chain, method, "retrying after", error.message);
        await sleep(1500 * 2 ** attempt);
      }
    }
  }
  let reported = start.through;
  try {
    completed = await api.scan(start, read, context.PairformContract, {active:() => Date.now() < deadline, onRange(index, target) {
      completed = index;
      if (index.through - reported >= 5000) {
        console.log(chain, "scanned through", index.through, "of", target);
        reported = index.through;
      }
    }});
  } catch (error) {
    if (input === "-") throw error;
    console.warn(chain, "will resume after block", completed.through, error.message);
  }
  console.log(chain, "through block", completed.through, "verified tokens", completed.tokens.length);
  return [chain, completed];
}
const entries = await Promise.all(Object.keys(api.starts).map(update));
await writeFile(output, JSON.stringify(Object.fromEntries(entries), null, 2) + "\n");
