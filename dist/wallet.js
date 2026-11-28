(function() {
  "use strict";

  const entry = document.getElementById("wallet-entry");
  const dashboard = document.getElementById("dashboard");
  const connect = document.getElementById("connect-wallet");
  const label = document.getElementById("connect-label");
  const status = document.getElementById("wallet-status");
  const help = document.getElementById("wallet-help");
  const mobile = document.getElementById("wallet-mobile");
  const addressLabel = document.getElementById("wallet-address");
  const key = "pairform.walletSession";
  let provider;
  let account = "";
  window.PairformWallet = {
    get account() { return account; },
    request(args) {
      if (!account || !provider || dashboard.hidden) return Promise.reject(Error("Connect your wallet first."));
      return provider.request(args);
    }
  };
  let announced;
  let pending = false;
  let revision = 0;
  let resume = false;
  try { resume = sessionStorage.getItem(key) === "1"; } catch {}

  function remember(open) {
    resume = open;
    try {
      if (open) sessionStorage.setItem(key, "1");
      else sessionStorage.removeItem(key);
    } catch {}
  }

  function showPending(value) {
    pending = value;
    connect.disabled = value;
    document.getElementById("header-connect").disabled = value;
    label.textContent = value ? "Connecting…" : "Connect wallet";
  }

  function closeWorkspace(message) {
    revision++;
    const wasOpen = !dashboard.hidden;
    for (const id of ["dialog", "search-dialog", "menu-dialog"]) {
      const dialog = document.getElementById(id);
      if (dialog.open) dialog.close();
    }
    document.getElementById("account-menu").open = false;
    remember(false);
    showPending(false);
    addressLabel.textContent = "";
    account = "";
    dashboard.hidden = true;
    entry.hidden = false;
    help.hidden = true;
    status.textContent = message;
    document.title = "Connect wallet · Pairform";
    window.dispatchEvent(new Event("pairform:close"));
    if (wasOpen) {
      window.scrollTo(0, 0);
      connect.focus({preventScroll: true});
    }
  }

  function useAccounts(accounts) {
    const address = Array.isArray(accounts) ? accounts[0] : null;
    if (typeof address !== "string" || !/^0x[0-9a-f]{40}$/i.test(address)) {
      closeWorkspace("Your wallet is disconnected. Connect to continue.");
      return;
    }
    remember(true);
    const changed = account.toLowerCase() !== address.toLowerCase();
    account = address;
    addressLabel.textContent = address.slice(0, 6) + "…" + address.slice(-4);
    if (changed) window.dispatchEvent(new Event("pairform:account"));
    if (!dashboard.hidden) return;
    showPending(false);
    help.hidden = true;
    status.textContent = "";
    entry.hidden = true;
    dashboard.hidden = false;
    window.dispatchEvent(new Event("pairform:open"));
    window.scrollTo(0, 0);
    document.getElementById("content").focus({preventScroll: true});
  }

  function accountsChanged(accounts) {
    if (dashboard.hidden && !resume) return;
    revision++;
    useAccounts(accounts);
  }

  function disconnected() {
    if (pending || resume) closeWorkspace("MetaMask disconnected. Connect again to continue.");
  }
  function networkChanged() { window.dispatchEvent(new Event("pairform:network")); }

  function selectProvider() {
    const legacy = window.ethereum;
    const candidates = Array.isArray(legacy?.providers) ? legacy.providers : [legacy];
    const next = announced || candidates.find(p => p?.isMetaMask && typeof p.request === "function");
    if (!next || next === provider || pending || !dashboard.hidden) return;
    provider?.removeListener?.("accountsChanged", accountsChanged);
    provider?.removeListener?.("disconnect", disconnected);
    provider?.removeListener?.("chainChanged", networkChanged);
    provider = next;
    provider.on?.("accountsChanged", accountsChanged);
    provider.on?.("disconnect", disconnected);
    provider.on?.("chainChanged", networkChanged);
    help.hidden = true;
    status.textContent = "";
    if (resume) checkSession();
  }

  async function checkSession() {
    if (!resume || !provider || pending) return;
    const ticket = ++revision;
    try {
      const accounts = await provider.request({method: "eth_accounts"});
      if (ticket === revision) useAccounts(accounts);
    } catch {
      if (ticket === revision) closeWorkspace("Reconnect your wallet to continue.");
    }
  }

  window.addEventListener("eip6963:announceProvider", event => {
    const detail = event.detail;
    if (detail?.info?.rdns !== "io.metamask" || typeof detail.provider?.request !== "function") return;
    announced = detail.provider;
    selectProvider();
  });
  window.addEventListener("ethereum#initialized", selectProvider);

  connect.addEventListener("click", async () => {
    if (pending) return;
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    selectProvider();
    if (!provider) {
      status.textContent = "Open this page in a browser with MetaMask, or use the MetaMask mobile app.";
      help.hidden = false;
      return;
    }
    const ticket = ++revision;
    showPending(true);
    help.hidden = true;
    status.textContent = "Approve the connection in MetaMask.";
    try {
      const accounts = await provider.request({method: "eth_requestAccounts"});
      if (ticket === revision) useAccounts(accounts);
    } catch (error) {
      if (ticket !== revision) return;
      const messages = {
        4001: "Connection canceled. You can try again when you’re ready.",
        "-32002": "A request is already open in MetaMask. Finish it, then select Connect wallet again."
      };
      closeWorkspace(messages[error?.code] || "Couldn’t connect to MetaMask. Unlock your wallet and try again.");
    } finally {
      if (ticket === revision) showPending(false);
    }
  });

  document.getElementById("exit-wallet").addEventListener("click", () => closeWorkspace(""));
  document.getElementById("header-connect").addEventListener("click", () => connect.click());
  const copy = document.getElementById("copy-wallet");
  copy.addEventListener("click", async () => {
    if (!account) return;
    try {
      await navigator.clipboard.writeText(account);
      copy.textContent = "Address copied";
    } catch {
      copy.textContent = account;
    }
  });
  document.getElementById("account-menu").addEventListener("toggle", () => { copy.textContent = "Copy wallet address"; });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkSession();
  });
  window.addEventListener("pageshow", event => { if (event.persisted) checkSession(); });

  if (location.protocol === "https:" && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)) {
    // Only forward the public page location, excluding any host sign-in parameters.
    mobile.href = "https://link.metamask.io/dapp/" + location.host + location.pathname;
    mobile.hidden = false;
  }
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  selectProvider();
})();
