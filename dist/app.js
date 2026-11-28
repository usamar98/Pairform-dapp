window.addEventListener("pairform:open", function initializeDashboard(){
  "use strict";
  const $ = id => document.getElementById(id);
  const D = window.TraderData;
  const cached = D.read("traders.snapshot.v1", null);
  let snapshot = D.validate(cached) && cached.asOf > window.TRADER_SNAPSHOT.asOf ? cached : window.TRADER_SNAPSHOT;
  const extraProfiles = new Map();
  const storedProfiles = D.read("traders.profiles.v1", []);
  if (Array.isArray(storedProfiles)) {
    for (const profile of storedProfiles.filter(D.validTrader)) extraProfiles.set(profile.id, profile);
  }
  function directory() {
    const listed = new Set(snapshot.traders.map(t => t.id));
    return [...snapshot.traders, ...[...extraProfiles.values()].filter(t => !listed.has(t.id))];
  }
  let traders = directory();
  const storedList = D.read("watchlist", []);
  const saved = new Set(Array.isArray(storedList) ? storedList.filter(D.validId).map(id => id.toLowerCase()) : []);
  const pages = ["overview","traders","vtokens","reference-contracts","markets","chain","project-token","compare","watchlist","terminal","legacy-studio","issuances"];
  const state = {view:"overview", period:"month", spot:0, page:1, sort:"equity", query:"", pair:[]};
  const pageSize = 6;
  const icons = {
    menu:'<path d="M3 6h18M3 12h18M3 18h18"/>',
    token:'<path d="m12 2 8 4.5v10L12 22l-8-5.5v-10zM4 6.5l8 5L20 6.5M12 12v10"/>',
    overview:'<rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><rect x="14" y="14" width="7" height="7" rx="1.4"/>',
    compare:'<path d="M4 20h16M6 16V9m6 7V4m6 12v-5"/>',
    bookmark:'<path d="M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4z"/>',
    network:'<path d="M2 14c3.5 0 5.1-9 9.2-9 1.8 0 2.5.8 3.3 3.2.7 1.8 1.3 2.2 2.1 2.2 1.7 0 2.3-3.2 4.2-3.2 1.1 0 1.7.9 1.7 2.3 0 4.6-2.6 9.4-5.5 9.4-2.4 0-3.2-3.6-5.3-3.6-2.1 0-3.3 4.1-6.3 4.1-2.4 0-4-1.6-4-3.6 0-.8.1-1.2.6-1.8Z"/>',
    refresh:'<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.5 8.5a7 7 0 0 1 11.6-3L20 9m-1.5 6.5a7 7 0 0 1-11.6 3L4 15"/>',
    activity:'<path d="M2 13h4l3-8 5 15 3-9 2 2h3"/>',
    layers:'<path d="m3 8 9-5 9 5-9 5-9-5Zm0 4 9 5 9-5M3 16l9 5 9-5"/>',
    wallet:'<path d="M20 8V6a2 2 0 0 0-2-2l-13 2a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h15V8H5"/><path d="M20 12h-5v4h5"/>',
    target:'<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>',
    bars:'<path d="M3 20h18M5 16v-5m5 5V6m5 10V9m5 7V4"/>',
    search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
    sort:'<path d="M4 6h16M4 12h11M4 18h6"/>',
    down:'<path d="m7 10 5 5 5-5"/>',
    focus:'<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/><circle cx="12" cy="12" r="2.5"/>',
    info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>',
    close:'<path d="m6 6 12 12M18 6 6 18"/>',
    detail:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 4v16m4-10h5m-5 4h3"/>'
  };
  function icon(name) {
    return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="${name==="network"?"currentColor":"none"}" stroke="${name==="network"?"none":"currentColor"}" stroke-linecap="round" stroke-linejoin="round">${icons[name] || ""}</svg>`;
  }
  function esc(value) {return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
  document.querySelectorAll("i[data-icon]").forEach(el => el.innerHTML = icon(el.dataset.icon));
  const compactNumber = new Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:2});
  const fullMoney = new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0});
  const dateFmt = new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",timeZone:"UTC"});
  const hourFmt = new Intl.DateTimeFormat("en-GB",{hour:"2-digit",minute:"2-digit",timeZone:"UTC"});
  const money = (n,signed=false) => `${n<0?"−":signed&&n>0?"+":""}$${compactNumber.format(Math.abs(n))}`;
  const signClass = n => n>0?"positive":n<0?"negative":"";
  const shortId = id => id.slice(0,6) + "…" + id.slice(-4);

  const periodNames = {day:"1D",week:"7D",month:"30D"};
  const sum = (rows, fn) => rows.reduce((n,v) => n+fn(v),0);
  const featured = () => [...snapshot.traders].sort((a,b) => b.volume-a.volume).slice(0,3);
  let noticeTimer;
  function notify(text) {
    $("notice").textContent = text;
    $("notice").classList.add("notice-on");
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(()=>$("notice").classList.remove("notice-on"),4500);
  }
  const feed=window.PairformFeed;
  const formatTime=t=>new Date(t).toLocaleString("en-GB",{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"UTC"})+" UTC";
  const observed=t=>t.history.month.at(-1)[0];
  const optionalMoney=(v,signed=false)=>Number.isFinite(v)?money(v,signed):"—";
  let portfolioStatus="Saved portfolios", errorsById=new Set();
  function cards(id,entries) {
    const colors=[["var(--chart-line)","#452f25"],["var(--text)","#393c35"],["var(--muted)","#323b35"],["var(--mint)","#2c3f35"]];
    $(id).innerHTML=entries.map(([glyph,label,value,note,trader],index)=>{
      const [accent,tint]=colors[index%colors.length];
      const profile=trader?`<button type="button" class="performance-profile" data-lookup="${esc(trader)}" aria-label="Open trader profile ${esc(trader)}">${shortId(trader)} ↗</button>`:"";
      return `<article class="metric" style="--accent:${accent};--tint:${tint}"><div class="metric-label"><span class="metric-icon">${icon(glyph)}</span>${esc(label)}</div><div class="metric-value">${esc(value)}</div><div class="metric-foot">${esc(note)}</div>${profile}</article>`;
    }).join("");
  }
  let performancePeriod="day";
  const rankingDollars=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"});
  function renderPerformance(){
    if(state.view!=="overview")return;
    const board=feed.leaderboard, p=board?.periods[performancePeriod];
    const source=$("performance-source"), status=feed.status.performance;
    if(board){
      const saved=status==="Saved snapshot" || Date.now()-board.asOf>3600000;
      source.textContent=p.active.toLocaleString("en-US")+" wallets with volume · "+(saved?"Saved snapshot ":"Snapshot ")+formatTime(board.asOf);
    }else source.textContent=status==="Unavailable"?"Performance unavailable. Retrying automatically.":"Reading trader performance…";
    const percent=n=>n.toLocaleString("en-US",{maximumFractionDigits:2})+"%";
    const returns=row=>Number.isFinite(row?.roi)?"Return "+percent(row.roi*100):"Return unavailable";
    cards("performance-cards",[
      ["activity","Highest trading P&L",optionalMoney(p?.highest.pnl,true),p?returns(p.highest):"",p?.highest.id],
      ["bars","Lowest trading P&L",optionalMoney(p?.lowest.pnl,true),p?returns(p.lowest):"",p?.lowest.id],
      ["layers","Highest trading volume",optionalMoney(p?.mostVolume.volume),p?"Trading P&L "+money(p.mostVolume.pnl,true):"",p?.mostVolume.id],
      ["target","Profitable traders",p?percent(p.profitable/p.active*100):"—",p?p.profitable.toLocaleString("en-US")+" of "+p.active.toLocaleString("en-US")+" active wallets":""]
    ]);
    $("top-pnl-heading").textContent=(performancePeriod==="day"?"24H":periodNames[performancePeriod])+" P&L";
    $("top-trader-rows").innerHTML=p?p.topTraders.map((row,index)=>{
      const wallet=esc(row.id);
      const roi=row.roi===null?"—":(row.roi>0?"+":"")+percent(row.roi*100);
      return `<tr><td>${index+1}</td><td><button type="button" class="top-trader-wallet inline-link" data-lookup="${wallet}" title="${wallet}" aria-label="Open trader profile ${wallet}"><span class="wallet-full">${wallet}</span><span class="wallet-short">${shortId(row.id)}</span></button></td><td class="${signClass(row.pnl)}">${row.pnl>0?"+":""}${rankingDollars.format(row.pnl)}</td><td class="${signClass(row.roi)}">${roi}</td><td>${rankingDollars.format(row.volume)}</td></tr>`;
    }).join(""):`<tr><td colspan="5">${status==="Unavailable"?"Trader rankings unavailable.":"Loading trader rankings…"}</td></tr>`;
  }
  $("performance-period").addEventListener("click",event=>{
    const button=event.target.closest("button[data-window]");
    if(!button)return;
    performancePeriod=button.dataset.window;
    for(const item of $("performance-period").querySelectorAll("button"))item.setAttribute("aria-pressed",String(item===button));
    renderPerformance();
  });
  function renderMetrics() {
    const cohort=snapshot.traders, count=cohort.length;
    cards("metrics",[
      ["wallet","Combined equity",money(sum(cohort,t=>t.equity)),"Combined value of "+count+" featured wallets"],
      ["activity","30D trading P&L",money(sum(cohort,t=>D.change(t)),true),"Change in reported cumulative P&L"],
      ["layers","30D volume",money(sum(cohort,t=>t.volume)),"Total reported portfolio volume"],
      ["target","Profitable wallets",cohort.filter(t=>D.change(t)>0).length+" / "+count,"Positive trading P&L over 30 days"]
    ]);
  }
  function renderAccount() {
    const a=feed.account,account=window.PairformWallet.account;
    if(!account || state.view!=="overview")return;
    const at=a?.time || feed.status.accountTime;
    $("account-source").textContent=shortId(account)+" · Mainnet perpetuals · "+feed.status.account+(at?" · "+formatTime(at):"");
    cards("account-metrics",[
      ["wallet","Account equity",optionalMoney(a?.equity),"Default perpetuals account"],
      ["layers","Withdrawable",optionalMoney(a?.withdrawable),"Available to withdraw"],
      ["bars","Open positions",a?String(a.positions.length):"—","Gross exposure "+optionalMoney(a?.exposure)],
      ["activity","Unrealized P&L",optionalMoney(a?.pnl,true),"Margin used "+optionalMoney(a?.margin)]
    ]);
    const host=$("account-positions");
    if(!a || !a.positions.length){
      host.textContent=a?"This wallet has no open positions on the default perpetuals exchange.":feed.status.account==="Unavailable"?"Account data unavailable. Retrying automatically.":"Reading this wallet’s positions…";
      return;
    }
    const body=a.positions.map(p=>`<tr><td>${esc(p.symbol)}</td><td>${p.size>0?"Long":"Short"}</td><td>${Math.abs(p.size).toLocaleString("en-US",{maximumFractionDigits:8})}</td><td>${optionalMoney(p.value)}</td><td class="${signClass(p.pnl)}">${optionalMoney(p.pnl,true)}</td></tr>`).join("");
    host.innerHTML='<div class="table-scroll"><table><thead><tr><th>Market</th><th>Side</th><th>Size</th><th>Position value</th><th>Unrealized P&amp;L</th></tr></thead><tbody>'+body+'</tbody></table></div>';
  }
  function renderGas(){
    if(state.view!=="overview")return;
    $("wallet-gas").innerHTML=[["mainnetHype","Mainnet HYPE"],["testnetHype","Testnet HYPE"]].map(([key,label])=>{
      const at=feed.status[key+"Time"];
      return `<div><span>${label}</span><strong>${esc(feed.balances[key] ?? "—")}</strong><small>${esc(feed.status[key]+(at?" · "+hourFmt.format(at)+" UTC":""))}</small></div>`;
    }).join("");
  }
  function renderMarketCards(){
    if(state.view!=="overview" && state.view!=="markets")return;
    const rows=feed.markets,totals=feed.marketTotals(rows);
    const coverage=n=>rows.length?n+" of "+rows.length+" priced markets":"Waiting for market quotes";
    const entries=[
      ["bars","24h perp volume",optionalMoney(totals.volume.value),coverage(totals.volume.count)],
      ["layers","Open interest",optionalMoney(totals.interest.value),coverage(totals.interest.count)],
      ["activity","Advancing markets",totals.movers?totals.gainers+" / "+totals.movers:"—","Mark price above the prior day"],
      ["target","Volume leader",totals.leader?.symbol || "—",totals.leader?optionalMoney(totals.leader.volume)+" traded in 24h":"Waiting for market quotes"]
    ];
    cards(state.view==="markets"?"markets-metrics":"overview-market-metrics",entries);
    $("overview-market-source").textContent="Hyperliquid mainnet · "+feed.status.market+(feed.status.marketTime?" · "+formatTime(feed.status.marketTime):"");
  }
  let chartPoints = [], geometry = null;
  function renderChart() {
    if (state.view !== "overview") return;
    $("ranges").innerHTML = Object.entries(periodNames).map(([key,name])=>`<button data-period="${key}" aria-pressed="${state.period===key}">${name}</button>`).join("");
    const trader=featured()[state.spot] || featured()[0];
    chartPoints = trader.history[state.period];
    $("chart-wallet").textContent=trader.name+" equity";
    const plot = $("plot"), w = plot.clientWidth, h = plot.clientHeight;
    if (w < 1 || h < 1) return;
    if (!chartPoints.length) {geometry=null;plot.textContent="History is unavailable for this wallet.";return;}
    const values = chartPoints.map(p=>p[1]);
    const min = Math.min(...values), max = Math.max(...values);
    const span = max-min || Math.max(1,Math.abs(min)*.02);
    const power = 10**Math.floor(Math.log10(span/3));
    const step = [1,2,2.5,5,10].map(x=>x*power).find(x=>x>=span/3) || power*10;
    const low = Math.floor(min/step)*step, high = Math.max(low+step,Math.ceil(max/step)*step);
    const x0 = 4, x1 = w-59, y0 = 9, y1 = h-25;
    const start=chartPoints[0][0],duration=chartPoints.at(-1)[0]-start;
    const x=i=>duration?x0+(chartPoints[i][0]-start)/duration*(x1-x0):x1;
    const y = n => y1-(n-low)/(high-low)*(y1-y0);
    geometry={x,y,x0,x1,y0,y1,w};
    const path=values.map((n,i)=>`${i?"L":"M"}${x(i).toFixed(2)},${y(n).toFixed(2)}`).join(" ");
    const rows=[];
    for(let n=low;n<=high+step*.001;n+=step) rows.push(`<line x1="${x0}" x2="${x1+4}" y1="${y(n)}" y2="${y(n)}" stroke="#49544d" stroke-dasharray="3 5"/><text x="${w-2}" y="${y(n)+4}" text-anchor="end" class="axis">${money(n)}</text>`);
    const ticks=w<420?4:6;
    const labels=Array.from({length:ticks},(_,i)=>{
      const k=Math.round(i*(values.length-1)/(ticks-1));
      return `<text x="${x(k)}" y="${h-3}" text-anchor="${i===0?"start":i===ticks-1?"end":"middle"}" class="axis">${(state.period==="day"?hourFmt:dateFmt).format(chartPoints[k][0])}</text>`;
    }).join("");
    const last=values.length-1;
    plot.innerHTML=`<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Account equity for ${esc(trader.name)}, ${periodNames[state.period]}, from ${fullMoney.format(values[0])} to ${fullMoney.format(values[last])}"><defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--chart-line)" stop-opacity=".22"/><stop offset="100%" stop-color="var(--chart-line)" stop-opacity=".015"/></linearGradient></defs>${rows.join("")}<path d="${path} L${x1},${y1} L${x0},${y1} Z" fill="url(#area)"/><path d="${path}" stroke="var(--chart-line)" fill="none" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x1}" cy="${y(values[last])}" r="6.5" fill="var(--chart-line)" opacity=".15"/><circle cx="${x1}" cy="${y(values[last])}" r="3.2" fill="var(--chart-line)"/>${labels}<g id="cross"></g></svg><div class="chart-tip" hidden></div>`;
    plot.dataset.index=String(last);
  }
  function inspectChart(index) {
    if (!geometry || !chartPoints.length) return;
    const {x,y,y0,y1,w} = geometry;
    const [t,n]=chartPoints[index], plot=$("plot"), tip=plot.querySelector(".chart-tip");
    plot.dataset.index=String(index);
    $("cross").innerHTML=`<line x1="${x(index)}" x2="${x(index)}" y1="${y0}" y2="${y1}" stroke="#c4b4a9" stroke-dasharray="3 3"/><circle cx="${x(index)}" cy="${y(n)}" r="4" fill="var(--chart-line)" stroke="#241b16" stroke-width="2"/>`;
    tip.innerHTML=`<small>${dateFmt.format(t)} · ${hourFmt.format(t)} UTC</small>${fullMoney.format(n)}`;
    tip.hidden=false;
    tip.style.left=Math.max(0,Math.min(w-tip.offsetWidth,x(index)+10))+"px";
    tip.style.top=Math.min(y1-40,Math.max(0,y(n)-48))+"px";
  }
  function resetCross() {if ($("cross")) {$("cross").replaceChildren();$("plot").querySelector(".chart-tip").hidden=true;}}
  $("plot").addEventListener("pointermove",e=>{
    if(!geometry)return;
    const {x0,x1}=geometry;
    const fraction=(e.clientX-$("plot").getBoundingClientRect().left-x0)/(x1-x0);
    const time=chartPoints[0][0]+fraction*(chartPoints.at(-1)[0]-chartPoints[0][0]);
    let nearest=0;for(let i=1;i<chartPoints.length;i++)if(Math.abs(chartPoints[i][0]-time)<Math.abs(chartPoints[nearest][0]-time))nearest=i;
    inspectChart(nearest);
  });
  $("plot").addEventListener("pointerleave",resetCross);
  $("plot").addEventListener("blur",resetCross);
  $("plot").addEventListener("keydown",e=>{
    if (!geometry || !["ArrowLeft","ArrowRight"].includes(e.key)) return;
    e.preventDefault();
    inspectChart(Math.max(0,Math.min(chartPoints.length-1,Number($("plot").dataset.index)+(e.key==="ArrowRight"?1:-1))));
  });
  $("ranges").addEventListener("click",e=>{
    const button=e.target.closest("[data-period]");if(!button)return;
    state.period=button.dataset.period;renderChart();$("ranges").querySelector(`[data-period="${state.period}"]`).focus({preventScroll:true});
  });
  function featuredTrend(){
    const canvas=$("featured-trend"),bounds=canvas.getBoundingClientRect();
    if(!bounds.width || !bounds.height)return;
    const points=featured()[state.spot]?.history.month;
    if(!points?.length)return;
    const scale=Math.min(devicePixelRatio||1,2),w=bounds.width,h=bounds.height;
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
    const ctx=canvas.getContext("2d");if(!ctx)return;
    ctx.scale(scale,scale);
    const values=points.map(p=>p[2]),low=Math.min(...values),span=Math.max(...values)-low;
    const elapsed=points.at(-1)[0]-points[0][0] || 1;
    const xy=([time,,pnl])=>[(time-points[0][0])/elapsed*w,span?h*.83-(pnl-low)/span*h*.48:h*.55];
    ctx.beginPath();points.forEach((p,i)=>{const [x,y]=xy(p);if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);});
    ctx.lineWidth=1.8;ctx.strokeStyle="#ff986e";ctx.stroke();
    ctx.lineTo(w,h);ctx.lineTo(0,h);ctx.closePath();
    const fill=ctx.createLinearGradient(0,0,0,h);fill.addColorStop(0,"rgba(252,101,58,.24)");fill.addColorStop(1,"rgba(252,101,58,0)");
    ctx.fillStyle=fill;ctx.fill();
  }
  function renderSpot() {
    const candidates=featured(), selected=candidates[state.spot] || candidates[0];
    $("spot-pages").innerHTML=candidates.map((v,i)=>`<button class="spot-dot" data-spot="${i}" aria-label="Feature ${esc(v.name)}" aria-pressed="${v.id===selected.id}"></button>`).join("");
    $("spot-content").innerHTML=`<div class="spot-index">#${String(state.spot+1).padStart(2,"0")} BY 30D VOLUME · 30D P&amp;L TREND</div><h2>${esc(selected.name)}</h2><div class="spot-stats"><div><span>Account equity</span><strong>${money(selected.equity)}</strong></div><div><span>30D P&amp;L</span><strong>${money(D.change(selected),true)}</strong></div></div><div class="spot-bottom"><button class="spot-action" data-detail="${selected.id}">${icon("detail")}View trader</button><small>${shortId(selected.id)}</small></div>`;
    featuredTrend();
  }
  $("spot-pages").addEventListener("click",e=>{
    const b=e.target.closest("[data-spot]");if(!b)return;
    state.spot=Number(b.dataset.spot);renderSpot();renderChart();$("spot-pages").querySelector(`[data-spot="${state.spot}"]`).focus({preventScroll:true});
  });
  const colors=[["#9a3b1d","#f8d7c5"],["#285d46","#d6e8d9"],["#50574c","#e2e5d9"],["#834727","#efdbc6"],["#384c46","#d5e3dd"]];
  function avatar(v) {
    const index=traders.indexOf(v),[accent,tint]=colors[index%colors.length];
    const patterns=[
      '<path d="M4 17V9h3v8zm5 0V5h3v12zm5 0V2h3v15z" fill="currentColor"/>',
      '<path d="m3 15 4-7 4 6 4-10 5 11-5-3-4 7-5-6z" fill="currentColor"/>',
      '<path d="m11 2 8 9-8 9-8-9z M11 6l-4 5 4 5 4-5z" fill="currentColor" fill-rule="evenodd"/>',
      '<path d="M4 17V9l4-4v12zm6 0V7l4-4v14zm6 0v-5l4-4v9z" fill="currentColor"/>',
      '<circle cx="10" cy="10" r="6" stroke="currentColor" fill="none" stroke-width="2"/><path d="m3 18 15-15" stroke="currentColor" stroke-width="2"/>'
    ];
    return `<span class="avatar" aria-hidden="true" style="--accent:${accent};--tint:${tint}"><svg viewBox="0 0 22 22">${patterns[index%patterns.length]}</svg></span>`;
  }
  function spark(v) {
    const values=v.history.month.map(p=>p[2]), min=Math.min(...values),span=Math.max(...values)-min||1;
    const points=v.history.month,elapsed=points.at(-1)[0]-points[0][0] || 1;
    const coords=values.map((n,i)=>`${2+(points[i][0]-points[0][0])/elapsed*72},${21-(n-min)/span*18}`).join(" ");
    return `<svg class="spark ${signClass(D.change(v))}" viewBox="0 0 76 24" aria-label="Monthly profit and loss trend"><polyline points="${coords}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
  function renderTable() {
    const watch=state.view==="watchlist", listed=traders.filter(v=>!watch || saved.has(v.id));
    const query=state.query.trim().toLowerCase();
    const rows=listed.filter(v=>v.name.toLowerCase().includes(query)||v.id.includes(query));
    if(state.sort==="name") rows.sort((a,b)=>a.name.localeCompare(b.name));
    else if(state.sort==="pnl")rows.sort((a,b)=>D.change(b)-D.change(a));
    else if(state.sort==="volume")rows.sort((a,b)=>b.volume-a.volume);
    else rows.sort((a,b)=>b.equity-a.equity);
    const missing = watch ? [...saved].filter(id => !traders.some(t => t.id === id)) : [];
    for (const id of missing.filter(id => id.includes(query))) rows.push({id, missing:true});
    const max=Math.max(1,Math.ceil(rows.length/pageSize));
    state.page=Math.min(state.page,max);
    const offset=(state.page-1)*pageSize, visible=rows.slice(offset,offset+pageSize);
    $("directory-title").textContent=watch?"Saved traders":"Trader directory";
    $("table-count").textContent=String(listed.length+missing.length);
    $("trader-rows").innerHTML=visible.map(v=>{
      if (v.missing) return `<tr><td class="rank">–</td><td><button class="row-name" data-lookup="${v.id}">${shortId(v.id)}</button></td><td colspan="4">Open this saved address to load its trader profile.</td><td class="save-cell"><button class="icon-btn saved" data-save="${v.id}" aria-label="Remove ${v.id} from watchlist">${icon("bookmark")}</button></td></tr>`;
      const active=saved.has(v.id), pnl=D.change(v);
      return `<tr><td class="rank">${String(offset+visible.indexOf(v)+1).padStart(2,"0")}</td><td><button class="row-name" data-detail="${v.id}">${avatar(v)}<span><strong>${esc(v.name)}</strong><small title="${esc(formatTime(observed(v)))}">${shortId(v.id)}${errorsById.has(v.id)?" · saved":""}</small></span></button></td><td class="number">${money(v.equity)}</td><td class="number ${signClass(pnl)}">${money(pnl,true)}</td><td class="number">${money(v.volume)}</td><td class="spark-cell">${spark(v)}</td><td class="save-cell"><button class="icon-btn ${active?"saved":""}" data-save="${v.id}" aria-pressed="${active}" aria-label="${active?"Remove":"Save"} ${esc(v.name)} ${active?"from":"to"} watchlist">${icon("bookmark")}</button></td></tr>`;
    }).join("");
    $("empty").hidden=rows.length>0;
    $("empty").textContent=query?"No traders match your search.":watch?"Save a trader in the explorer to see it here.":"No traders available.";
    if (!watch && !rows.length && D.validId(query)) {
      const button=document.createElement("button");
      button.className="outline";button.dataset.lookup=query;button.textContent="Look up trader on Hyperliquid";
      $("empty").replaceChildren(button);
    }
    $("page-info").textContent=rows.length?`Showing ${offset+1}–${offset+visible.length} of ${rows.length} traders`:"0 traders";
    $("pagination").innerHTML=max>1?Array.from({length:max},(_,i)=>`<button class="page-btn" data-page="${i+1}" aria-label="Page ${i+1}" ${state.page===i+1?'aria-current="page"':""}>${i+1}</button>`).join(""):"";
    $("nav-count").textContent=String(saved.size)||"";
    if ($("nav-count").textContent==="0") $("nav-count").textContent="";
  }
  function renderCompare() {
    const defaults=traders.slice(0,2).map(v=>v.id);
    const pair=state.pair.map(id=>traders.find(v=>v.id===id)?.id);
    state.pair=[pair[0]||defaults[0],pair[1]||defaults[1]];
    if(state.pair[0]===state.pair[1]) state.pair[1]=traders.find(v=>v.id!==state.pair[0])?.id;
    const [a,b]=state.pair.map(id=>traders.find(v=>v.id===id));
    if(!a||!b){$("comparison").textContent="Two traders are needed for comparison.";return;}
    const picks=[a,b].map((v,i)=>`<label class="pick">Trader ${i+1}<select data-pick="${i}">${traders.map(x=>`<option value="${x.id}" ${x.id===v.id?"selected":""} ${x.id===state.pair[1-i]?"disabled":""}>${esc(x.name)}</option>`).join("")}</select>${icon("down")}</label>`).join("");
    const metrics=[
      ["Account equity",v=>fullMoney.format(v.equity)],
      ["30D volume",v=>money(v.volume)],
      ["24H P&L",v=>money(D.change(v,"day"),true)],
      ["7D P&L",v=>money(D.change(v,"week"),true)],
      ["30D P&L",v=>money(D.change(v),true)],
      ["30D P&L trend",v=>spark(v)]
    ];
    $("comparison").innerHTML=`<section class="panel compare-panel"><div class="panel-title">${icon("compare")}<h2>Side-by-side comparison</h2></div><div class="compare-picks">${picks}</div><table class="compare-table"><thead><tr><th>Metric</th><th>${esc(a.name)}</th><th>${esc(b.name)}</th></tr></thead><tbody>${metrics.map(([label,fn])=>`<tr><td>${label}</td><td>${fn(a)}</td><td>${fn(b)}</td></tr>`).join("")}</tbody></table><p class="compare-caption">P&L is the dollar change in trading profit over each period. Equity also changes with deposits and withdrawals.</p></section>`;
  }
  function showModal(type,body) {
    if(type!=="TRADER PROFILE")dialogTrader=null;
    $("dialog-type").textContent=type;$("dialog-body").innerHTML=body;
    if(!$("dialog").open) $("dialog").showModal();
  }
  let dialogTrader=null;
  let lookupVersion=0;
  function persistProfiles() {
    return D.write("traders.profiles.v1",[...extraProfiles.values()].filter(t=>saved.has(t.id)));
  }
  async function resolveTrader(address, refresh=false) {
    const id=address.toLowerCase(), known=traders.find(t=>t.id===id);
    if(known && !refresh && Date.now()-known.asOf<300000)return known;
    const profile=await D.loadTrader(id);
    if(snapshot.traders.some(t=>t.id===id))acceptFeatured(new Map([[id,profile]]));
    else extraProfiles.set(id,newest(extraProfiles.get(id),profile));
    errorsById.delete(id);
    traders=directory();
    if(saved.has(id))persistProfiles();
    updateResearchViews();
    return profile;
  }
  async function lookup(address, refresh=false) {
    if(!D.validId(address))return;
    const id=address.toLowerCase();
    if(!refresh && traders.some(t=>t.id===id && Date.now()-t.asOf<300000)){details(id);return;}
    const ticket=++lookupVersion;
    dialogTrader=id;
    showModal("TRADER PROFILE","<h2>Loading trader profile</h2><p>Reading this wallet’s public Hyperliquid portfolio…</p>");
    const active=()=>ticket===lookupVersion && dialogTrader===id && $("dialog").open && !$("dashboard").hidden;
    try {
      await resolveTrader(id,refresh);
      if(active())details(id);
    } catch(error) {
      if(active())showModal("TRADER PROFILE",`<h2>Profile unavailable</h2><p>${esc(error.message || "The portfolio could not be loaded.")}</p><button class="outline" data-lookup="${id}" data-refresh="${refresh}">Try again</button>`);
    }
  }
  function details(id) {
    const v=traders.find(row=>row.id===id);if(!v)return;
    dialogTrader=id;
    const pnl=D.change(v), active=saved.has(id);
    const fields=[["Account equity",money(v.equity)],["24H trading P&L",money(D.change(v,"day"),true)],["30D trading P&L",money(pnl,true)],["30D volume",money(v.volume)]];
    showModal("TRADER PROFILE",`<h2>${esc(v.name)}</h2><div class="detail-addr">${esc(id)}</div><p>Portfolio observation ${esc(formatTime(observed(v)))}. Checked ${esc(formatTime(v.asOf))}.</p><div class="detail-stats">${fields.map(([label,value])=>`<div class="detail-stat"><span>${label}</span><strong>${value}</strong></div>`).join("")}</div><div class="dialog-actions"><button class="outline primary" data-save="${id}" aria-pressed="${active}">${icon("bookmark")}${active?"Remove from watchlist":"Save to watchlist"}</button><button class="outline" data-compare="${id}">Compare trader</button><button class="outline" data-reference="${id}">Open testnet vault</button><button class="outline" data-list-tokens="${id}">View reference contracts</button><button class="outline" data-lookup="${id}" data-refresh="true">Refresh profile</button><a href="https://app.hyperliquid.xyz/explorer/address/${id}" rel="noopener noreferrer" target="_blank">Open on Hyperliquid</a></div>`);
  }
  function methodology() {
    dialogTrader=null;
    showModal("DATA SOURCE",`<h2>About these figures</h2><p>The featured list contains ${snapshot.traders.length} public wallets selected from Hyperliquid’s leaderboard by 30-day volume when this directory was created. Open sessions automatically refresh those wallets every five minutes. A failed lookup retains that wallet’s previous observation. Search a full address to look up another account.</p><p>The equity chart and featured P&amp;L trend use the selected wallet’s timestamped portfolio observations. The connected wallet cards use the default mainnet perpetuals account. Market totals cover the markets with available quotes. P&amp;L measures the change in its cumulative trading profit. The figures describe the wallet’s activity. Earlier reference tokens record a wallet as metadata. Testnet vault shares track the separate vault’s own assets and trading results.</p><p>Featured portfolios checked ${esc(new Date(snapshot.asOf).toUTCString())}. Saved profiles and your watchlist are stored in this browser.</p><div class="dialog-actions"><a href="${D.feed}" target="_blank" rel="noopener noreferrer">Hyperliquid leaderboard data</a><a href="https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint" target="_blank" rel="noopener noreferrer">API documentation</a></div>`);
  }
  function toggleSaved(id) {
    const wasSaved=saved.has(id);
    if(wasSaved)saved.delete(id);else saved.add(id);
    const persisted=D.write("watchlist",[...saved]) && persistProfiles();
    renderTable();
    if($("dialog").open && dialogTrader===id) {details(id);$("dialog-body").querySelector("[data-save]")?.focus();}
    else $("trader-rows").querySelector(`[data-save="${id}"]`)?.focus({preventScroll:true});
    notify(persisted ? wasSaved?"Removed from watchlist":"Saved to watchlist":"Watchlist updated for this tab. Browser storage is unavailable.");
  }
  function render() {
    const pageInfo={
      overview:["Overview","Explore public trader performance, compare featured portfolios and track your account."],
      traders:["Trader directory","Compare wallet equity, trading profit and volume. Open a profile to look up the same address on testnet."],
      "vtokens":["Vault tokens","Discover funded vaults, compare their shares and find traders awaiting funding."],
      "reference-contracts":["Reference contracts","Explore earlier fixed-supply tokens by trader."],
      markets:["Markets","Mark prices, trading activity and funding across Hyperliquid perpetuals."],
      chain:["Chain activity","Follow the latest observed HyperEVM mainnet blocks."],
      "project-token":["Pairform token","Public launch status and official market for Pairform’s project token."],
      terminal:["Terminal","Inspect vault backing, share performance and confirmed trades."],
      "legacy-studio":["Reference token studio","Issue a fixed-supply reference token. Vault shares are available in the Terminal."],
      issuances:["My tokens","Revisit the tokens you issued, their trader profiles and their on-chain deployments."],
      compare:["Compare traders","See how two wallets traded over the same day, week and month."],
      watchlist:["Watchlist","Your saved traders, stored in this browser."]
    };
    const [title,intro]=pageInfo[state.view];
    $("section-label").textContent=({markets:"Hyperliquid perpetuals",chain:"HyperEVM mainnet","project-token":"Elysium mainnet",terminal:"HyperEVM testnet","vtokens":"HyperEVM testnet","legacy-studio":"Reference tokens",issuances:"Token studio"})[state.view] || "Wallet research";
    document.title=`${title} · Pairform`;
    $("page-title").textContent=title;$("page-intro").textContent=intro;
    portfolioStamp();
    $("overview").hidden=state.view!=="overview";
    $("comparison").hidden=state.view!=="compare";
    $("directory").hidden=!["overview","traders","watchlist"].includes(state.view);
    $("markets-view").hidden=state.view!=="markets";
    $("chain-view").hidden=state.view!=="chain";
    $("project-token-view").hidden=state.view!=="project-token";
    if(state.view==="project-token")window.PairformProjectToken.show();
    $("studio-view").hidden=state.view!=="legacy-studio";
    $("vault-view").hidden=!(state.view==="terminal" || state.view==="vtokens");
    $("vault-terminal").hidden=state.view!=="terminal";
    $("vault-token-directory").hidden=state.view!=="vtokens";
    $("issuances-view").hidden=state.view!=="issuances";
    $("tokenized-view").hidden=state.view!=="reference-contracts";
    document.querySelector(".refresh-group").hidden=!["overview","traders","watchlist","compare"].includes(state.view);
    document.querySelectorAll("nav a").forEach(a=>{const on=a.dataset.nav===state.view;a.classList.toggle("active",on);if(on)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");});
    feed.setAccountVisible(state.view==="overview");
    if(state.view==="overview"){renderPerformance();renderMetrics();renderAccount();renderGas();renderChart();renderSpot();}
    renderMarketCards();
    if(state.view==="compare")renderCompare();
    renderTable();
    workspace.render();
    tokenized.show();
    vaultUI.show(state.view);
  }
  function route() {
    if ($("dashboard").hidden) return;
    const fragment=location.hash.slice(1);
    const name=fragment==="tokenize" || /^terminal\/0x[0-9a-f]{40}$/i.test(fragment)?"terminal":fragment==="tokenized-traders"?"vtokens":fragment;
    if(name==="content"){render();return;}
    state.view=!name?"terminal":name==="vaults"?"traders":pages.includes(name)?name:"overview";
    state.page=1;state.query="";$("search").value="";
    render();
  }
  window.addEventListener("hashchange",()=>{route();if(location.hash!=="#content")window.scrollTo(0,0);});
  document.addEventListener("click",e=>{
    const b=e.target.closest("button");if(!b)return;
    if(b.dataset.detail)details(b.dataset.detail);
    if(b.dataset.lookup)lookup(b.dataset.lookup,b.dataset.refresh==="true");
    if(b.dataset.save)toggleSaved(b.dataset.save);
    if(b.dataset.listTokens){
      tokenized.filterTrader(b.dataset.listTokens);
      $("dialog").close();
      location.hash="reference-contracts";
    }
    if(b.dataset.reference){$("dialog").close();location.hash="terminal/"+b.dataset.reference;}
    if(b.dataset.compare){state.pair=[b.dataset.compare,traders.find(v=>v.id!==b.dataset.compare)?.id];$("dialog").close();location.hash="compare";}
    if(b.dataset.page){state.page=Number(b.dataset.page);renderTable();$("pagination").querySelector(`[data-page="${state.page}"]`)?.focus({preventScroll:true});}
  });
  $("search").addEventListener("input",e=>{state.query=e.target.value;state.page=1;renderTable();});
  $("sort").addEventListener("change",e=>{state.sort=e.target.value;state.page=1;renderTable();});
  $("comparison").addEventListener("change",e=>{if(e.target.matches("[data-pick]")){const i=Number(e.target.dataset.pick);state.pair[i]=e.target.value;renderCompare();$("comparison").querySelector(`[data-pick="${i}"]`).focus();}});
  $("own-profile").onclick=()=>{
    $("account-menu").open=false;
    lookup(window.PairformWallet.account);
  };
  $("method").onclick=methodology;
  $("close").onclick=()=>$("dialog").close();
  $("dialog").addEventListener("click",e=>{if(e.target===$("dialog")){const r=$("dialog").getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$("dialog").close();}});
  $("dialog").addEventListener("close",()=>{dialogTrader=null;});
  let batch=null,lastCheck=0;
  function portfolioStamp(){
    const asOf=Math.min(...snapshot.traders.map(observed));
    const stamp=portfolioStatus+" · "+formatTime(asOf);
    $("snapshot-time").textContent=stamp;
    $("snapshot-time").hidden=state.view==="overview";
    $("portfolio-source").textContent="Mainnet · "+snapshot.traders.length+" public wallets · "+stamp;
    $("snapshot-time").title=$("portfolio-source").title="Oldest featured wallet observation. Most recent portfolio check "+formatTime(snapshot.asOf);
  }
  function updateResearchViews(){
    if($("dashboard").hidden)return;
    portfolioStamp();
    renderTable();
    if(state.view==="overview"){renderMetrics();renderChart();renderSpot();}
    if(state.view==="compare")renderCompare();
    if(dialogTrader && $("dialog").open && traders.some(v=>v.id===dialogTrader))details(dialogTrader);
  }
  function newest(previous,next){
    return previous && observed(previous)>observed(next)?previous:next;
  }
  function acceptFeatured(rows){
    const oldId=featured()[state.spot]?.id;
    const updated=snapshot.traders.map(row=>rows.has(row.id)?newest(row,rows.get(row.id)):row);
    snapshot={asOf:Math.max(...updated.map(row=>row.asOf)),traders:updated};
    D.write("traders.snapshot.v1",snapshot);
    state.spot=Math.max(0,featured().findIndex(row=>row.id===oldId));
  }
  async function refreshPortfolios(manual=false){
    if(batch || document.hidden || $("dashboard").hidden || !manual && Date.now()-lastCheck<300000)return;
    const job=new AbortController();batch=job;lastCheck=Date.now();
    const ids=[...new Set([...snapshot.traders.map(row=>row.id),...saved,...extraProfiles.keys()])];
    const button=$("refresh"),label=button.querySelector("span");
    button.disabled=true;label.textContent="Refreshing…";
    portfolioStatus="Updating portfolios";portfolioStamp();
    try{
      const {rows,errors}=await D.portfolios(ids,{signal:job.signal,allowInactive:true,onProgress:(n,total)=>{
        if(batch===job)label.textContent="Updating "+n+"/"+total;
      }});
      if(batch!==job || job.signal.aborted)return;
      errorsById=new Set(errors.keys());
      const cohort=new Set(snapshot.traders.map(row=>row.id));
      for(const [id,row] of rows)if(!cohort.has(id))extraProfiles.set(id,newest(extraProfiles.get(id),row));
      const received=snapshot.traders.filter(row=>rows.has(row.id)).length;
      if(received)acceptFeatured(rows);
      traders=directory();persistProfiles();
      portfolioStatus=received===cohort.size?"Portfolios updated":received?received+"/"+cohort.size+" updated · mixed dates":"Update unavailable · saved data";
      updateResearchViews();
      if(manual)notify(errors.size?"Updated "+rows.size+" of "+ids.length+" portfolios. Previous readings are marked.":"Portfolio data refreshed.");
    }catch{
      if(batch===job){portfolioStatus="Update unavailable · saved data";portfolioStamp();}
    }finally{
      if(batch===job){batch=null;button.disabled=false;label.textContent="Refresh data";}
    }
  }
  function pauseResearch(){
    if(batch){const old=batch;batch=null;old.abort();lastCheck=0;portfolioStatus="Saved portfolios";}
    $("refresh").disabled=false;$("refresh").querySelector("span").textContent="Refresh data";
  }
  $("refresh").onclick=()=>{feed.refresh();refreshPortfolios(true);};
  window.addEventListener("pairform:feed",event=>{
    if($("dashboard").hidden)return;
    if(event.detail==="account"){renderAccount();renderGas();}
    if(event.detail==="mainnetHype" || event.detail==="testnetHype")renderGas();
    if(event.detail==="market")renderMarketCards();
    if(event.detail==="performance")renderPerformance();
  });
  window.addEventListener("pairform:close",pauseResearch);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)pauseResearch();else refreshPortfolios();});
  setInterval(()=>refreshPortfolios(),60000);
  const studio=window.PairformStudio.init({esc,notify,resolveTrader});
  const tokenized=window.PairformTokenized.init(esc);
  const vaultUI=window.PairformVaultUI.init({esc});
  const workspace=window.PairformWorkspace.init({traders:()=>traders,details,lookup,esc,modal:showModal,pages,studio,cards});
  new ResizeObserver(()=>{if(state.view==="overview"){renderChart();featuredTrend();}}).observe($("plot"));
  window.addEventListener("pairform:open",()=>{route();refreshPortfolios();});
  route();refreshPortfolios();
}, {once:true});
