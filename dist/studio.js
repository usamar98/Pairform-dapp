(()=> {
  "use strict";
  const chainId = "0x3e6";
  const rpc = "https://rpc.hyperliquid-testnet.xyz/evm";
  const explorer = "https://testnet.purrsec.com";
  const zeroAddress = "0x"+"0".repeat(40);
  const isAddress = s => typeof s==="string" && /^0x[0-9a-f]{40}$/i.test(s);
  const isHash = s => typeof s==="string" && /^0x[0-9a-f]{64}$/i.test(s);

  function validate({name,symbol,supply,reference}) {
    name=name.trim();symbol=symbol.trim().toUpperCase();supply=supply.trim();reference=reference.trim();
    if (!name || new TextEncoder().encode(name).length>48) throw Error("Use a token name between 1 and 48 UTF-8 bytes.");
    if (!/^[A-Z][A-Z0-9]{0,7}$/.test(symbol)) throw Error("Use 1–8 letters or digits for the symbol, starting with a letter.");
    if (!/^[1-9][0-9]{0,12}$/.test(supply) || BigInt(supply)>1000000000000n) throw Error("Enter a whole supply between 1 and 1 trillion.");
    if (reference && !isAddress(reference)) throw Error("Enter a 42-character reference address or leave it empty.");
    return {name,symbol,supply,reference:reference||zeroAddress};
  }
  async function rpcRead(method,params) {
    const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),10000);
    try {
      const response=await fetch(rpc,{method:"POST",credentials:"omit",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({id:1,jsonrpc:"2.0",method,params}),signal:controller.signal});
      if(!response.ok)throw Error("Testnet RPC unavailable");
      const result=await response.json();
      if(result.error)throw Error("Testnet RPC could not complete this request");
      return result.result;
    } finally { clearTimeout(timer); }
  }
  let contractLoad;
  function loadContract() {
    if(window.PairformContract)return Promise.resolve(window.PairformContract);
    if(!contractLoad)contractLoad=new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src="token-contract.js";
      script.onload=()=>resolve(window.PairformContract);
      script.onerror=()=>{script.remove();contractLoad=null;reject(Error("Could not load the token template. Retry when online."));};
      document.head.append(script);
    });
    return contractLoad;
  }
  async function switchNetwork(wallet) {
    try { await wallet.request({method:"wallet_switchEthereumChain",params:[{chainId}]}); }
    catch(error) {
      if(Number(error?.code)!==4902 && Number(error?.data?.originalError?.code)!==4902)throw error;
      await wallet.request({method:"wallet_addEthereumChain",params:[{chainId,chainName:"HyperEVM Testnet",
        nativeCurrency:{name:"HYPE",symbol:"HYPE",decimals:18},rpcUrls:[rpc],blockExplorerUrls:[explorer]}]});
      await wallet.request({method:"wallet_switchEthereumChain",params:[{chainId}]});
    }
  }
  async function sendReviewed(wallet,review) {
    const [network,accounts]=await Promise.all([wallet.request({method:"eth_chainId"}),wallet.request({method:"eth_accounts"})]);
    if (String(network).toLowerCase()!==chainId) throw Error("Switch to HyperEVM testnet and review the token again.");
    if (!isAddress(accounts?.[0]) || accounts[0].toLowerCase()!==review.owner.toLowerCase() ||
        wallet.account?.toLowerCase()!==review.owner.toLowerCase()) throw Error("The active account changed. Review the token again.");
    return wallet.request({method:"eth_sendTransaction",params:[{from:review.owner,data:review.data,value:"0x0",chainId}]});
  }
  function init({esc,notify}) {
    const $=id=>document.getElementById(id);
    const wallet=window.PairformWallet, form=$("token-form"), panel=$("issue-review");
    const memory=new Map();
    let current=null, version=0, signing=false, polling=false, timer, switching=false;
    let receiptOffset=0;
    const short=s=>s.slice(0,8)+"…"+s.slice(-6);
    function message(value) { $("issue-status").textContent=value; }
    function hideReview() {version++;current=null;panel.hidden=true;panel.replaceChildren();}
    function preview() {
      hideReview();message("");
      const name=$("token-name").value.trim(),sym=$("token-symbol").value.trim().toUpperCase(),qty=$("token-supply").value;
      $("preview-name").textContent=name||"Your token";
      $("preview-symbol").textContent=sym ? "$"+sym+(/^[1-9]\d{0,12}$/.test(qty)?" · "+Number(qty).toLocaleString("en-US")+" tokens":"") : "Symbol and supply appear here.";
    }
    const prefix=owner=>"pairform.issuance."+owner.toLowerCase()+".";
    function save(row) {
      const key=prefix(row.owner)+row.hash.toLowerCase();
      memory.set(key,row);
      try {localStorage.setItem(key,JSON.stringify(row));return true;} catch {return false;}
    }
    function entries(owner) {
      const start=prefix(owner), found=new Map();
      try {
        for(let i=0;i<localStorage.length;i++) {
          const k=localStorage.key(i);
          if(!k?.startsWith(start))continue;
          try {const r=JSON.parse(localStorage.getItem(k));found.set(k,r);}catch{}
        }
      } catch {}
      for(const [k,r] of memory)if(k.startsWith(start))found.set(k,r);
      return [...found.values()].filter(r=>r&&isHash(r.hash)&&isAddress(r.owner)&&r.owner.toLowerCase()===owner.toLowerCase()&&typeof r.name==="string"&&typeof r.symbol==="string"&&Number.isFinite(r.time)).sort((a,b)=>b.time-a.time);
    }
    function history() {
      const rows=wallet.account?entries(wallet.account):[];
      $("issue-history").innerHTML=rows.length?`<div class="table-scroll"><table><thead><tr><th>Token</th><th>Token supply</th><th>Status</th><th>Transaction</th><th>Contract</th></tr></thead><tbody>${rows.map(r=>`<tr><td><strong>${esc(r.name)}</strong><small class="sub-cell">${esc(r.symbol)} · ${esc(new Date(r.time).toLocaleDateString())}</small></td><td>${esc(Number(r.supply).toLocaleString("en-US"))}</td><td>${r.state==="confirmed"?"Confirmed":r.state==="reverted"?"Reverted":"Pending"}</td><td><a class="inline-link" target="_blank" rel="noopener noreferrer" href="${explorer}/tx/${r.hash}">${short(r.hash)}</a></td><td>${isAddress(r.contract)?`<a class="inline-link" target="_blank" rel="noopener noreferrer" href="${explorer}/address/${r.contract}">${short(r.contract)}</a>`:"—"}</td></tr>`).join("")}</tbody></table></div>`:'<div class="empty">Tokens submitted from this wallet in this browser will appear here.</div>';
    }
    async function receipts() {
      clearTimeout(timer);
      if(polling || document.hidden || $("dashboard").hidden || !wallet.account)return;
      const pending=entries(wallet.account).filter(r=>r.state==="pending");
      if(!pending.length)return;
      polling=true;
      try {
        const batchSize=Math.min(pending.length,6);
        const start=receiptOffset%pending.length;
        receiptOffset=start+batchSize;
        for(let i=0;i<batchSize;i++){
          if(document.hidden || !wallet.account)break;
          const row=pending[(start+i)%pending.length];
          if(row.owner.toLowerCase()!==wallet.account.toLowerCase())break;
          try{
            const receipt=await rpcRead("eth_getTransactionReceipt",[row.hash]);
            if(!receipt || String(receipt.transactionHash).toLowerCase()!==row.hash.toLowerCase())continue;
            if(receipt.status==="0x1" && isAddress(receipt.contractAddress)) save({...row,state:"confirmed",contract:receipt.contractAddress});
            else if(receipt.status==="0x0") save({...row,state:"reverted"});
          }catch{}
        }
      }finally{polling=false;history();if(wallet.account&&!document.hidden&&!$("dashboard").hidden)timer=setTimeout(receipts,12000);}
    }
    async function review() {
      if(signing)return;
      hideReview();message("");
      const ticket=version;
      try {
        const token=validate({name:$("token-name").value,symbol:$("token-symbol").value,supply:$("token-supply").value,reference:$("token-reference").value});
        const owner=wallet.account;
        if(!isAddress(owner))throw Error("Connect your wallet first.");
        message("Preparing your review…");
        const [encoder,network]=await Promise.all([loadContract(),wallet.request({method:"eth_chainId"})]);
        const data=encoder.encode(token.name,token.symbol,token.supply,token.reference);
        const onTestnet=String(network).toLowerCase()===chainId;
        if(ticket!==version || owner!==wallet.account)return;
        current={...token,owner,data};
        panel.innerHTML=`<h2>Review issuance</h2><dl><dt>Network</dt><dd>HyperEVM testnet (998)</dd><dt>Token</dt><dd>${esc(token.name)} · ${esc(token.symbol)}</dd><dt>Fixed supply</dt><dd>${Number(token.supply).toLocaleString("en-US")} tokens · 18 decimals</dd><dt>Receives all tokens</dt><dd>${esc(owner)}</dd><dt>Reference wallet</dt><dd>${token.reference===zeroAddress?"None":esc(token.reference)}</dd><dt>Network fee</dt><dd id="fee-estimate">MetaMask displays the final fee in test HYPE.</dd></dl><button type="button" class="tokenize-cta" id="${onTestnet?"issue-send":"issue-switch"}">${onTestnet?"Deploy with MetaMask":"Switch to HyperEVM testnet"}</button>`;
        panel.hidden=false;message("");panel.scrollIntoView({block:"nearest"});
        if(onTestnet){
          try {
            const [gas,price]=await Promise.all([rpcRead("eth_estimateGas",[{from:owner,data}]),rpcRead("eth_gasPrice",[])]);
            if(ticket===version && gas && price)$("fee-estimate").textContent="Approximately "+(Number(BigInt(gas)*BigInt(price))/1e18).toLocaleString("en-US",{maximumSignificantDigits:5})+" test HYPE. Confirm the final fee in MetaMask.";
          }catch{}
        }
      }catch(error){if(ticket===version)message(error.message || "Could not prepare your token.");}
    }
    form.addEventListener("input",preview);
    $("token-symbol").addEventListener("input",event=>{event.target.value=event.target.value.toUpperCase();});
    form.addEventListener("submit",e=>{e.preventDefault();review();});
    panel.addEventListener("click",async e=>{
      const b=e.target.closest("button");
      if(!b || !current || signing || switching)return;
      if(b.id==="issue-switch"){
        switching=true;b.disabled=true;
        try{await switchNetwork(wallet);await review();}catch{message("Network switch was not completed. Select HyperEVM testnet in MetaMask and review again.");}
        finally{switching=false;b.disabled=false;}
        return;
      }
      if(b.id!=="issue-send")return;
      const submitted=current;
      signing=true;b.disabled=true;$("studio-review").disabled=true;
      message("Review the contract deployment in MetaMask.");
      try {
        const hash=await sendReviewed(wallet,submitted);
        if(!isHash(hash))throw Error("Check MetaMask activity for the transaction hash before retrying.");
        const stored=save({hash,owner:submitted.owner,name:submitted.name,symbol:submitted.symbol,supply:submitted.supply,time:Date.now(),state:"pending"});
        hideReview();form.reset();preview();history();receipts();
        if(wallet.account?.toLowerCase()===submitted.owner.toLowerCase()){
          location.hash="issuances";
          notify(stored?"Deployment submitted. Waiting for a testnet receipt.":"Submitted. Save the transaction link before closing this tab.");
        }
      } catch(error) {
        const code=Number(error?.code);
        message(code===4001?"Deployment canceled in MetaMask.":code===-32002?"A MetaMask request is already open.":error?.message||"Check MetaMask activity before retrying.");
      } finally {signing=false;b.disabled=false;$("studio-review").disabled=false;}
    });
    function resetSession() {hideReview();form.reset();preview();clearTimeout(timer);history();}
    window.addEventListener("pairform:account",resetSession);
    window.addEventListener("pairform:close",resetSession);
    window.addEventListener("pairform:network",()=>{hideReview();if(!switching&&!$("studio-view").hidden)message("Network changed. Review the token again.");});
    window.addEventListener("storage",e=>{if(e.key?.startsWith("pairform.issuance."))history();});
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)receipts();});
    preview();
    return {history,receipts,setReference(id){if(isAddress(id)){$("token-reference").value=id;preview();}}};
  }
  window.PairformStudio={init,validate,sendReviewed};
})();
