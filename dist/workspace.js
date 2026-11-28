(()=> {
  "use strict";
  function init({traders,details,lookup,esc,modal,pages,studio,cards}) {
    const $=id=>document.getElementById(id),feed=window.PairformFeed;
    const search=$("search-dialog"),menu=$("menu-dialog"),query=$("workspace-query");
    const accountMenu=$("account-menu"),rail=$("rail-nav");
    const mobile=matchMedia("(max-width: 980px)");
    function moveRail(){
      if(!mobile.matches && menu.open)menu.close();
      (mobile.matches?$("mobile-nav"):$("desktop-rail")).insertBefore(rail,mobile.matches?null:$("desktop-rail").querySelector(".rail-foot"));
    }
    moveRail();mobile.addEventListener("change",moveRail);
    $("open-menu").onclick=()=>{menu.showModal();};
    $("close-menu").onclick=()=>menu.close();
    rail.addEventListener("click",e=>{if(e.target.closest("a")&&menu.open)menu.close();});
    document.addEventListener("click",e=>{if(accountMenu.open&&!accountMenu.contains(e.target))accountMenu.open=false;});
    const time=t=>new Date(t).toLocaleTimeString("en-GB",{timeZone:"UTC",hour12:false});
    const price=n=>n===null?"—":"$"+n.toLocaleString("en-US",{maximumFractionDigits:n>=100?2:n>=1?4:8});
    const volume=n=>n===null?"—":"$"+Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:2}).format(n);
    const pct=n=>n===null?"—":`${n>0?"+":""}${n.toFixed(2)}%`;
    const sign=n=>n>0?"positive":n<0?"negative":"";
    let marketLimit=25;
    function ticker(){
      const status=feed.status.market;
      $("market-status").textContent=status==="Live"?"Live markets":status+" · Markets";
      $("market-status").dataset.live=String(status==="Live");
      const selected=["BTC","ETH","HYPE","SOL","XRP","DOGE","AVAX","LINK"].map(s=>feed.markets.find(q=>q.symbol===s)).filter(Boolean);
      if(!selected.length){$("tape-track").classList.remove("moving");$("tape-track").textContent=status==="Unavailable"?"Market data unavailable. Reconnecting…":"Connecting to Hyperliquid…";return;}
      const set=duplicate=>`<div class="tape-set" ${duplicate?'aria-hidden="true"':""}>${selected.map(m=>`<button type="button" data-quote="${esc(m.symbol)}" ${duplicate?'tabindex="-1"':""}><b>${esc(m.symbol)}</b><span>${price(m.price)}</span><em class="${sign(m.change)}">${pct(m.change)}</em></button>`).join("")}</div>`;
      $("tape-track").innerHTML=set(false)+set(true);$("tape-track").classList.add("moving");
    }
    let paused=matchMedia("(prefers-reduced-motion: reduce)").matches;
    function motion(){
      $("tape-track").classList.toggle("paused",paused);
      $("tape-toggle").setAttribute("aria-label",paused?"Resume ticker motion":"Pause ticker motion");
      $("tape-toggle").textContent=paused?"▶":"Ⅱ";
    }
    $("tape-toggle").onclick=()=>{paused=!paused;motion();};motion();
    let openQuote="";
    function showMarket(symbol){
      const m=feed.markets.find(r=>r.symbol===symbol);if(!m)return;
      openQuote=symbol;
      const lines=[["Mark price",price(m.price)],["24h change",pct(m.change)],["24h notional volume",volume(m.volume)],["Open interest",volume(m.oi)],["Hourly funding",m.funding===null?"—":(m.funding*100).toFixed(4)+"%"]];
      modal("PERPETUAL MARKET",`<h2>${esc(m.symbol)} perpetual</h2><p>Hyperliquid · ${esc(feed.status.market)} · Updated ${time(feed.status.marketTime)} UTC</p><div class="detail-stats">${lines.map(([k,v])=>`<div class="detail-stat"><span>${k}</span><strong>${v}</strong></div>`).join("")}</div>`);
    }
    $("tape-track").addEventListener("click",e=>{const b=e.target.closest("[data-quote]");if(b)showMarket(b.dataset.quote);});
    function markets(){
      if($("markets-view").hidden)return;
      const q=$("market-filter").value.trim().toUpperCase(),rows=feed.markets.filter(m=>m.symbol.toUpperCase().includes(q));
      $("markets-meta").textContent=`${feed.status.market} · Hyperliquid perpetuals${feed.status.marketTime?" · Updated "+time(feed.status.marketTime)+" UTC":""}`;
      const shown=rows.slice(0,marketLimit);
      $("market-rows").innerHTML=shown.map(m=>`<tr><td><button class="asset-link" data-quote="${esc(m.symbol)}">${esc(m.symbol)}</button></td><td>${price(m.price)}</td><td class="${sign(m.change)}">${pct(m.change)}</td><td>${volume(m.volume)}</td><td>${volume(m.oi)}</td><td>${m.funding===null?"—":(m.funding*100).toFixed(4)+"%"}</td></tr>`).join("");
      $("market-count").textContent=rows.length?`Showing ${shown.length} of ${rows.length} markets`:feed.markets.length?"No matching markets.":"Waiting for market data.";
      $("market-more").hidden=shown.length>=rows.length;
    }
    $("market-rows").addEventListener("click",e=>{const b=e.target.closest("[data-quote]");if(b)showMarket(b.dataset.quote);});
    $("market-more").onclick=()=>{marketLimit+=25;markets();};
    $("market-filter").oninput=()=>{marketLimit=25;markets();};
    function chain(){
      const block=feed.blocks[0];
      $("head-block").textContent=block?`${feed.status.chain==="Live"?"":feed.status.chain+" · "}#${block.number.toLocaleString("en-US")}`:"HyperEVM · "+feed.status.chain;
      if($("chain-view").hidden)return;
      $("chain-meta").textContent=`${feed.status.chain} · Latest block sampled every 6 seconds${block?" · Last block "+time(block.time*1000)+" UTC":""}`;
      const gasShare=block?.gasLimit>0 && Number.isFinite(block.gas)?block.gas/block.gasLimit*100:null;
      cards("chain-metrics",[
        ["layers","Latest block",block?block.number.toLocaleString("en-US"):"—","HyperEVM mainnet"],
        ["activity","Transactions",block?String(block.count):"—","Included in this block"],
        ["bars","Gas utilization",gasShare===null?"—":gasShare.toFixed(2)+"%","Gas used / block gas limit"],
        ["target","Base fee",Number.isFinite(block?.baseFee)?(block.baseFee/1e9).toLocaleString("en-US",{maximumFractionDigits:9}):"—","Gwei per unit of gas"]
      ]);
      $("block-rows").innerHTML=feed.blocks.map(b=>`<tr><td><a target="_blank" rel="noopener noreferrer" class="inline-link" href="https://hyperevmscan.io/block/${b.number}">#${b.number.toLocaleString("en-US")}</a></td><td>${time(b.time*1000)}</td><td>${b.count}</td><td>${b.gas===null?"—":b.gas.toLocaleString("en-US")}</td><td>${b.baseFee===null?"—":(b.baseFee/1e9).toLocaleString("en-US",{maximumFractionDigits:5})+" gwei"}</td></tr>`).join("");
    }
    const pageNames={overview:"Overview",traders:"Trader directory",vtokens:"Vault tokens","reference-contracts":"Reference contracts",markets:"Markets",chain:"Chain activity","project-token":"Pairform token",compare:"Compare traders",watchlist:"Watchlist",terminal:"Terminal","legacy-studio":"Reference token studio",issuances:"My tokens"};
    let actions=[];
    function results(){
      const q=query.value.toLowerCase().trim();
      const groups=[
        ["Pages",pages.filter(k=>!q||k.includes(q)||pageNames[k].toLowerCase().includes(q)).map(k=>[pageNames[k],"Open page",()=>{location.hash=k;}])],
        ["Traders",traders().filter(v=>!q||v.name.toLowerCase().includes(q)||v.id.toLowerCase().includes(q)).slice(0,q?8:3).map(v=>[v.name,v.id.slice(0,8)+"…"+v.id.slice(-5),()=>details(v.id)])],
        ["Markets",feed.markets.filter(m=>!q||m.symbol.toLowerCase().includes(q)).slice(0,q?8:3).map(m=>[m.symbol+" perpetual",price(m.price),()=>showMarket(m.symbol)])]
      ];
      if(/^0x[a-f0-9]{40}$/.test(q) && !traders().some(t=>t.id===q))groups.unshift(["Wallet lookup",[[q,"Open trader profile",()=>lookup(q)]]]);
      actions=[];
      $("workspace-results").innerHTML=groups.filter(([,rows])=>rows.length).map(([title,rows])=>`<div class="result-group"><h3>${title}</h3>${rows.map(([name,subtitle,action])=>{const idx=actions.push(action)-1;return `<button data-result="${idx}" type="button"><strong>${esc(name)}</strong><small>${esc(subtitle)}</small></button>`;}).join("")}</div>`).join("")||'<p class="empty">No matching traders, markets, or pages.</p>';
    }
    function openSearch(){if($("dashboard").hidden)return;if(menu.open)menu.close();if($("dialog").open)$("dialog").close();accountMenu.open=false;query.value="";results();if(!search.open)search.showModal();query.focus();}
    $("open-search").onclick=openSearch;$("close-search").onclick=()=>search.close();
    query.oninput=results;
    $("workspace-results").addEventListener("click",e=>{const b=e.target.closest("[data-result]");if(!b)return;const action=actions[Number(b.dataset.result)];search.close();action?.();});
    search.addEventListener("keydown",e=>{
      const buttons=[...$("workspace-results").querySelectorAll("button")];
      if(!buttons.length)return;
      if(e.key==="Enter"&&e.target===query){e.preventDefault();buttons[0].click();}
      if(e.key!=="ArrowDown"&&e.key!=="ArrowUp")return;
      e.preventDefault();
      const index=buttons.indexOf(document.activeElement);
      const next=e.key==="ArrowDown"?(index+1)%buttons.length:(index<=0?buttons.length-1:index-1);
      buttons[next].focus();
    });
    document.addEventListener("keydown",e=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"&&!$("dashboard").hidden){e.preventDefault();openSearch();}
      if(e.key==="Escape")accountMenu.open=false;
    });
    for(const dlg of [search,menu])dlg.addEventListener("click",e=>{if(e.target!==dlg)return;const r=dlg.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dlg.close();});
    $("dialog").addEventListener("close",()=>{openQuote="";});
    window.addEventListener("pairform:feed",e=>{
      if(e.detail==="market"){
        ticker();markets();
        if(openQuote && $("dialog").open && $("dialog-type").textContent==="PERPETUAL MARKET"){
          if(feed.markets.some(row=>row.symbol===openQuote))showMarket(openQuote);
          else modal("PERPETUAL MARKET","<h2>"+esc(openQuote)+" perpetual</h2><p>This market has no current quote.</p>");
        }
      }else if(e.detail==="chain")chain();
    });
    ticker();chain();
    return {render(){markets();chain();if(!$("issuances-view").hidden){studio.history();studio.receipts();}}};
  }
  window.PairformWorkspace={init};
})();
