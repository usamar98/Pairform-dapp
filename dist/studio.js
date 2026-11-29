(()=> {
  "use strict";
  const testnet = {id:"0x3e6", number:998, name:"HyperEVM testnet", gas:"test HYPE",
    rpc:"https://rpc.hyperliquid-testnet.xyz/evm", explorer:"https://testnet.purrsec.com"};
  const mainnet = {id:"0x3e7", number:999, name:"HyperEVM mainnet", gas:"HYPE",
    rpc:"https://rpc.hyperliquid.xyz/evm", explorer:"https://hyperevmscan.io"};
  function networkFor(chainId) {
    if(chainId===undefined || chainId===testnet.id)return testnet;
    if(chainId===mainnet.id)return mainnet;
    throw Error("Unsupported deployment network.");
  }
  const zeroAddress = "0x"+"0".repeat(40);
  const isAddress = s => typeof s==="string" && /^0x[0-9a-f]{40}$/i.test(s);
  const isHash = s => typeof s==="string" && /^0x[0-9a-f]{64}$/i.test(s);

  function contractUrl(chainId, address) {
    const network=networkFor(chainId);
    if(!isAddress(address))throw Error("Invalid token contract address.");
    return (network===testnet?"https://thirdweb.com/HyperEVM-testnet/":network.explorer+"/address/")+address;
  }

  function validate({name,symbol,supply,reference}) {
    name=name.trim();symbol=symbol.trim().toUpperCase();supply=supply.trim();reference=reference.trim();
    if (!name || new TextEncoder().encode(name).length>48) throw Error("Use a token name between 1 and 48 UTF-8 bytes.");
    if (!/^[A-Z][A-Z0-9]{0,7}$/.test(symbol)) throw Error("Use 1–8 letters or digits for the symbol, starting with a letter.");
    if (!/^[1-9][0-9]{0,12}$/.test(supply) || BigInt(supply)>1000000000000n) throw Error("Enter a whole supply between 1 and 1 trillion.");
    if (reference && !isAddress(reference)) throw Error("Enter the full 42-character trader wallet address.");
    return {name,symbol,supply,reference:reference||zeroAddress};
  }
  function validateDraft(input) {
    const token=validate(input);
    if(token.reference.toLowerCase()===zeroAddress)throw Error("Choose a trader wallet before reviewing your token.");
    return token;
  }
  async function rpcRead(network,method,params) {
    const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),10000);
    try {
      const response=await fetch(network.rpc,{method:"POST",credentials:"omit",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({id:1,jsonrpc:"2.0",method,params}),signal:controller.signal});
      if(!response.ok)throw Error(network.name+" is unavailable. Try again.");
      const result=await response.json();
      if(result.error)throw Error(network.name+" could not complete the request. Try again.");
      return result.result;
    } finally { clearTimeout(timer); }
  }
  async function tokenBalance(chainId,contract,owner,read=rpcRead){
    if(!isAddress(contract)||!isAddress(owner))throw Error("Invalid token balance address.");
    const data="0x70a08231"+owner.slice(2).toLowerCase().padStart(64,"0");
    const result=await read(networkFor(chainId),"eth_call",[{to:contract,data},"latest"]);
    if(typeof result!=="string" || !/^0x[0-9a-f]{64}$/i.test(result))throw Error("Token balance unavailable.");
    const n=BigInt(result),unit=10n**18n;
    const fraction=String(n%unit).padStart(18,"0").replace(/0+$/,"");
    return (n/unit).toLocaleString("en-US")+(fraction?"."+fraction:"");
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
  async function switchNetwork(wallet,network) {
    const chainId=network.id;
    try { await wallet.request({method:"wallet_switchEthereumChain",params:[{chainId}]}); }
    catch(error) {
      if(Number(error?.code)!==4902 && Number(error?.data?.originalError?.code)!==4902)throw error;
      await wallet.request({method:"wallet_addEthereumChain",params:[{chainId,chainName:network.name,
        nativeCurrency:{name:"HYPE",symbol:"HYPE",decimals:18},rpcUrls:[network.rpc],blockExplorerUrls:[network.explorer]}]});
      await wallet.request({method:"wallet_switchEthereumChain",params:[{chainId}]});
    }
  }
  function canImportToken(row) {
    return row?.state==="confirmed" && isAddress(row.contract) && row.contract.toLowerCase()!==zeroAddress &&
      typeof row.symbol==="string" && /^[A-Z][A-Z0-9]{0,7}$/.test(row.symbol);
  }
  async function watchToken(wallet,row,stillCurrent=()=>true) {
    if(!canImportToken(row))throw Error("Wait for a confirmed contract before importing this token.");
    const target=networkFor(row.chainId);
    function checkSession() {
      if(!stillCurrent() || !isAddress(wallet.account) || wallet.account.toLowerCase()!==row.owner.toLowerCase())
        throw Error("Reopen My tokens with the deploying account and try again.");
    }
    checkSession();
    let chain=await wallet.request({method:"eth_chainId"});
    if(String(chain).toLowerCase()!==target.id){
      checkSession();
      await switchNetwork(wallet,target);
      chain=await wallet.request({method:"eth_chainId"});
    }
    if(String(chain).toLowerCase()!==target.id)throw Error("Select "+target.name+" in MetaMask and try again.");
    checkSession();
    return wallet.request({method:"wallet_watchAsset",params:{
      type:"ERC20",options:{address:row.contract,symbol:row.symbol,decimals:18}
    }});
  }
  async function verifiedTest(hash,owner,encoder,read=rpcRead) {
    if(!isHash(hash))throw Error("Enter the full testnet deployment transaction hash.");
    hash=hash.toLowerCase();
    const [tx,receipt]=await Promise.all([
      read(testnet,"eth_getTransactionByHash",[hash]),read(testnet,"eth_getTransactionReceipt",[hash])
    ]);
    if(!tx || !receipt)throw Error("Testnet deployment is missing or pending. Wait for confirmation and try again.");
    if(receipt.status!=="0x1" || !isAddress(receipt.contractAddress) || tx.to!==null ||
       tx.hash?.toLowerCase()!==hash || receipt.transactionHash?.toLowerCase()!==hash ||
       !isHash(tx.blockHash) || tx.blockHash.toLowerCase()!==receipt.blockHash?.toLowerCase())
      throw Error("This transaction must be a confirmed, successful testnet contract deployment.");
    if(tx.from?.toLowerCase()!==owner.toLowerCase())throw Error("Connect the wallet that deployed this test token.");
    try {
      const token=validate(encoder.decodeDeployment(tx.input));
      const data=encoder.encode(token.name,token.symbol,token.supply,token.reference);
      if(data!==tx.input.toLowerCase())throw Error();
      return {token,data,owner,hash,contract:receipt.contractAddress};
    }catch{throw Error("This testnet transaction does not deploy a supported reference token.");}
  }
  async function sendReviewed(wallet,review,stillCurrent=()=>true) {
    const target=networkFor(review.chainId);
    if(target===mainnet && (!isHash(review.source?.hash) || review.source.data!==review.data ||
       review.source.owner!==review.owner))throw Error("Verify the testnet deployment before launching on mainnet.");
    const [network,accounts]=await Promise.all([wallet.request({method:"eth_chainId"}),wallet.request({method:"eth_accounts"})]);
    if (String(network).toLowerCase()!==target.id) throw Error("Switch to "+target.name+" and review the token again.");
    if (!isAddress(accounts?.[0]) || accounts[0].toLowerCase()!==review.owner.toLowerCase() ||
        wallet.account?.toLowerCase()!==review.owner.toLowerCase()) throw Error("The active account changed. Review the token again.");
    if(!stillCurrent())throw Error("Open Tokenize and review the deployment again.");
    return wallet.request({method:"eth_sendTransaction",params:[{from:review.owner,data:review.data,value:"0x0",chainId:target.id}]});
  }
  function init({esc,notify,resolveTrader}) {
    const $=id=>document.getElementById(id);
    const wallet=window.PairformWallet;
    const form=$("token-form"), launchForm=$("launch-form"), panel=$("issue-review");
    const memory=new Map();
    let mode=testnet, current=null, version=0, signing=false, switching=false;
    let polling=false, receiptOffset=0, timer;
    let importing=null;
    const holdings=new Map();
    let balanceBatch=null;
    const short=s=>s.slice(0,8)+"…"+s.slice(-6);
    const prefix=owner=>"pairform.issuance."+owner.toLowerCase()+".";
    function message(value) { $("issue-status").textContent=value; }
    function hideReview() {
      version++;current=null;panel.hidden=true;panel.replaceChildren();
    }
    function renderPreview(token) {
      const main=mode===mainnet;
      const name=token?.name ?? (main?"":$("token-name").value.trim());
      const symbol=token?.symbol ?? (main?"":$("token-symbol").value.trim().toUpperCase());
      const supply=token?.supply ?? (main?"":$("token-supply").value);
      $("preview-name").textContent=name || (main?"Mainnet launch":"Your token");
      $("preview-symbol").textContent=symbol ? "$"+symbol+(/^[1-9]\d{0,12}$/.test(supply)?" · "+Number(supply).toLocaleString("en-US")+" tokens":"")
        : main?"Verify a testnet deployment to preview the token.":"Symbol and supply appear here.";
      $("preview-network").textContent=mode.name+" · Chain "+mode.number;
    }
    function edit() { hideReview();message("");renderPreview(); }
    function setMode(target) {
      mode=target;
      form.hidden=mode!==testnet;launchForm.hidden=mode!==mainnet;
      $("mode-testnet").setAttribute("aria-pressed",String(mode===testnet));
      $("mode-mainnet").setAttribute("aria-pressed",String(mode===mainnet));
      edit();
    }
    function busy() {
      for(const id of ["studio-review","launch-review","mode-mainnet","mode-testnet","source-hash"])
        $(id).disabled=signing || switching;
      if(panel.querySelector("button"))panel.querySelector("button").disabled=signing || switching;
    }
    $("mode-testnet").onclick=()=>setMode(testnet);
    $("mode-mainnet").onclick=()=>setMode(mainnet);
    function save(row) {
      // Keep the original testnet key so pending deployments from earlier releases update in place.
      const tag=row.chainId===mainnet.id?"999.":"";
      const key=prefix(row.owner)+tag+row.hash.toLowerCase();
      try {localStorage.setItem(key,JSON.stringify(row));memory.delete(key);return true;}
      catch {memory.set(key,row);return false;}
    }
    function entries(owner) {
      const start=prefix(owner), found=new Map();
      try {
        for(let i=0;i<localStorage.length;i++) {
          const key=localStorage.key(i);
          if(!key?.startsWith(start))continue;
          try {found.set(key,JSON.parse(localStorage.getItem(key)));}catch{}
        }
      } catch {}
      for(const [key,row] of memory)if(key.startsWith(start))found.set(key,row);
      return [...found.values()].filter(r=>r && (r.chainId===undefined || r.chainId===testnet.id || r.chainId===mainnet.id) &&
        isHash(r.hash) && isAddress(r.owner) && r.owner.toLowerCase()===owner.toLowerCase() && typeof r.name==="string" &&
        typeof r.symbol==="string" && Number.isFinite(r.time)).sort((a,b)=>b.time-a.time);
    }
    function existingLaunch(rows,hash) {
      return rows.find(r=>r.chainId===mainnet.id && r.sourceHash===hash && r.state!=="reverted");
    }
    function link(network,type,id,label) {
      const url=type==="address"?contractUrl(network.id,id):network.explorer+"/"+type+"/"+id;
      return `<a class="inline-link" target="_blank" rel="noopener noreferrer" href="${url}">${label}</a>`;
    }
    function balanceCells(){
      return [...$("issue-history").querySelectorAll("[data-balance-contract]")];
    }
    function displayBalances(){
      for(const cell of balanceCells()){
        const entry=holdings.get(cell.dataset.balanceChain+cell.dataset.balanceContract);
        cell.textContent=entry?.value ?? (entry?"Unavailable":"Reading…");
        if(entry?.failed && entry.value!==undefined)cell.textContent+=" · stale";
        cell.title=entry?.at?"Balance read "+new Date(entry.at).toUTCString():"";
      }
    }
    async function balances(scheduled=false){
      const active=()=>!document.hidden && !$("dashboard").hidden && !$("issuances-view").hidden;
      if(!active() || !wallet.account)return;
      displayBalances();
      if(balanceBatch)return;
      const owner=wallet.account,job={};balanceBatch=job;
      const pending=new Map();
      for(const cell of balanceCells()){
        const {balanceChain:chain,balanceContract:contract}=cell.dataset,key=chain+contract;
        if(scheduled || Date.now()-(holdings.get(key)?.checked || 0)>=60000)pending.set(key,{chain,contract});
      }
      const tasks=[...pending];let i=0;
      async function worker(){
        while(i<tasks.length && active() && owner===wallet.account && job===balanceBatch){
          const [key,{chain,contract}]=tasks[i++];
          try{
            const value=await tokenBalance(chain,contract,owner);
            if(job===balanceBatch)holdings.set(key,{value,at:Date.now(),checked:Date.now()});
          }catch{if(job===balanceBatch)holdings.set(key,{...holdings.get(key),failed:true,checked:Date.now()});}
        }
      }
      try{await Promise.all(Array.from({length:Math.min(3,tasks.length)},worker));}
      finally{if(job===balanceBatch){balanceBatch=null;if(active() && owner===wallet.account)displayBalances();}}
    }
    function history() {
      const rows=wallet.account?entries(wallet.account):[];
      if(!rows.length){
        $("issue-history").innerHTML='<div class="empty">Tokens submitted from this wallet in this browser will appear here.</div>';return;
      }
      const body=rows.map(row=>{
        const network=networkFor(row.chainId);
        let action="—";
        if(network===testnet && row.state==="confirmed"){
          const launch=existingLaunch(rows,row.hash.toLowerCase());
          action=launch?link(mainnet,"tx",launch.hash,launch.state==="pending"?"Launch pending":"View launch"):
            `<button type="button" class="inline-link history-launch" data-launch="${row.hash}">Launch on mainnet</button>`;
        }
        if(network===mainnet && isHash(row.sourceHash))action=link(testnet,"tx",row.sourceHash,"View test");
        const importButton=canImportToken(row)?`<button type="button" class="watch-token" data-watch="${row.hash}" data-chain="${network.id}"
          aria-label="Add to MetaMask (${esc(row.symbol)}, ${network.name})" ${importing?"disabled":""}><img src="metamask-fox.svg" width="15" height="15" alt="">Add to MetaMask</button>`:"";
        const profile=isAddress(row.reference) && row.reference.toLowerCase()!==zeroAddress
          ? `<button type="button" class="inline-link history-launch" data-lookup="${row.reference.toLowerCase()}">View trader profile</button>` : "";
        return `<tr><td><strong>${esc(row.name)}</strong><small class="sub-cell">${esc(row.symbol)} · ${esc(new Date(row.time).toLocaleDateString())}</small>${profile} ${importButton}</td>
          <td>${network===mainnet?"Mainnet":"Testnet"}</td><td>${esc(Number(row.supply).toLocaleString("en-US"))}</td>
          ${row.state==="confirmed" && isAddress(row.contract)?`<td data-balance-chain="${network.id}" data-balance-contract="${row.contract.toLowerCase()}">Reading…</td>`:"<td>—</td>"}
          <td>${row.state==="confirmed"?"Confirmed":row.state==="reverted"?"Reverted":"Pending"}</td><td>${link(network,"tx",row.hash,short(row.hash))}</td>
          <td>${isAddress(row.contract)?link(network,"address",row.contract,short(row.contract)):"—"}</td><td>${action}</td></tr>`;
      }).join("");
      $("issue-history").innerHTML=`<div class="table-scroll"><table><thead><tr><th>Token</th><th>Network</th><th>Issued supply</th><th>Your balance</th><th>Status</th><th>Transaction</th><th>Contract</th><th>Launch</th></tr></thead><tbody>${body}</tbody></table></div>`;
      balances();
    }
    async function receipts() {
      clearTimeout(timer);
      if(polling || document.hidden || $("dashboard").hidden || !wallet.account)return;
      const pending=entries(wallet.account).filter(r=>r.state==="pending");
      if(!pending.length)return;
      polling=true;
      try {
        const batchSize=Math.min(pending.length,6), start=receiptOffset%pending.length;
        receiptOffset=start+batchSize;
        for(let i=0;i<batchSize;i++){
          const row=pending[(start+i)%pending.length];
          if(document.hidden || wallet.account?.toLowerCase()!==row.owner.toLowerCase())break;
          try {
            const receipt=await rpcRead(networkFor(row.chainId),"eth_getTransactionReceipt",[row.hash]);
            if(receipt?.transactionHash?.toLowerCase()!==row.hash.toLowerCase())continue;
            if(receipt.status==="0x1" && isAddress(receipt.contractAddress))save({...row,state:"confirmed",contract:receipt.contractAddress});
            else if(receipt.status==="0x0")save({...row,state:"reverted"});
          }catch{}
        }
      } finally {
        polling=false;history();
        if(wallet.account && !document.hidden && !$("dashboard").hidden)timer=setTimeout(receipts,12000);
      }
    }
    async function review() {
      if(signing)return;
      hideReview(); const ticket=version, target=mode, owner=wallet.account;
      try {
        if(!isAddress(owner))throw Error("Connect your wallet first.");
        const main=target===mainnet;
        const hash=$("source-hash").value.trim().toLowerCase();
        if(main && existingLaunch(entries(owner),hash))throw Error("This test already has a mainnet launch in My tokens.");
        const draft=main?null:validateDraft({name:$("token-name").value,symbol:$("token-symbol").value,supply:$("token-supply").value,reference:$("token-reference").value});
        message(main?"Verifying the testnet transaction…":"Checking the trader profile…");
        const [encoder,chain]=await Promise.all([loadContract(),wallet.request({method:"eth_chainId"}), draft && resolveTrader(draft.reference)]);
        const source=main?await verifiedTest(hash,owner,encoder):null;
        const token=source?.token || draft;
        const data=source?.data || encoder.encode(token.name,token.symbol,token.supply,token.reference);
        if(ticket!==version || owner!==wallet.account)return;
        const onTarget=String(chain).toLowerCase()===target.id;
        current={...token,owner,data,source,chainId:target.id};
        renderPreview(token);
        panel.innerHTML=`<h2>${main?"Review mainnet launch":"Review testnet deployment"}</h2><dl>
          <dt>Network</dt><dd>${target.name} (${target.number})</dd>
          ${source?`<dt>Verified testnet contract</dt><dd>${link(testnet,"address",source.contract,source.contract)}</dd>`:""}
          <dt>Token</dt><dd>${esc(token.name)} · ${esc(token.symbol)}</dd><dt>Fixed supply</dt><dd>${Number(token.supply).toLocaleString("en-US")} tokens · 18 decimals</dd>
          <dt>Receives all tokens</dt><dd>${esc(owner)}</dd><dt>Trader wallet</dt><dd>${token.reference===zeroAddress?"No linked wallet (earlier token)":esc(token.reference)}</dd>
          <dt>Network fee</dt><dd id="fee-estimate">MetaMask displays the final fee in ${target.gas}.</dd></dl>
          <p class="form-note">The address identifies a trader profile. Token holders receive no share of that wallet’s assets or trading profits.</p>
          ${main?'<p class="mainnet-terms">This creates a new mainnet contract. Your wallet pays gas in real HYPE and receives the full supply. Testnet balances stay on testnet.</p>':""}
          <button type="button" class="tokenize-cta" id="${onTarget?"issue-send":"issue-switch"}">${onTarget?(main?"Launch on mainnet with MetaMask":"Deploy with MetaMask"):"Switch to "+target.name}</button>`;
        panel.hidden=false;message("");panel.scrollIntoView({block:"nearest"});
        // Estimation is read-only and uses the target chain even before the wallet switches.
        Promise.all([rpcRead(target,"eth_estimateGas",[{from:owner,data}]),rpcRead(target,"eth_gasPrice",[])]).then(([gas,price])=>{
          if(ticket===version && gas && price)$("fee-estimate").textContent="Approximately "+(Number(BigInt(gas)*BigInt(price))/1e18).toLocaleString("en-US",{maximumSignificantDigits:5})+" "+target.gas+". Confirm the final fee in MetaMask.";
        }).catch(()=>{});
      } catch(error){if(ticket===version)message(error.message || "Could not prepare your token.");}
    }
    form.addEventListener("input",edit);launchForm.addEventListener("input",edit);
    $("token-symbol").addEventListener("input",e=>{e.target.value=e.target.value.toUpperCase();});
    for(const f of [form,launchForm])f.addEventListener("submit",e=>{e.preventDefault();review();});
    async function importFromHistory(button) {
      if(importing || signing || switching || !wallet.account)return;
      const row=entries(wallet.account).find(r=>r.hash===button.dataset.watch && networkFor(r.chainId).id===button.dataset.chain);
      if(!canImportToken(row))return;
      importing=row;
      const network=networkFor(row.chainId),status=$("watch-status");
      const stillCurrent=()=>importing===row && !$("issuances-view").hidden && !$("dashboard").hidden;
      const buttons=()=>$("issue-history").querySelectorAll("[data-watch]");
      for(const item of buttons())item.disabled=true;
      status.textContent="Check MetaMask to import "+row.symbol+" on "+network.name+".";
      try {
        const accepted=await watchToken(wallet,row,stillCurrent);
        if(stillCurrent())status.textContent=accepted===true
          ? "Open Tokens in MetaMask on "+network.name+" to see your "+row.symbol+" balance."
          : "Token import was not completed. You can try again.";
      } catch(error) {
        if(!stillCurrent())return;
        const code=Number(error?.code);
        if(code===4001)status.textContent="Request canceled in MetaMask. You can try again.";
        else if(code===-32002)status.textContent="A request is already open. Check MetaMask and try again.";
        else if(code===4200 || code===-32601)status.textContent="In MetaMask, select "+network.name+" and import "+row.symbol+" using its contract address "+row.contract+".";
        else status.textContent=error?.message || "MetaMask could not import this token. Try again.";
      } finally {
        if(importing===row){
          importing=null;
          for(const item of buttons())item.disabled=false;
          if($("issuances-view").hidden)status.textContent="";
        }
      }
    }
    $("issue-history").addEventListener("click",e=>{
      const watch=e.target.closest("[data-watch]");
      if(watch){importFromHistory(watch);return;}
      const button=e.target.closest("[data-launch]");
      if(!button || importing || signing || switching)return;
      $("source-hash").value=button.dataset.launch;setMode(mainnet);location.hash="legacy-studio";review();
    });
    panel.addEventListener("click",async e=>{
      const button=e.target.closest("button");
      if(!button || !current || signing || switching)return;
      const submitted=current,target=networkFor(current.chainId);
      if(button.id==="issue-switch"){
        switching=true;busy();
        try {
          await switchNetwork(wallet,target);
          if(target===mode && wallet.account===submitted.owner && !$("studio-view").hidden)await review();
        } catch {message("Network switch was not completed. Select "+target.name+" in MetaMask and review again.");}
        finally {switching=false;busy();}
        return;
      }
      if(button.id!=="issue-send")return;
      signing=true;busy();
      try {
        async function submit() {
          if(submitted.source){
            if(existingLaunch(entries(submitted.owner),submitted.source.hash))throw Error("This test already has a mainnet launch in My tokens.");
            const proof=await verifiedTest(submitted.source.hash,submitted.owner,await loadContract());
            if(proof.data!==submitted.data || proof.contract.toLowerCase()!==submitted.source.contract.toLowerCase())throw Error("The testnet deployment changed. Review it again.");
          }
          if(current!==submitted || $("studio-view").hidden)throw Error("Open Tokenize and review the deployment again.");
          message("Review the "+target.name+" deployment in MetaMask.");
          const hash=await sendReviewed(wallet,submitted,()=>current===submitted && !$("studio-view").hidden);
          if(!isHash(hash))throw Error("Check MetaMask activity for the transaction hash before retrying.");
          return save({hash,owner:submitted.owner,chainId:target.id,name:submitted.name,symbol:submitted.symbol,supply:submitted.supply,
            reference:submitted.reference,sourceHash:submitted.source?.hash,time:Date.now(),state:"pending"});
        }
        let stored;
        if(submitted.source && navigator.locks){
          const key="pairform-launch."+submitted.owner.toLowerCase()+"."+submitted.source.hash;
          stored=await navigator.locks.request(key,{ifAvailable:true},lock=>{
            if(!lock)throw Error("Another tab is already launching this test.");
            return submit();
          });
        } else stored=await submit();
        if(wallet.account?.toLowerCase()===submitted.owner.toLowerCase()){
          form.reset();launchForm.reset();setMode(testnet);location.hash="issuances";
          history();receipts();notify(stored?target.name+" deployment submitted. Waiting for confirmation.":"Submitted. Save the transaction link before closing this tab.");
        }
      } catch(error) {
        if(wallet.account===submitted.owner){
          const code=Number(error?.code);
          message(code===4001?"Deployment canceled in MetaMask.":code===-32002?"A MetaMask request is already open.":error?.message || "Check MetaMask activity before retrying.");
        }
      } finally {signing=false;busy();}
    });
    function resetSession() {balanceBatch=null;holdings.clear();importing=null;$("watch-status").textContent="";form.reset();launchForm.reset();setMode(testnet);clearTimeout(timer);history();}
    window.addEventListener("pairform:account",resetSession);
    window.addEventListener("pairform:close",resetSession);
    window.addEventListener("pairform:network",()=>{hideReview();if(!switching && !$("studio-view").hidden)message("Network changed. Review the deployment again.");});
    window.addEventListener("storage",e=>{if(e.key?.startsWith("pairform.issuance.")){history();receipts();}});
    document.addEventListener("visibilitychange",()=>{if(!document.hidden){receipts();balances();}});
    setInterval(()=>balances(true),60000);
    setMode(testnet);
    return {history,receipts,setReference(id){if(isAddress(id) && !signing && !switching){$("token-reference").value=id;setMode(testnet);}}};
  }
  window.PairformStudio={init,validate,validateDraft,verifiedTest,sendReviewed,switchNetwork,networkFor,watchToken,loadContract,contractUrl,tokenBalance};
})();
