import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../dist/wallet.js", import.meta.url), "utf8");
const account = "0x" + "1".repeat(40);
const anotherAccount = "0x" + "2".repeat(40);
const flush = () => new Promise(resolve => setImmediate(resolve));

function browser({ request, resume = false, legacy = false } = {}) {
  const window = new EventTarget();
  window.scrollTo = () => {};
  const document = new EventTarget();
  const elements = new Map();
  document.getElementById = id => {
    if (!elements.has(id)) {
      const element = new EventTarget();
      element.hidden = ["dashboard", "wallet-help", "wallet-mobile"].includes(id);
      element.focus = () => {};
      element.close = () => { element.open = false; };
      elements.set(id, element);
    }
    return elements.get(id);
  };
  const calls = [];
  const wallet = new EventEmitter();
  wallet.isMetaMask = true;
  wallet.request = ({method}) => {calls.push(method); return request(method);};
  if (request) {
    if (legacy) window.ethereum = wallet;
    else window.addEventListener("eip6963:requestProvider", () => {
      const event = new Event("eip6963:announceProvider");
      event.detail = {info:{rdns:"io.metamask"}, provider:wallet};
      window.dispatchEvent(event);
    });
  }
  const store = new Map(resume ? [["pairform.walletSession","1"]] : []);
  const sessionStorage = {getItem:k=>store.get(k), setItem:(k,v)=>store.set(k,v), removeItem:k=>store.delete(k)};
  runInNewContext(source, {window, document, Event, sessionStorage, location:{protocol:"https:",host:"pairform.example",pathname:"/"}, navigator:{userAgent:"Test"}});
  const get = document.getElementById;
  return {calls, wallet, store, get, click:id=>get(id).dispatchEvent(new Event("click"))};
}

test("first visit waits for approval, handles account changes and exits on revocation", async () => {
  let approve;
  const app = browser({request:()=>new Promise(resolve=>{approve=resolve;})});
  assert.deepEqual(app.calls, []);
  app.click("connect-wallet");
  app.click("connect-wallet");
  assert.deepEqual(app.calls, ["eth_requestAccounts"]);
  assert.ok(app.get("dashboard").hidden && app.get("connect-wallet").disabled);
  approve([account]);
  await flush();
  assert.equal(app.get("dashboard").hidden, false);
  app.wallet.emit("accountsChanged", [anotherAccount]);
  assert.equal(app.get("wallet-address").textContent, "0x2222…2222");
  app.wallet.emit("accountsChanged", []);
  assert.ok(app.get("dashboard").hidden);
  assert.equal(app.store.size, 0);
});

test("cancellation, pending requests, and missing wallets keep the entry screen available", async () => {
  for (const code of [4001,-32002]) {
    const app = browser({request:async()=>{throw {code};},legacy:true});
    app.click("connect-wallet");
    await flush();
    assert.ok(app.get("dashboard").hidden);
    assert.equal(app.get("connect-wallet").disabled, false);
    assert.match(app.get("wallet-status").textContent, code===4001?/canceled/:/already open/);
  }
  const app=browser();
  app.click("connect-wallet");
  assert.equal(app.get("wallet-help").hidden, false);
  assert.ok(app.get("dashboard").hidden);
});

test("reload validates current permission and exit ignores later account notifications", async () => {
  for (const accounts of [[], ["invalid"], [account]]) {
    const app = browser({request:async()=>accounts, resume:true});
    await flush();
    assert.deepEqual(app.calls, ["eth_accounts"]);
    assert.equal(app.get("dashboard").hidden, accounts[0]!==account);
    app.click("exit-wallet");
    app.wallet.emit("accountsChanged",[account]);
    assert.ok(app.get("dashboard").hidden);
    assert.equal(app.store.size, 0);
  }
});

test("a late approval cannot reopen a disconnected wallet", async () => {
  let approve;
  const app = browser({request:()=>new Promise(resolve=>{approve=resolve;})});
  app.click("connect-wallet");
  app.wallet.emit("disconnect");
  approve([account]);
  await flush();
  assert.ok(app.get("dashboard").hidden);
  assert.equal(app.store.size, 0);
});
