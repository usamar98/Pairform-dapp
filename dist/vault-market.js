(() => {
  "use strict";
  const day=86400000, addr=/^0x[0-9a-f]{40}$/i;
  const snapshotUrl="https://raw.githubusercontent.com/usamar98/Pairform-dapp/vault-analytics-cache/analytics.json";
  let snapshot,checked=0,loading;
  const numeric=(v,max=6)=>Number(v).toLocaleString("en-US",{maximumFractionDigits:max});
  const compact=n=>Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:2}).format(n);
  const short=a=>a.slice(0,7)+"…"+a.slice(-5);
  const date=(n,withDay=true)=>new Date(n).toLocaleString("en-GB",{timeZone:"UTC",...(withDay?{month:"short",day:"numeric"}:{}),hour:"2-digit",minute:"2-digit"});
  const pct=n=>(n>0?"+":"")+numeric(n,2)+"%";
  function normalize(input,factory){
    if(input?.chain!==998||input.factory?.toLowerCase()!==factory.toLowerCase()||!Number.isSafeInteger(input.time)||!Number.isSafeInteger(input.block))throw Error("Invalid vault analytics");
    const vaults={};
    for(const [address,row] of Object.entries(input.vaults)){
      if(!addr.test(address)||!/^\d+$/.test(row.deposits)||!Number.isSafeInteger(row.holders)||row.holders<0||!Array.isArray(row.points))continue;
      const points=row.points.filter(p=>Array.isArray(p)&&Number.isSafeInteger(p[0])&&p[0]>0&&p[0]<=input.time&&(p[1]===null||Number.isFinite(p[1])&&p[1]>=0)).sort((a,b)=>a[0]-b[0]);
      vaults[address.toLowerCase()]={deposits:BigInt(row.deposits),holders:row.holders,points};
    }
    return {vaults,time:input.time,block:input.block};
  }
  async function history(factory){
    if(Date.now()-checked<60000)return snapshot;
    if(!loading)loading=(async()=>{
      try{
        const response=await fetch(snapshotUrl+"?v="+Math.floor(Date.now()/300000),{credentials:"omit",signal:AbortSignal.timeout(10000)});
        if(!response.ok)throw Error("History unavailable");
        snapshot=normalize(await response.json(),factory);
      }catch{/* Keep the last verified response during temporary service failures. */}
      finally{checked=Date.now();loading=null;}
      return snapshot;
    })();
    return loading;
  }
  function change24(points,price,now){
    if(price===null||!Number.isFinite(price))return null;
    const target=now-day;
    let best;
    for(const point of points){
      if(point[1]===null || Math.abs(point[0]-target)>30*60000)continue;
      if(!best||Math.abs(point[0]-target)<Math.abs(best[0]-target))best=point;
    }
    return best && best[1]>0 ? (price/best[1]-1)*100 : null;
  }
  function ranked(rows){
    return [...rows].sort((a,b)=>{
      const av=a.stats?.deposits,bv=b.stats?.deposits;
      if(av!==bv)return av===undefined?1:bv===undefined?-1:av>bv?-1:1;
      return a.index-b.index;
    });
  }
  function renderChart(el,history,days){
    const now=Date.now(), from=now-days*day;
    const points=history.filter(([t])=>t>=from && t<=now+60000);
    const priced=points.filter(point=>point[1]!==null);
    if(!priced.length){
      el.innerHTML='<p class="chart-empty">Share value history appears after a funded vault is sampled.</p>';
      return;
    }
    const W=640,H=165,left=10,right=60,top=16,bottom=23;
    const values=priced.map(point=>point[1]),low=Math.min(...values),high=Math.max(...values);
    const pad=Math.max((high-low)*0.1,high*0.001,0.000001),min=Math.max(0,low-pad),max=high+pad;
    const x=t=>left+(W-right-left)*(t-from)/(days*day);
    const y=v=>top+(H-top-bottom)*(max-v)/(max-min);
    let path="",last=0;
    for(const [t,v] of points){
      if(v===null){last=0;continue;}
      path+=(last&&t-last<=3600000?"L":"M")+x(t).toFixed(2)+" "+y(v).toFixed(2)+" ";
      last=t;
    }
    const ticks=[min,(min+max)/2,max].map(v=>`<line x1="${left}" x2="${W-right}" y1="${y(v)}" y2="${y(v)}"/><text x="${W-right+6}" y="${y(v)+4}">${numeric(v,5)}</text>`).join("");
    const dots=priced.map(([t,v])=>`<circle cx="${x(t)}" cy="${y(v)}" r="2"><title>${date(t)} UTC · ${numeric(v)} USDC</title></circle>`).join("");
    el.innerHTML=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${days}-day vault share value, ${priced.length} observations, from ${numeric(low)} to ${numeric(high)} USDC"><g class="chart-grid">${ticks}</g><path class="price-line" d="${path}"/><g class="price-dots">${dots}</g><text x="${left}" y="${H-3}">${date(from,days!==1)}</text><text x="${W-right}" y="${H-3}" text-anchor="end">${date(now,days!==1)} UTC</text></svg>`;
  }
  function fills(input){
    if(!Array.isArray(input))throw Error("Invalid fills response");
    const seen=new Set();
    return input.filter(f=>f && typeof f.coin==="string" && !/[@/:]/.test(f.coin) && ["A","B"].includes(f.side) &&
      Number.isFinite(f.time) && f.time>0 && Number.isFinite(Number(f.sz)) && Number(f.sz)>0 && Number.isFinite(Number(f.px)) && Number(f.px)>0)
      .sort((a,b)=>b.time-a.time || Number(b.tid||0)-Number(a.tid||0)).filter(f=>{
        const key=f.tid==null?[f.hash,f.oid,f.time,f.sz,f.px].join("/"):String(f.tid);
        if(seen.has(key))return false;
        seen.add(key);return true;
      }).slice(0,15);
  }
  function create(esc,contractUrl){
    const $=id=>document.getElementById(id);
    let rows=[],activeAddress="",days=1,latest=null,state="loading",feedTicket=0,hasFillsResponse=false;
    function setData(next,listState,cache){
      rows=ranked(next);state=listState;latest=cache;renderLists();plot();
    }
    const find=(row,term)=>[row.symbol,row.trader,row.address].some(s=>s.toLowerCase().includes(term.trim().toLowerCase()));
    const price=r=>r.price===null?"—":numeric(r.price);
    const delta=r=>change24(r.stats?.points||[],r.price,r.time);
    const valueChange=r=>{const n=delta(r);return n===null?"—":'<span class="'+(n<0?"neg":"pos")+'">'+pct(n)+'</span>';};
    function empty(reason){return '<p class="empty">'+esc(reason)+'</p>';}
    function unavailable(defaultText){
      return state==="loading"?"Reading the testnet registry…":state==="error"?"Vault data unavailable. Refresh to retry.":defaultText;
    }
    function table(list,message){
      if(!list.length)return empty(unavailable(message));
      const body=list.map(r=>`<tr><td><a class="vault-symbol" href="#terminal/${r.trader}">${esc(r.symbol)}</a><small class="sub-cell">${short(r.trader)}</small></td><td>${r.stats?numeric(Number(r.stats.deposits)/1e6,2):"—"}</td><td>${price(r)}</td><td>${valueChange(r)}</td><td>${r.stats?r.stats.holders:"—"}</td><td>${numeric(r.balance,6)}</td><td><a class="inline-link" aria-label="Open ${esc(r.symbol)} contract" href="${contractUrl(r.address)}" target="_blank" rel="noopener noreferrer">Contract ↗</a></td></tr>`).join("");
      return '<div class="table-scroll"><table><thead><tr><th>Vault token</th><th>Deposits · USDC</th><th>Share · USDC</th><th>24h</th><th>Holders</th><th>Your shares</th><th>Explorer</th></tr></thead><tbody>'+body+'</tbody></table></div>';
    }
    function renderLists(){
      const shown=rows.filter(r=>find(r,$("terminal-filter").value));
      $("vault-registry").innerHTML=shown.map(r=>`<a class="vault-list-row" href="#terminal/${r.trader}" ${r.address===activeAddress?'aria-current="true"':""}><span><strong>${esc(r.symbol)}</strong><small>${short(r.trader)}</small></span><span><strong>${price(r)}</strong><small>${r.funded?valueChange(r):"Awaiting funds"}</small></span></a>`).join("") || empty(unavailable(rows.length?"No matches.":"No registered vaults yet."));
      const filtered=rows.filter(r=>find(r,$("tokens-filter").value));
      $("funded-tokens").innerHTML=table(filtered.filter(r=>r.funded),rows.some(r=>r.funded)?"No matching funded tokens.":"No funded vaults yet.");
      $("waiting-tokens").innerHTML=table(filtered.filter(r=>!r.funded),rows.some(r=>!r.funded)?"No matching tokens.":"No vaults awaiting funding.");
      const funded=rows.filter(r=>r.funded);
      const backing=rows.every(r=>r.assets!==null)?compact(rows.reduce((sum,r)=>sum+r.assets,0))+" USDC":"Pending";
      const totals=[["Registered tokens",rows.length],["Funded vaults",funded.length],["Current vault backing",backing]];
      $("token-totals").innerHTML=totals.map(([label,v])=>`<div><span>${label}</span><strong>${state==="ready"?v:"—"}</strong></div>`).join("");
      $("token-index-time").textContent=latest?"Deposits and holders indexed through block "+latest.block.toLocaleString("en-US")+" · "+date(latest.time)+" UTC.":"Deposits, holders and returns appear as confirmed history becomes available.";
    }
    function plot(){
      const r=rows.find(r=>r.address===activeAddress);
      $("share-quote").textContent=r?price(r):"—";
      $("share-change").textContent=r && delta(r)!==null?pct(delta(r))+" · 24h":"";
      const points=[...(r?.stats?.points||[])];
      if(r && (!points.length||r.time>points[points.length-1][0]))points.push([r.time,r.price]);
      renderChart($("share-history"),points,days);
    }
    function select(address){
      if(activeAddress!==address){
        feedTicket++;activeAddress=address;hasFillsResponse=false;
        $("vault-fills").innerHTML=empty(address?"Reading confirmed fills…":"Select a vault to view its executions.");
        $("fill-time").textContent="HyperCore testnet";
      }
      renderLists();plot();
    }
    async function refreshFills(post,info){
      if(!activeAddress)return;
      const id=++feedTicket,address=activeAddress;
      try{
        const trades=fills(await post(info,{type:"userFills",user:address,aggregateByTime:false}));
        if(id!==feedTicket)return;
        hasFillsResponse=true;
        const body=trades.map(f=>`<tr><td>${date(f.time)}</td><td>${esc(f.coin)}</td><td class="${f.side==="B"?"pos":"neg"}">${f.liquidation?"Liquidation · ":""}${f.side==="B"?"Buy":"Sell"}</td><td>${numeric(f.sz,8)}</td><td>${numeric(f.px,8)}</td></tr>`).join("");
        $("vault-fills").innerHTML=body?'<div class="table-scroll"><table><thead><tr><th>Time · UTC</th><th>Market</th><th>Side</th><th>Size</th><th>Fill price</th></tr></thead><tbody>'+body+'</tbody></table></div>':empty("No confirmed fills for this vault yet.");
        $("fill-time").textContent="Checked "+date(Date.now(),false)+" UTC";
      }catch{
        if(id!==feedTicket)return;
        $("fill-time").textContent="Fill feed unavailable";
        if(!hasFillsResponse)$("vault-fills").innerHTML=empty("Could not load executions. Retrying while the Terminal is open.");
      }
    }
    $("terminal-filter").oninput=$("tokens-filter").oninput=renderLists;
    document.querySelectorAll("[data-vault-days]").forEach(b=>b.onclick=()=>{
      days=Number(b.dataset.vaultDays);
      document.querySelectorAll("[data-vault-days]").forEach(btn=>btn.setAttribute("aria-pressed",String(btn===b)));plot();
    });
    $("vault-fills").innerHTML=empty("Select a vault to view its executions.");
    return {setData,select,refreshFills};
  }
  window.PairformVaultMarket={create,history,normalize,change24,ranked,fills,renderChart};
})();
