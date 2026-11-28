(() => {
  "use strict";
  const chain = "0x3e6", rpc = "https://rpc.hyperliquid-testnet.xyz/evm";
  const info = "https://api.hyperliquid-testnet.xyz/info", zero = "0x"+"0".repeat(40);
  const proxyCode = "0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffe03601600081602082378035828234f58015156039578182fd5b8082525050506014600cf3";
  let loading;
  function protocol() {
    if (!loading) loading = new Promise((resolve,reject) => {
      const script=document.createElement("script"); script.src="vault-protocol.js";
      script.onload=()=>resolve(window.PairformProtocol);
      script.onerror=()=>{loading=null;script.remove();reject(Error("Could not load the vault contracts."));};
      document.head.append(script);
    });
    return loading;
  }
  async function post(url,body) {
    const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
      credentials:"omit",signal:AbortSignal.timeout(15000)});
    if(!r.ok)throw Error("Testnet returned HTTP "+r.status+". Try refreshing.");
    return r.json();
  }
  async function read(method,params) {
    const data=await post(rpc,{id:1,jsonrpc:"2.0",method,params});
    if(data.error){
      const error=Error(data.error.message);
      error.data=data.error.data;
      throw error;
    }
    return data.result;
  }
  function init({esc}) {
    const $=id=>document.getElementById(id), wallet=window.PairformWallet;
    const active=()=>!$("vault-view").hidden && !$("dashboard").hidden;
    let p, selected="", vault="", revision=0, reviewVersion=0, view="", routeKey="", review=null, busy=false, marketList=null;
    const M=window.PairformVaultMarket, panels=M.create(esc,address=>window.PairformStudio.contractUrl(chain,address));
    let rows=[],cache=null,lastScan=0,polling=false,refreshing=false,installed=false;
    const short=a=>a.slice(0,8)+"…"+a.slice(-5);
    const amount=(v,d=6)=>p.formatUnits(v,d);
    const status=m=>{$("vault-status").textContent=m;};
    const action=(key,title)=>`<button type="button" class="outline" data-vault-act="${key}">${title}</button>`;
    const money=n=>Number(amount(n)).toLocaleString("en-US",{maximumFractionDigits:4});
    function actionError(error){
      const data=typeof error.data==="string"?error.data:error.data?.data;
      const messages={
        CannotAllocate:"Only the allocator can move at least 10 available test USDC to Core, with an empty queue.",
        InsufficientIdleCash:"There is too little USDC on HyperEVM. Queue the redemption or return collateral from Core.",
        EarlierExitsQueued:"Earlier redemptions are waiting. Queue your shares to keep your place.",
        NotArrived:"The destination has not received the transfer yet. Refresh and check again.",
        TransferPending:"A transfer is in progress. Confirm its arrival before pricing shares.",
        TradingNotSettled:"Wait for flat positions, a settled transfer and the order cooldown before moving collateral.",
        PositionAligned:"This market is already at the vault's target position.",
        OrderPending:"Wait for the pending transfer or order cooldown before syncing this market.",
        QueueEmpty:"There are no queued requests to settle.",
        InactiveExit:"This account has no active redemption at that request number.",
        NoReturnableCash:"There is no USDC available for this action.",
        ERC20InsufficientBalance:"The available token balance is too low for this amount."
      };
      if(data)for(const abi of [p?.vault,p?.factory]){
        try{const name=abi?.parseError(data)?.name;if(messages[name])return messages[name];}catch{}
      }
      return error.message;
    }
    async function call(to,abi,name,args=[],block="latest") {
      const data=await read("eth_call",[{to,data:abi.encodeFunctionData(name,args)},block]);
      const result=abi.decodeFunctionResult(name,data);
      return result.length===1?result[0]:result;
    }
    const f=(name,args,block)=>call(p.factoryAddress,p.factory,name,args,block);
    const v=(address,name,args,block)=>call(address,p.vault,name,args,block);
    function resetReview(){reviewVersion++;review=null;$("vault-review").replaceChildren();}
    async function keeperGas(ticket){
      const field=$("keeper-gas"), address=field.dataset.address;
      try{
        const balance=BigInt(await read("eth_getBalance",[address,"latest"]));
        if(ticket!==revision)return;
        const label=balance===0n?"Waiting for keeper gas.":"Keeper gas balance: "+Number(amount(balance,18)).toLocaleString("en-US",{maximumSignificantDigits:5})+" test HYPE.";
        field.textContent=label+" Testnet gas wallet: "+address;
      }catch{if(ticket===revision)field.textContent="Keeper gas balance unavailable.";}
    }
    async function factoryReady(){
      const code=await read("eth_getCode",[p.factoryAddress,"latest"]);
      if(code==="0x")return false;
      if(p.keccak256(code)!==p.runtimeHash)throw Error("The factory bytecode does not match this release.");
      return true;
    }
    async function markets(ticket){
      try {
        if(!marketList)marketList=(await post(info,{type:"meta"})).universe;
        if(ticket!==revision)return;
        const current=$("vault-market").value;
        $("vault-market").innerHTML=marketList.map((m,i)=>!m.isDelisted?`<option value="${i}">${esc(m.name)}</option>`:"").join("");
        if(current)$("vault-market").value=current;
        await showPosition();
      }catch{if(ticket===revision)status("Testnet market list unavailable. Refresh to retry.");}
    }
    async function showPosition(){
      const address=vault, id=$("vault-market").value, ticket=revision;
      if(!address||!id||!marketList?.[id])return;
      try{
        const [leader,held,target]=await Promise.all([v(address,"position",[selected,id]),v(address,"position",[address,id]),v(address,"targetPosition",[id])]);
        if(ticket!==revision||id!==$("vault-market").value)return;
        const {name,szDecimals}=marketList[id];
        $("vault-position").textContent="Trader: "+amount(leader,szDecimals)+" "+name+" · Vault: "+amount(held,szDecimals)+" · Target: "+amount(target,szDecimals)+". Negative sizes are short.";
      }catch{if(ticket===revision)$("vault-position").textContent="Testnet positions are temporarily unavailable.";}
    }
    async function details(address,ticket) {
      const [symbol,supply,shares,move,cash,creator,queued,count,head,claimable,walletCash,margin]=await Promise.all([
        v(address,"symbol"),v(address,"totalSupply"),v(address,"balanceOf",[wallet.account]),v(address,"movement"),
        v(address,"freeCash"),v(address,"operator"),v(address,"queuedShares"),v(address,"exitCount"),v(address,"head"),v(address,"claimable",[wallet.account]),
        call(p.collateral,p.usdc,"balanceOf",[wallet.account]),v(address,"margin",[address])
      ]);
      let nav,first;
      if(move===0n)nav=await v(address,"totalAssets");
      if(head<count)first=await v(address,"exits",[head]);
      if(ticket!==revision)return;
      $("vault-summary").hidden=$("vault-details").hidden=false;$("vault-name").textContent=symbol;
      $("vault-subtitle").textContent="Trader "+short(selected)+" · HyperEVM testnet";
      const allocator=creator.toLowerCase()===wallet.account.toLowerCase();
      $("vault-fund-core").hidden=!allocator;
      $("vault-funding-note").textContent=move!==0n?"The keeper checks for arrival of the pending transfer.":
        allocator?"To start mirroring, enter at least 10 available test USDC and select Fund trading account. The keeper checks positions after the funds arrive.":
        "The vault creator funds its trading account from available deposits. The keeper then checks for eligible trades.";
      const values=[["Net assets",nav===undefined?"Pending transfer":money(nav)+" USDC"],
        ["NAV per share",nav===undefined?"Pending":supply===0n?"Opening at 1 USDC":(Number(amount(nav))/Number(amount(supply,12))).toLocaleString("en-US",{maximumFractionDigits:6})+" USDC"],
        ["Your shares",amount(shares,12)],["Available EVM cash",money(cash)+" USDC"],["Your test USDC",money(walletCash)],["Core trading equity",money(margin[0])+" USDC"]];
      $("vault-values").innerHTML=values.map(([label,value])=>`<div class="detail-stat"><span>${label}</span><strong>${esc(value)}</strong></div>`).join("");
      $("vault-addresses").innerHTML=`Trader ${esc(selected)} · <a class="inline-link" href="${window.PairformStudio.contractUrl(chain,address)}" target="_blank" rel="noopener noreferrer">Open share contract ${short(address)}</a><br>Allocator ${esc(creator)} · ${["Transfers settled","USDC moving to Core perps","USDC moving to Core spot","USDC returning to EVM"][Number(move)]}`;
      $("vault-queue").textContent="Your settled USDC: "+amount(claimable)+" · Queued shares: "+amount(queued,12)+(first?" · Next request #"+head+" · "+short(first[0])+" · "+amount(first[1],12)+" shares":"");
      await markets(ticket);
    }
    async function directory(ticket) {
      const block=await read("eth_getBlockByNumber",["latest",false]);
      const tag=block.number,time=Number(BigInt(block.timestamp))*1000;
      const count=Number(await f("count",[],tag)), account=wallet.account;
      const next=[];
      async function entry(index){
        const address=await f("vaults",[index],tag);
        const [trader,symbol,supply,balance,move]=await Promise.all([
          v(address,"trader",[],tag),v(address,"symbol",[],tag),v(address,"totalSupply",[],tag),
          v(address,"balanceOf",[account],tag),v(address,"movement",[],tag)
        ]);
        const assets=move===0n?Number(await v(address,"totalAssets",[],tag))/1e6:null;
        return {index,address,trader,symbol,assets,time,funded:supply>0n,balance:Number(balance)/1e12,
          price:assets===null||!supply?null:assets/(Number(supply)/1e12)};
      }
      for(let start=0;start<count;start+=3){
        if(ticket!==revision)return false;
        const indices=Array.from({length:Math.min(3,count-start)},(_,i)=>start+i);
        next.push(...await Promise.all(indices.map(entry)));
      }
      if(ticket!==revision)return false;
      rows=next;
      const publish=()=>{
        for(const row of rows)row.stats=cache?.vaults[row.address.toLowerCase()];
        panels.setData(rows,"ready",cache);
      };
      publish();
      if(count)void M.history(p.factoryAddress).then(snapshot=>{
        if(ticket!==revision)return;
        cache=snapshot;publish();
      });
      lastScan=Date.now();return true;
    }
    function clearSelection(){
      vault="";panels.select("");
      $("vault-details").hidden=$("vault-summary").hidden=true;
      $("vault-name").textContent="Select a vault";
      $("vault-subtitle").textContent="Choose a registered token or enter a testnet trader wallet.";
    }
    async function refresh(){
      if(!active())return;
      const ticket=++revision;refreshing=true;resetReview();clearSelection();rows=[];
      panels.setData([],"loading",cache);$("vault-setup").replaceChildren();
      status("Reading HyperEVM testnet…");
      try{
        p=await protocol();if(ticket!==revision)return;
        void keeperGas(ticket);
        const ready=await factoryReady();if(ticket!==revision)return;installed=ready;
        if(!ready){
          panels.setData([],"ready",null);
          $("vault-setup").innerHTML=action("install","Review factory deployment");
          status(view==="terminal"?"Deploy the shared testnet factory to register the first vault.":"The testnet factory is awaiting deployment.");
          lastScan=Date.now();return;
        }
        if(!await directory(ticket)||view!=="terminal"){
          if(ticket===revision)status("Registered vaults on HyperEVM testnet.");
          return;
        }
        if(!selected && rows.length)selected=M.ranked(rows)[0].trader;
        let inactive=false;
        if(selected){
          $("vault-trader").value=selected;
          const address=await f("vaultFor",[selected]);if(ticket!==revision)return;
          if(address===zero){
            const found=await read("eth_call",[{to:"0x0000000000000000000000000000000000000810",data:"0x"+selected.slice(2).padStart(64,"0")},"latest"]);
            if(ticket!==revision)return;
            inactive=BigInt(found)===0n;
            if(!inactive)$("vault-setup").innerHTML=action("create","Review new vault");
          }else{
            vault=address;panels.select(vault);
            void panels.refreshFills(post,info);
            await details(vault,ticket);
          }
        }
        if(ticket===revision)status(inactive?"This address has no HyperCore testnet account. Choose a recent testnet trader.":selected&&!vault?"This trader has no registered vault yet.":"Read from HyperEVM testnet.");
      }catch(error){if(ticket===revision){if(!rows.length)panels.setData([],"error",cache);status(error.message);}}
      finally{if(ticket===revision)refreshing=false;}
    }
    function selectTrader(value){
      if(!/^0x[0-9a-f]{40}$/i.test(value)||value.toLowerCase()===zero){status("Enter a full testnet trader address.");return;}
      const next="terminal/"+value.toLowerCase();
      if(location.hash.slice(1)===next){selected=value;refresh();}else location.hash=next;
    }
    function show(next){
      if(!active()){
        if(view){revision++;resetReview();panels.select("");}
        view=routeKey="";refreshing=false;return;
      }
      const requested=next==="terminal"?location.hash.match(/^#terminal\/(0x[0-9a-f]{40})$/i)?.[1]:"";
      const key=next+"/"+(requested||"");
      if(key===routeKey)return;
      view=next;routeKey=key;if(requested)selected=requested;
      document.querySelectorAll("[data-view-tab]").forEach(tab=>{
        if(tab.dataset.viewTab===view)tab.setAttribute("aria-current","page");else tab.removeAttribute("aria-current");
      });
      refresh();
    }
    async function poll(){
      if(document.hidden || !active() || polling || refreshing || busy)return;
      polling=true;const ticket=revision;
      try{
        if(view==="terminal" && vault)void panels.refreshFills(post,info);
        if(!p || Date.now()-lastScan<60000 || review)return;
        if(!rows.length){
          const ready=await factoryReady();
          if(ticket!==revision || review)return;
          if(ready!==installed || (ready && await f("count")>0n)){if(ticket===revision && !review)await refresh();}
          else lastScan=Date.now();
          return;
        }
        await directory(ticket);
        if(ticket===revision && view==="terminal" && vault && !review && !busy)await details(vault,ticket);
      }catch(error){if(ticket===revision)status("Vault refresh unavailable. Showing the previous read.");}
      finally{polling=false;}
    }
    setInterval(poll,20000);
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)poll();});
    async function prepare(key){
      if(busy)return;
      resetReview();
      const ticket=revision,version=reviewVersion,owner=wallet.account,toVault=vault;
      if(!owner||!active())return;
      try {
        p=await protocol();
        if(String(await wallet.request({method:"eth_chainId"})).toLowerCase()!==chain){
          await window.PairformStudio.switchNetwork(wallet,window.PairformStudio.networkFor(chain));
          status("Switched to HyperEVM testnet. Review your action again.");return;
        }
        let to=toVault, abi=p.vault, fn, args=[], data, label;
        const units=(id,d)=>{const n=p.parseUnits($(id).value.trim(),d);if(n<=0n)throw Error("Enter a positive amount.");return n;};
        if(key==="install"){
          if(await factoryReady())return refresh();
          if((await read("eth_getCode",[p.proxy,"latest"]))!==proxyCode)throw Error("Deployment proxy verification failed.");
          to=p.proxy;data=p.installData;label="Deploy the shared Pairform testnet factory at "+p.factoryAddress;
        } else if(key==="create"){
          if(!selected || !(await factoryReady()))throw Error("Select a trader and initialize the factory first.");
          to=p.factoryAddress;abi=p.factory;fn="create";args=[selected,p.vaultCode];label="Create the trader vault for "+selected+". Your wallet will allocate its collateral.";
        } else {
          if(!toVault||await f("vaultFor",[selected])!==toVault)throw Error("Reload this vault before continuing.");
          if(["approve","deposit","allocate"].includes(key)){
            const n=units("vault-usdc",6);label=amount(n)+" test USDC";
            if(key==="approve"){to=p.collateral;abi=p.usdc;fn="approve";args=[toVault,n];label="Approve this vault to spend "+label;}
            if(key==="allocate"){fn="allocate";args=[n];label="Move "+label+" from the vault to its own Core perps account.";}
            if(key==="deposit"){
              if(await call(p.collateral,p.usdc,"allowance",[owner,toVault])<n)throw Error("Approve this USDC amount first.");
              const quote=await v(toVault,"quoteDeposit",[n]);fn="deposit";args=[n,quote-quote/200n];label="Deposit "+label+" for approximately "+amount(quote,12)+" shares.";
            }
          } else if(key==="redeem"||key==="queue"){
            const n=units("vault-shares",12);
            if(key==="queue"){fn="requestExit";args=[n];label="Queue "+amount(n,12)+" shares. Payout is calculated at settlement.";}
            else{const quote=await v(toVault,"quoteRedeem",[n]);fn="redeem";args=[n,quote-quote/200n];label="Redeem "+amount(n,12)+" shares for approximately "+amount(quote)+" test USDC.";}
          } else if(key==="cancel"){
            if(!/^\d+$/.test($("vault-exit-id").value))throw Error("Enter your request number.");
            fn="cancelExit";args=[BigInt($("vault-exit-id").value)];label="Cancel redemption request #"+args[0]+" and recover the shares.";
          } else if(key==="sync"){
            if(!$("vault-market").value)throw Error("Select a testnet perpetual market.");
            fn="syncMarket";args=[Number($("vault-market").value)];label="Submit a testnet IOC order toward the vault’s on-chain target for "+$("vault-market").selectedOptions[0].textContent+".";
          } else {
            const methods={claim:["claim","Transfer your settled USDC to your wallet."],recall:["recall","Return available vault collateral toward HyperEVM."],confirm:["confirmMovement","Check arrival and unlock share accounting."],
              retry:["retryReturn","Resubmit a pending collateral return to this vault."],settle:["settleNext","Process the next redemption in queue."]};
            [fn,label]=methods[key];
          }
        }
        data=data||abi.encodeFunctionData(fn,args);
        const tx={from:owner,to,data,value:"0x0"};
        const gas=await read("eth_estimateGas",[tx]);
        const estimate=Number(BigInt(gas));
        if(estimate>3000000)throw Error("The gas estimate exceeds the testnet small-block limit.");
        tx.gas="0x"+Math.min(3000000,Math.ceil(estimate*1.1)).toString(16);
        if(ticket!==revision||version!==reviewVersion||owner!==wallet.account||!active())return;
        review={owner,tx,ticket};
        $("vault-review").innerHTML=`<p>${esc(label)}</p><p class="form-note">Chain 998 · Estimated gas ${Number(BigInt(gas)).toLocaleString()} · MetaMask shows the fee in test HYPE.</p><button type="button" class="tokenize-cta" id="vault-send">Confirm in MetaMask</button>`;
        status("Review the testnet transaction.");
        $("vault-review").scrollIntoView({block:"nearest"});
      }catch(error){if(ticket===revision&&version===reviewVersion)status(actionError(error));}
    }
    async function send(){
      const item=review;if(!item||busy)return;busy=true;resetReview();const version=reviewVersion;
      try{
        const [id,accounts]=await Promise.all([wallet.request({method:"eth_chainId"}),wallet.request({method:"eth_accounts"})]);
        if(id!==chain||accounts[0]?.toLowerCase()!==item.owner.toLowerCase()||item.ticket!==revision||version!==reviewVersion||!active())throw Error("Wallet or vault changed. Review again.");
        const hash=await wallet.request({method:"eth_sendTransaction",params:[{...item.tx,chainId:chain}]});
        status("Submitted on testnet. Transaction "+hash);
        for(let i=0;i<25;i++){
          await new Promise(r=>setTimeout(r,2400));
          if(!active()||wallet.account!==item.owner)return;
          const receipt=await read("eth_getTransactionReceipt",[hash]);
          if(receipt){
            if(receipt.status!=="0x1")throw Error("Transaction reverted on testnet: "+hash);
            const exit=receipt.logs.map(log=>{try{return p.vault.parseLog(log);}catch{return null;}}).find(e=>e?.name==="ExitRequested");
            await refresh();status("Confirmed on testnet. "+(exit?"Your redemption request is #"+exit.args.id+". ":"")+hash);return;
          }
        }
        status("Still pending. Check MetaMask activity and refresh before retrying. "+hash);
      }catch(error){if(active())status(error.message);}
      finally{busy=false;}
    }
    $("vault-view").addEventListener("click",e=>{
      const button=e.target.closest("button");if(!button)return;
      if(button.dataset.vaultAct)prepare(button.dataset.vaultAct);
      if(button.dataset.pickVault)selectTrader(button.dataset.pickVault);
      if(button.id==="vault-send")send();
    });
    $("vault-view").addEventListener("input",resetReview);
    $("vault-trader").addEventListener("input",()=>{
      if($("vault-setup").querySelector('[data-vault-act="create"]'))$("vault-setup").replaceChildren();
      status("Open the entered trader address to continue.");
    });
    $("vault-open").onclick=()=>selectTrader($("vault-trader").value.trim());
    $("vault-market").onchange=showPosition;
    $("vault-import").onclick=async()=>{
      const address=vault,owner=wallet.account;
      try{
        if(!address)return;
        if(await wallet.request({method:"eth_chainId"})!==chain){await window.PairformStudio.switchNetwork(wallet,window.PairformStudio.networkFor(chain));status("Select Add shares again on testnet.");return;}
        const symbol=await v(address,"symbol");
        if(address!==vault||owner!==wallet.account||!active())return;
        const added=await wallet.request({method:"wallet_watchAsset",params:{type:"ERC20",options:{address,symbol,decimals:12}}});
        status(added?"Vault shares added to MetaMask on HyperEVM testnet.":"Share import cancelled.");
      }catch(error){status(error.message);}
    };
    $("vault-refresh").onclick=refresh;
    $("vault-recent").onclick=async()=>{
      try{
        const trades=await post(info,{type:"recentTrades",coin:"BTC"});
        const wallets=[...new Set(trades.flatMap(t=>t.users||[]))].filter(a=>/^0x[0-9a-f]{40}$/i.test(a)).slice(0,6);
        $("vault-suggestions").innerHTML=wallets.map(a=>`<button class="outline" data-pick-vault="${a}">${short(a)}</button>`).join("");
        status(wallets.length?"Select a wallet from recent BTC testnet trades.":"No recent BTC testnet traders.");
      }catch(error){status(error.message);}
    };
    for(const event of ["pairform:network","pairform:account","pairform:close"])window.addEventListener(event,()=>{
      revision++;resetReview();if(active())refresh();else {view=routeKey="";panels.select("");}
    });
    return {show,selectTrader};
  }
  window.PairformVaultUI={init};
})();
