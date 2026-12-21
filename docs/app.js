"use strict";

const $ = id => document.getElementById(id);
const feed = "https://raw.githubusercontent.com/gursesmit/swarm-monitor/feed/status.json";
const latest = "https://api.github.com/repos/gursesmit/swarm-monitor/contents/status.json?ref=feed";
const POLL_MS=5000;
let nextLookup=0,throttledUntil=0,lastRecordRead=0,paused=false;
const stageNames=["Proposals","Peer reviews","Group reports"];
const titles={proposal:"Proposing",critique:"Peer review",synthesis:"Group reports",preflight:"Preflight",
    checking:"Checking",failed:"Failed","needs-review":"Needs review",queued:"Planned",
    mismatch:"Evidence mismatch",verified:"Verified"};
const filters={all:"All",active:"Running",hold:"Needs review",verified:"Verified",planned:"Planned",stale:"Delayed"};
let snapshot=null,focusId=0,mode="all",campaign=0,group=-1,agent=-1,stage=-1;
let inFlight,toastTimer,staleCount=0,lastRead=0,offline=false,wentBack=false;
let zoom=1,px=0,py=0,drag=null,suppressClick=false;
const small=matchMedia("(max-width:640px)");
const now=()=>Math.floor(Date.now()/1000);
const num=v=>v.toLocaleString("en-US");
const pad=n=>String(n).padStart(2,"0");
const clock=secs=>new Date(secs*1000).toISOString().slice(11,19);
const day=secs=>new Date(secs*1000).toLocaleString("en-GB",{day:"2-digit",month:"short",timeZone:"UTC"});
const when=secs=>day(secs)+" "+clock(secs);
const duration=s=>s>=3600?Math.floor(s/3600)+"h "+Math.floor(s/60)%60+"m":s>=60?Math.floor(s/60)+"m "+s%60+"s":s+"s";
const sum=(r,k)=>r.stages.reduce((a,s)=>a+s[k],0);
const model=r=>r.model?r.model+"B":"—";
const isPending=r=>["proposal","critique","synthesis","checking","preflight"].includes(r.phase);
const category=r=>isPending(r)?(now()-r.updated>150?"stale":"active"):r.phase==="verified"?"verified":r.phase==="queued"?"planned":"hold";
const statusName=r=>category(r)==="stale"?"Delayed":r.preflight?"Preflight only":titles[r.phase];
const badge=r=>`<span class="status ${category(r)}"><i></i>${statusName(r)}</span>`;
const getRows=()=>snapshot.runs.filter(r=>(!campaign||r.series===campaign) && (mode==="all"||category(r)===mode));
function current(){
    const rows=getRows();
    return rows.find(r=>r.number===focusId)||rows.find(r=>category(r)==="active")||rows.find(r=>r.phase!=="queued")||rows[0];
}
const pos=(x,y)=>`${x.toFixed(1)},${y.toFixed(1)}`;
const circ=(x,y,rad)=>`cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rad}"`;
function edge(a,b,gap,endGap){
    const dx=b.x-a.x,dy=b.y-a.y,d=Math.max(.1,Math.hypot(dx,dy));
    return `M${pos(a.x+gap*dx/d,a.y+gap*dy/d)}L${pos(b.x-endGap*dx/d,b.y-endGap*dy/d)}`;
}
const landscape=[[488,91],[675,99],[860,156],[706,311],[863,468],[675,522],[481,537],[299,520],[116,464],[272,314],[116,159],[282,105]];
const portrait=[[315,189],[456,93],[542,251],[537,425],[537,595],[451,750],[315,658],[173,752],[94,595],[90,425],[90,249],[177,93]];
function graphSpace(){
    return group>=0?(small.matches?[630,680]:[980,625]):(small.matches?[630,846]:[980,625]);
}
function nodeClass(g){
    return g.slice(4).some(Boolean)?"limit":g[3]?"done":g[1]||g[2]?"partial":"waiting";
}
function angle(t,rx,ry=rx){
    return {x:Math.sin(t)*rx,y:-Math.cos(t)*ry};
}
function labelGroup(g,i){
    return `Group ${pad(i+1)}, ${g[1]} of ${g[0]} proposals, ${g[2]} peer reviews, ${g[3]} report, ${g[4]+g[5]+g[6]} capped`;
}
function report(g,i,size){
    return `<rect class="report" x="${-size}" y="${-size}" width="${2*size}" height="${2*size}" rx="3"/>
        <text class="gnum" y="1">${pad(i+1)}</text>`;
}
function network(r,w,h){
    const center={x:w/2,y:h/2};
    const coords=small.matches?portrait:landscape;
    const graph=r.network;
    let lines="",clusters="";
    graph.forEach((g,i)=>{
        const [x,y]=coords[i];
        const n=g[0],wiring=nodeClass(g),radius=small.matches?8.5:6.6;
        // Stable, explicitly drawn cyclic assignment. No inferred cross-group reviews.
        const pts=Array.from({length:n},(_,j)=>{
            const towardCenter=Math.atan2((center.x-x)/(small.matches?66:75),(y-center.y)/63);
            const phase=towardCenter+(j+.5)*2*Math.PI/n+Math.sin(j*7+i)*.084;
            const k=1+.095*Math.sin(2.9*j+5*i)+.06*Math.cos(5*j+i);
            return angle(phase,(small.matches?66:75)*k,63*k);
        });
        lines+=`<path class="trunk ${wiring}" data-trunk="${i}" d="${edge(center,{x,y},46,20)}"/>`;
        const peer=pts.map((a,j)=>`<path d="${edge(a,pts[(j+1)%n],radius+1,radius+1)}"/>`).join("");
        const spokes=pts.map(a=>`<path d="${edge(a,{x:0,y:0},radius+1,17)}"/>`).join("");
        const dots=pts.map(a=>`<circle class="agent" ${circ(a.x,a.y,radius)}/>`).join("");
        clusters+=`<g role="button" data-group="${i}" aria-label="${labelGroup(g,i)}" tabindex="0"
            class="cluster ${wiring}" transform="translate(${x} ${y})">
            <circle class="hit" r="91"/><g class="spokes ${g[3]?"":"open"}">${spokes}</g>
            <g class="peers ${g[2]===n?"":"open"}">${peer}</g>
            <g class="nodes ${g[1]===n?"":"open"}">${dots}</g>
            ${report(g,i,small.matches?22:18)}
            ${wiring==="partial"?`<circle class="arc" r="32" pathLength="100" transform="rotate(-90)" stroke-dasharray="${100*(g[1]+g[2]+g[3])/(n*2+1)} 100"/>`:""}
          </g>`;
    });
    return `<g class="trunks">${lines}</g>${clusters}
      <g transform="translate(${pos(center.x,center.y)})" class="core ${category(r)}">
        <circle r="46"/><circle r="40"/><text class="runLabel" y="-12">RUN</text><text class="runId" y="11">${pad(r.number)}</text>
      </g>`;
}
function focusedGraph(r,w,h){
    const g=r.network[group],n=g[0],rad=small.matches?35:28;
    const pts=Array.from({length:n},(_,i)=>angle(2*Math.PI*i/n,small.matches?235:285,small.matches?235:235));
    const prev=(agent+n-1)%n,next=(agent+1)%n;
    let peer="",dots="",spokes="";
    pts.forEach((a,j)=>{
        const selected=j===agent;
        const emphasis=agent<0||j===prev||selected;
        peer+=`<path class="${emphasis?"":"dim"} ${agent>=0&&emphasis?"bright":""}" d="${edge(a,pts[(j+1)%n],rad+4,rad+13)}" marker-end="url(#${agent>=0&&emphasis?"lime":"arrow"})"/>`;
        spokes+=`<path d="${edge(a,{x:0,y:0},rad+4,70)}"/>`;
        dots+=`<g class="seat ${selected?"selected":""} ${agent>=0&&!selected&&j!==prev&&j!==next?"dim":""}" transform="translate(${pos(a.x,a.y)})" role="button" aria-label="Agent ${j+1}, reviews ${(j+1)%n+1}" aria-pressed="${selected}" tabindex="0" data-seat="${j}">
            <circle r="${rad}"/><text y="1">${pad(j+1)}</text></g>`;
    });
    return `<defs>${["arrow","lime"].map(id=>`<marker id="${id}" markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="12" refX="9" refY="5" orient="auto"><path d="M0 0 10 5 0 10Z" fill="${id==="lime"?"#bdef92":"#9a9d9c"}"/></marker>`).join("")}</defs>
      <g class="closeup ${nodeClass(g)}" transform="translate(${w/2} ${h/2})">
        <g class="spokes ${g[3]?"":"open"}">${spokes}</g>
        <g class="peers ${g[2]===n?"":"open"}">${peer}</g>${dots}
        <rect class="report" x="-62" y="-43" width="124" height="86" rx="4"/>
        <text class="groupHead" y="-10">Group ${pad(group+1)}</text>
        <text class="reportText" y="16">${g[3]?g[6]?"Report capped":"Report ready":"Awaiting report"}</text>
      </g>`;
}
function draw(r){
    $("mapTitle").innerHTML=!r?"":group<0?`<h2>${num(r.agents)} agents <span>${r.groups} groups</span></h2>`:
        `<button id="back" type="button">← All groups</button><h2>Group ${pad(group+1)}</h2>`;
    const ready=r?.network?.length===12;
    $("key").innerHTML=!ready?"":group<0?`<div class="legend"><span><i></i>Agent</span><span><i></i>Peer review</span><span><i></i>Group report</span>${sum(r,"caps")?'<span class="capKey"><i></i>Capped</span>':""}</div><span id="hint">Select a group to inspect</span>`:
        `<span id="trace">${trace(r)}</span><span id="hint">Arrows point to the agent reviewed</span>`;
    for (const id of ["in","out","fit"])$(id).disabled=!ready;
    if(!ready){
        $("plot").innerHTML=`<p class="empty">${r?"Group records are still synchronizing.":"No runs match this filter."}</p>`;
        return;
    }
    const [w,h]=graphSpace();
    $("plot").innerHTML=`<svg id="network" viewBox="0 0 ${w} ${h}" role="group" aria-label="${group<0?"Agent groups and peer assignments":"Directed peer reviews in group "+(group+1)}"><g id="viewport">${group<0?network(r,w,h):focusedGraph(r,w,h)}</g></svg>`;
    transform();
    highlightStage();
}
function trace(r){
    const n=r.network[group][0];
    return agent<0?"Select an agent to trace its reviews":`${pad((agent+n-1)%n+1)} reviews <b>${pad(agent+1)}</b> · <b>${pad(agent+1)}</b> reviews ${pad((agent+1)%n+1)}`;
}
function transform(){
    if(!$("viewport"))return;
    const [w,h]=graphSpace();
    const cap=(a,v)=>Math.max(-a*(zoom-1)/2,Math.min(a*(zoom-1)/2,v));
    px=cap(w,px);py=cap(h,py);
    $("viewport").setAttribute("transform",`translate(${px+w/2} ${py+h/2}) scale(${zoom}) translate(${-w/2} ${-h/2})`);
    $("plot").classList.toggle("canPan",zoom>1);
    $("out").disabled=zoom<=1;$("in").disabled=zoom>=2.5;
}
function fit(){zoom=1;px=py=0;drag=null;transform();}
function resetView(){group=agent=stage=-1;fit();}
function highlightStage(){
    $("plot").dataset.stage=stage;
    for(const el of document.querySelectorAll("[data-stage-index]"))el.setAttribute("aria-pressed",String(+el.dataset.stageIndex===stage));
}


function ratios(a,b){return `<b>${num(a)}</b><span class="faint"> / ${num(b)}</span>`;}
function evidence(r,g){
    const c=r.checks;
    if(c){
        const overall=group<0;
        const score=overall?c.met:c.groups[group],total=overall?c.cases:g[0];
        const matrix=c.groups.map((v,i)=>`<button type="button" class="bar ${group===i?"picked":""}" data-bar="${i}" title="Group ${pad(i+1)} · ${v} of 9 met" aria-label="Group ${i+1}, ${v} of 9 met">${Array.from({length:9},(_,j)=>`<i class="${9-j<=v?"met":""}"></i>`).join("")}<small>${pad(i+1)}</small></button>`).join("");
        return `<div class="result"><div class="between"><h3 id="metric">${overall?"Thresholds met":"Group thresholds"}</h3><span class="metric" id="met">${ratios(score,total)}</span></div>
          <div class="matrix" aria-label="Fixed cases met by group">${matrix}</div>
          <div class="pair"><span>Rattle matches${overall?"":" · run"}</span><span class="mono">${ratios(c.rattle,c.cases)}</span></div>
          <div class="pair"><span>Lean axiom audits${overall?"":" · run"}</span><b class="mono">${c.audits}</b></div>
        </div>`;
    }
    const caps=g?g[4]+g[5]+g[6]:sum(r,"caps");
    const [title,desc]=r.phase==="mismatch"?["Evidence mismatch","The workflow receipt and local records disagree or a required record is missing."]:
      r.phase==="failed"?["Run failed","The coordinator stopped this run before verification."]:
      r.phase==="needs-review"&&caps ? [`${caps} capped ${caps===1?"response":"responses"}`,"Responses reached the length limit. The run is on hold."]:
      r.phase==="needs-review"?["Review required",g?"Another group in this run needs review.":"The coordinator withheld verification."]:
      r.preflight?["Preflight passed","The input checks passed. No start has been reported."]:
      r.phase==="queued"?["Awaiting a start","The coordinator has prepared this run."]:
      category(r)==="stale"?["Update delayed","No progress update for over 150 seconds."]:
      r.phase==="checking"?["Checking results","Waiting for a consistent workflow receipt."]:
      ["Verification pending","Threshold counts will appear after the workflow checks finish."];
    return `<div class="result pending ${category(r)}"><h3>${title}</h3><p>${desc}</p></div>`;
}
function detail(r){
    if(!r)return '<button class="action" id="clearFilters">Clear filters</button>';
    const g=r.network?.[group],elapsed=r.start===null?"—":duration(r.updated-r.start);
    const rows=getRows(),idx=rows.findIndex(v=>v.number===r.number);
    const stages=r.stages.map((s,k)=>{
        const done=g?g[k+1]:s.done,caps=g?g[k+4]:s.caps,total=g?(k===2?1:g[0]):s.total;
        const info=g?(k===2?"Group report":stageNames[k]):stageNames[k];
        return `<button type="button" title="Highlight ${info.toLowerCase()}" class="stage" data-stage-index="${k}" aria-pressed="${stage===k}">
            <span>${info}${caps?`<em>${caps} capped</em>`:""}</span><span class="mono">${ratios(done,total)}</span>
            <progress value="${done}" max="${total}" aria-label="${info}"></progress>
        </button>`;
    }).join("");
    const stat=stage>=0?r.stages[stage]:null;
    const stats=stat?[[stageNames[stage]+" · run",num(stat.tokens)+" tokens"],["Speed",stat.speed?num(Math.round(stat.speed))+" tok/s":"—"],["Retries",stat.retries]]:
        [[isPending(r)?"Elapsed":"Duration",elapsed],["Tokens",num(sum(r,"tokens"))],["Retries",sum(r,"retries")]];
    return `<div class="between runHead"><h2>Run ${pad(r.number)}</h2>
        <div class="arrows">
        ${focusId?'<button class="action" id="follow">Follow latest</button>':""}
        <button id="prev" class="icon" aria-label="Older run" title="Older run" ${idx+1>=rows.length?"disabled":""}><svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg></button>
        <button id="next" class="icon" aria-label="Newer run" title="Newer run" ${idx===0?"disabled":""}><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></button></div></div>
       <div class="subtitle">Series ${pad(r.series)} <i>/</i> Edition ${r.edition} <i>/</i> ${model(r)} model</div>
       <div class="between verify">${badge(r)}<span class="time" title="${when(r.updated)} UTC">${when(r.updated)} UTC</span></div>
       <div class="stageList">${stages}</div>
       <dl class="${stat?"specific":""}">${stats.map(([label,v])=>`<div><dt>${label}</dt><dd>${v}</dd></div>`).join("")}</dl>
       ${evidence(r,g)}
       <div class="more"><span>${r.start?"Start "+clock(r.start)+" UTC":"Awaiting start"}</span><span>Peak parallel ${r.peak||"—"}</span></div>`;
}
function historyTable(rows,r){
    if(!rows.length)return '<p class="note">No runs match this filter.</p>';
    return `<div class="row headings" aria-hidden="true"><span>Run</span><span>Series / Ed.</span><span>Model</span><span>Status</span><span>Responses</span><span>Duration</span><span>Tokens</span><span>Thresholds</span><span>Updated · UTC</span></div>`+
        rows.map(q=>`<button type="button" class="row entryRow" data-id="${q.number}" aria-label="View run ${q.number}, series ${q.series}, edition ${q.edition}, ${statusName(q)}" aria-pressed="${q.number===r.number}">
        <b>${pad(q.number)}</b><span>${pad(q.series)} / ${pad(q.edition)}</span><span>${model(q)}</span>
        <span>${badge(q)}</span><span>${ratios(sum(q,"done"),sum(q,"total"))}</span>
        <span>${q.start?duration(q.updated-q.start):"—"}</span><span>${num(sum(q,"tokens"))}</span>
        <span>${q.checks?ratios(q.checks.met,q.checks.cases):"—"}</span>
        <span>${when(q.updated)}</span></button>`).join("");
}
let displayed;
function render(){
    if(!snapshot)return;
    const active=document.activeElement;
    const attr=["mode","id","stageIndex","group","seat","bar"].find(k=>active?.dataset[k]!==undefined);
    const series=[...new Set(snapshot.runs.map(r=>r.series))].sort((a,b)=>a-b);
    if(!series.includes(campaign))campaign=0;
    if($("series").dataset.list!==series.join()){
        $("series").dataset.list=series.join();
        $("series").innerHTML='<option value="0">All series</option>'+series.map(i=>`<option value="${i}">Series ${pad(i)}</option>`).join("");
    }
    $("series").value=String(campaign);
    staleCount=snapshot.runs.filter(q=>category(q)==="stale").length;
    const base=snapshot.runs.filter(q=>!campaign||q.series===campaign);
    const counts={all:base.length,active:0,planned:0,hold:0,verified:0,stale:0};
    for(const q of base)counts[category(q)]++;
    $("totals").innerHTML=Object.keys(filters).filter(k=>k!=="stale"||counts.stale||mode===k).map(k=>
        `<button data-mode="${k}" aria-pressed="${k===mode}">${filters[k]} <span>${counts[k]}</span></button>`).join("");
    const rows=getRows(),r=current();
    if(r?.number!==focusId)focusId=0;
    if(displayed!==r?.number || (group>=0&&!r?.network?.[group]))resetView();
    displayed=r?.number;
    $("detail").innerHTML=detail(r);
    draw(r);
    const done=rows.filter(q=>q.phase==="verified");
    $("assignments").textContent=done.length ? num(done.reduce((total,q)=>total+q.agents,0))+" review assignments across "+done.length+" verified "+(done.length===1?"run":"runs") : "No verified assignments in this view";
    $("runs").innerHTML=historyTable(rows,r);
    $("published").textContent=`Last publication ${when(snapshot.published)} UTC`;
    if(attr){
        const name=attr==="stageIndex"?"stage-index":attr;
        document.querySelector(`[data-${name}="${active.dataset[attr]}"]`)?.focus({preventScroll:true});
    }else if(active?.id && !$("detail").contains(active))$(active.id)?.focus({preventScroll:true});
    notices();
}

function notices(){
    if(!snapshot)return;
    const notes=[];
    if(offline)notes.push("Could not refresh. Showing the last readable snapshot.");
    if(wentBack)notes.push("An older snapshot was ignored. Waiting for GitHub to update.");
    if(snapshot.unreadable)notes.push(`${snapshot.unreadable} unreadable ${snapshot.unreadable===1?"run excluded":"runs excluded"}.`);
    if(snapshot.runs.some(q=>category(q)==="stale"))notes.push("Some runs have not reported progress for over 150 seconds. Their current state is unknown.");
    if(!lastRecordRead || lastRead-lastRecordRead>180)notes.push("Using the GitHub file cache. Recent updates may be delayed.");
    if(now()-snapshot.published>3600)notes.push(`No published changes for ${duration(now()-snapshot.published)}. The observer may be idle or offline.`);
    $("alert").hidden=!notes.length;
    $("alert").textContent=notes.join(" ");
    $("refresh").title=offline?"Refresh failed. Try again.":"Refresh now · last checked "+clock(lastRead)+" UTC";
    $("ping").textContent=paused?"Paused":offline?"Refresh failed":`Checked ${clock(lastRead)} UTC`;
}
function toast(msg) {
    $("toast").textContent=msg;
    $("toast").hidden=false;
    clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>$("toast").hidden=true,4000);
}
// All strings that become markup are local constants or validated numbers.
function validate(obj){
    function require(v){if(!v)throw Error("Invalid frame");}
    const nat = v=>Number.isSafeInteger(v)&&v>=0;
    require(obj.published<=253402300799&&obj.version===1&&nat(obj.unreadable)&&nat(obj.published)&&Array.isArray(obj.runs));
    const ids = new Set();
    for(const r of obj.runs){
        require(["number","series","edition","agents","groups","created","updated","peak"].every(k=>nat(r[k])));
        require(r.number>0 && !ids.has(r.number) && r.agents>0 && r.groups>0 && r.updated<=253402300799 && r.created<=253402300799);
        ids.add(r.number);
        require(typeof r.preflight==="boolean" && (!r.preflight || r.phase==="queued"));
        require(r.start===null || (nat(r.start)&&r.start<=r.updated));
        require([null,4,30].includes(r.model)&&typeof r.phase==="string"&&Object.hasOwn(titles,r.phase));
        require(Array.isArray(r.stages)&&r.stages.length===3);
        r.stages.forEach((s,k)=>{
            require(["done","total","caps","retries","tokens"].every(f=>nat(s[f])));
            require(s.total===(k===2?r.groups:r.agents)&&s.done<=s.total&&s.caps<=s.done);
            require(s.speed===null || (Number.isFinite(s.speed)&&s.speed>=0));
        });
        if(r.network!=null){
            require(Array.isArray(r.network)&&r.network.length===r.groups);
            for(const row of r.network){
                require(Array.isArray(row)&&row.length===7&&row.every(nat)&&row[0]>=2&&row[0]<=20);
                for(let j=0;j<3;j++)require(row[j+4]<=row[j+1] && row[j+1]<=(j===2?1:row[0]));
            }
            const nsum=i=>r.network.reduce((v,g)=>v+g[i],0);
            require(nsum(0)===r.agents);
            r.stages.forEach((s,k)=>require(nsum(k+1)===s.done&&nsum(k+4)===s.caps));
        }
        if(r.phase==="verified"){
            const c=r.checks;
            require(r.stages.every(s=>s.done===s.total && !s.caps));
            require(c.cases===108 && r.agents===108 && c.rattle===108 && c.audits===49 && r.groups===12);
            require(Array.isArray(c.groups)&&c.groups.length===12&&c.groups.every(v=>nat(v)&&v<=9));
            require(c.met===c.groups.reduce((a,b)=>a+b,0));
        }else require(r.checks===null);
    }
    return obj;
}
async function readFeed(signal,force){
    const options={signal,credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",redirect:"error"};
    const currentTime=now();
    // Raw files can trail a newer branch head. Consult the contents endpoint on
    // open, manual refresh and periodically. Do not retry on a throttled API.
    if((force || currentTime>=nextLookup) && currentTime>=throttledUntil){
        nextLookup=currentTime+90;
        try{
            const resp=await fetch(latest,{...options,headers:{Accept:"application/vnd.github+json"}});
            const left=resp.headers.get("x-ratelimit-remaining");
            const expires=Number(resp.headers.get("x-ratelimit-reset"))||currentTime+300;
            if(resp.status===429||resp.status===403||left==="0")throttledUntil=Math.max(expires,currentTime+90);
            if(resp.ok){
                if(left!==null && Number(left)>20 && expires>currentTime){
                    const cadence=Math.ceil((expires-currentTime)/Math.max(1,Number(left)-8));
                    nextLookup=currentTime+Math.max(60,cadence);
                }
                const file=await resp.json();
                if(file.encoding==="base64" && typeof file.content==="string" && file.size<1000000){
                    const frame=JSON.parse(atob(file.content));
                    return {frame,direct:true};
                }
            }
        }catch(err){if(signal.aborted)throw err;}
    }
    const resp=await fetch(feed+"?v="+Math.floor(Date.now()/POLL_MS),options);
    if(!resp.ok)throw Error("Feed unavailable");
    return {frame:await resp.json(),direct:false};
}
async function refresh(force=false){
    if(inFlight)return;
    const ctl=new AbortController();
    inFlight=ctl;
    const timer=setTimeout(()=>ctl.abort(),4500);
    if(force)$("refresh").disabled=$("retry").disabled=true;
    $("message").textContent="Loading the latest published snapshot…";
    try {
        const {frame,direct}=await readFeed(ctl.signal,force);
        const next=validate(frame);
        if(inFlight!==ctl)return;
        offline=false;
        lastRead=now();
        const older=!!snapshot && next.published<snapshot.published;
        if(direct)lastRecordRead=lastRead;
        wentBack=older && (direct || lastRead-lastRecordRead>120);
        const changed=!snapshot || next.published>snapshot.published;
        if(changed)snapshot=next;
        $("dashboard").hidden=false;
        $("loading").hidden=true;
        if(changed)render();else notices();
        if(force)toast(older?"Kept the newer snapshot":direct?"GitHub snapshot checked":"Loaded from the file cache");
    }catch{
        if(inFlight!==ctl)return;
        if(snapshot){offline=true;notices();}
        else if(paused){$("retry").hidden=false;}
        else{
            $("message").textContent="Unable to load a valid snapshot. The monitor will retry in five seconds.";
            $("retry").hidden=false;
        }
    }finally{
        clearTimeout(timer);
        if(inFlight===ctl){
            inFlight=null;
            $("refresh").disabled=$("retry").disabled=false;
        }
    }
}


$("pause").onclick=()=>{
    paused=!paused;
    $("pause").setAttribute("aria-pressed",String(paused));
    $("pause").title=(paused?"Resume":"Pause")+" automatic refresh";
    $("pause").setAttribute("aria-label",$("pause").title);
    $("rate").textContent=paused?"Resume":"5 s";
    notices();
    if(!paused)void refresh();
};
$("refresh").onclick=$("retry").onclick=()=>refresh(true);
function changeRun(id){
    focusId=id;
    resetView();
    render();
}
function selectGroup(n){
    if(n>=0&&current())focusId=current().number;
    group=n;stage=agent=-1;fit();render();
}
$("series").onchange=e=>{campaign=Number(e.target.value);changeRun(0);};
$("totals").onclick=e=>{
    const el=e.target.closest("[data-mode]");
    if(el){mode=el.dataset.mode;changeRun(0);}
};
$("runs").onclick=e=>{
    const el=e.target.closest("[data-id]");
    if(!el)return;
    changeRun(+el.dataset.id);
    $("work").scrollIntoView({block:"start",behavior:matchMedia("(prefers-reduced-motion:reduce)").matches?"instant":"smooth"});
};
$("detail").onclick=e=>{
    if(e.target.closest("#clearFilters")){mode="all";campaign=0;changeRun(0);return;}
    if(e.target.closest("#follow")){changeRun(0);return;}
    const arrow=e.target.closest("#prev,#next");
    if(arrow){
        const rows=getRows(),index=rows.indexOf(current());
        const target=rows[index+(arrow.id==="prev"?1:-1)];
        if(target)changeRun(target.number);
        return;
    }
    const bar=e.target.closest("[data-bar]");
    if(bar&&current()?.network){
        selectGroup(group===+bar.dataset.bar?-1:+bar.dataset.bar);
        if(small.matches)$("work").scrollIntoView({block:"start"});
        return;
    }
    const el=e.target.closest("[data-stage-index]");
    if(el){
        stage=stage===+el.dataset.stageIndex?-1:+el.dataset.stageIndex;
        $("detail").innerHTML=detail(current());
        highlightStage();
        if(e.detail===0)document.querySelector(`[data-stage-index="${el.dataset.stageIndex}"]`)?.focus({preventScroll:true});
    }
};
function markGroup(i){
    if(group>=0||!$("network"))return;
    $("network").classList.toggle("highlight",i>=0);
    for (const node of document.querySelectorAll("[data-group],[data-trunk],[data-bar]")){
        node.classList.toggle("lit",Number(node.dataset.group??node.dataset.trunk??node.dataset.bar)===i);
    }
    const r=current(),g=r.network[i];
    if($("hint"))$("hint").textContent=g?`Group ${pad(i+1)} · ${g[1]} proposals · ${g[2]} reviews`:"Select a group to inspect";
    if($("met")){
        $("metric").textContent=g?`Group ${pad(i+1)} thresholds`:"Thresholds met";
        $("met").innerHTML=g?ratios(r.checks.groups[i],g[0]):ratios(r.checks.met,r.checks.cases);
    }
}
for(const id of ["plot","detail"]){
    const listen=e=>{
        if(e.pointerType==="touch"||drag)return;
        const v=e.target.closest("[data-group],[data-bar]");
        markGroup(v?+(v.dataset.group??v.dataset.bar):-1);
    };
    $(id).addEventListener("pointerover",listen);
    $(id).addEventListener("pointerleave",()=>markGroup(-1));
    $(id).addEventListener("focusin",listen);
    $(id).addEventListener("focusout",()=>markGroup(-1));
}
$("mapTitle").onclick=e=>{if(e.target.closest("#back"))selectGroup(-1);};
$("plot").onclick=e=>{
    if(suppressClick){suppressClick=false;return;}
    const g=e.target.closest("[data-group]"),seat=e.target.closest("[data-seat]");
    if(g){
        selectGroup(+g.dataset.group);
        if(e.detail===0)document.querySelector("[data-seat]")?.focus({preventScroll:true});
    }else if(seat){
        agent=agent===+seat.dataset.seat?-1:+seat.dataset.seat;
        draw(current());
        if(e.detail===0)document.querySelector(`[data-seat="${seat.dataset.seat}"]`)?.focus({preventScroll:true});
    }
};
$("plot").onkeydown=e=>{
    if((e.key==="Enter"||e.key===" ")&&e.target.matches("[role='button']")){
        e.preventDefault();e.target.dispatchEvent(new MouseEvent("click",{bubbles:true}));
    }
};
document.addEventListener("keydown",e=>{
    if(e.key!=="Escape")return;
    if(agent>=0){agent=-1;draw(current());}
    else if(group>=0){const old=group;selectGroup(-1);document.querySelector(`[data-group="${old}"]`)?.focus({preventScroll:true});}
    else fit();
});
$("in").onclick=()=>{zoom=Math.min(2.5,zoom+.5);transform();};
$("out").onclick=()=>{zoom=Math.max(1,zoom-.5);transform();};
$("fit").onclick=fit;
$("plot").onpointerdown=e=>{
    suppressClick=false;
    if(zoom<=1||e.button!==0||!$("network"))return;
    drag={x:e.clientX,y:e.clientY,dx:px,dy:py,id:e.pointerId};
};
$("plot").onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId||!$("network"))return;
    const x=e.clientX-drag.x,y=e.clientY-drag.y;
    if(Math.hypot(x,y)<5&&!suppressClick)return;
    suppressClick=true;$("plot").setPointerCapture(e.pointerId);
    const scale=$("network").getScreenCTM().a;
    px=drag.dx+x/scale;py=drag.dy+y/scale;transform();
};
for(const event of ["pointerup","pointercancel"])window.addEventListener(event,()=>{drag=null;});
small.addEventListener("change",()=>{if(snapshot){fit();draw(current());}});
document.addEventListener("visibilitychange",()=>{
    if(!document.hidden&&!paused)void refresh();
});
setInterval(()=>{
    if(document.hidden||paused)return;
    if(snapshot&&snapshot.runs.filter(q=>category(q)==="stale").length!==staleCount)render();
    void refresh();
},POLL_MS);
void refresh();
