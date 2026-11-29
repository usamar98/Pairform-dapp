(() => {
  "use strict";
  const address = /^0x[0-9a-f]{40}$/i;
  const hash = /^0x[0-9a-f]{64}$/i;
  let loading = false;

  async function show() {
    if (loading) return;
    loading = true;
    const el = id => document.getElementById(id);
    const links = el("project-market-links");
    links.hidden = true;
    el("project-launch-state").textContent = "Checking launch status…";
    try {
      const response = await fetch("project-token.json", {cache:"no-cache", signal:AbortSignal.timeout(10000)});
      if (!response.ok) throw Error();
      const {chainId, launch} = await response.json();
      if (chainId !== 99901) throw Error();
      if (launch === null) {
        el("project-launch-state").textContent = "Awaiting launch";
        el("project-launch-note").textContent = "The official contract address and public market will appear here after Imprint verifies the launch transaction.";
        return;
      }
      if (!address.test(launch.token) || !address.test(launch.creator) || !hash.test(launch.transaction) ||
          typeof launch.symbol !== "string" || !launch.symbol.trim()) throw Error();
      el("project-launch-state").textContent = "Launched on Elysium";
      el("project-launch-note").textContent = "Official "+launch.symbol+" contract on Elysium mainnet";
      el("project-contract").textContent = launch.token;
      el("project-contract").href = "https://elyscan.live/address/"+launch.token;
      el("project-market").href = "https://montraxyz.com/token/"+launch.token.toLowerCase();
      el("project-receipt").href = "https://elyscan.live/tx/"+launch.transaction;
      links.hidden = false;
    } catch {
      el("project-launch-state").textContent = "Market status unavailable";
      el("project-launch-note").textContent = "Reopen this page to check the official market again.";
    } finally { loading = false; }
  }
  window.PairformProjectToken = {show};
})();
