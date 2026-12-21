"use strict";

const $ = id => document.getElementById(id);
const feed = "https://raw.githubusercontent.com/gursesmit/swarm-monitor/feed/status.json";
const latest = "https://api.github.com/repos/gursesmit/swarm-monitor/contents/status.json?ref=feed";
let nextLookup=0, throttledUntil=0, lastRecordRead=0;
const stageNames = ["Proposals", "Peer reviews", "Group reports"];
const titles = {proposal:"Proposing", critique:"Peer review", synthesis:"Synthesizing", preflight:"Preflight",
    checking:"Checking", failed:"Failed", "needs-review":"Needs review", queued:"Planned",
    mismatch:"Evidence mismatch", verified:"Verified"};
const filters = {all:"All runs", active:"Running", verified:"Verified", hold:"Needs review", planned:"Planned", stale:"Delayed"};
let snapshot = null, focusId = 0, mode = "all", campaign = 0, stage = -1;
let inFlight, toastTimer, staleCount = 0, lastRead = 0, offline = false, wentBack = false;

const now = () => Math.floor(Date.now()/1000);
const num = v => v.toLocaleString("en-US");
const pad = n => String(n).padStart(2,"0");
const clock = secs => new Date(secs*1000).toISOString().slice(11,19);
const when = secs => new Date(secs*1000).toLocaleString("en-GB",{day:"2-digit",month:"short",year:"numeric",timeZone:"UTC"})+" · "+clock(secs);
const duration = s => s>=3600 ? `${Math.floor(s/3600)}h ${Math.floor(s/60)%60}m` : s>=60 ? `${Math.floor(s/60)}m ${Math.floor(s)%60}s` : `${s}s`;
const sum = (r,k) => r.stages.reduce((a,s)=>a+s[k],0);
const model = r => r.model ? r.model+"B" : "—";
const isPending = r => ["proposal","critique","synthesis","checking","preflight"].includes(r.phase);
const category = r => isPending(r) ? (now()-r.updated>150 ? "stale" : "active") :
    r.phase==="verified" ? "verified" : r.phase==="queued" ? "planned" : "hold";
const badge = r => `<span class="badge ${category(r)}">${category(r)==="stale"?"Delayed · ":""}${r.preflight?"Preflight only":titles[r.phase]}</span>`;
const runningFirst = rows => {
    const byTime = [...rows].sort((a,b)=> b.updated-a.updated || b.number-a.number);
    return byTime.find(r=>category(r)==="active") || byTime.find(r=>r.phase!=="queued") || byTime[0];
};
const getRows = () => snapshot.runs.filter(r=>(!campaign || campaign===r.series) && (mode==="all" || category(r)===mode));
const current = () => {
    const rows = getRows();
    return rows.find(r=>r.number===focusId) || runningFirst(rows);
};

function dial(r) {
    const layers = r.stages.map((s,k)=>{
        const radius = 126-19*k;
        const count = Math.min(s.total,360);
        const arc = 2*Math.PI/count;
        const pos = t => `${(150+radius*Math.sin(t)).toFixed(3)} ${(150-radius*Math.cos(t)).toFixed(3)}`;
        let parts = "";
        for(let i=0; i<count; i++){
            const group = count%r.groups===0 ? count/r.groups : count;
            const x = (i%group===0 && group>1 ? 1.9 : .84)/radius;
            const y = ((i+1)%group===0 && group>1 ? 1.9 : .84)/radius;
            const fill = i>=Math.round(count*s.done/s.total)?"track":
                i>=Math.round(count*(s.done-s.caps)/s.total)?"cap":"filled";
            parts += `<path class="${fill}" d="M${pos(i*arc+x)} A${radius} ${radius} 0 0 1 ${pos((i+1)*arc-y)}"/>`;
        }
        return `<g data-ring="${k}" class="c${k}">${parts}</g>`;
    }).join("");
    return `<div class="dial" data-select="${stage}">
      <svg viewBox="0 0 300 300" aria-hidden="true" fill="none">
        <circle cx="150" cy="150" r="144" stroke="#3e5263" stroke-dasharray="1 6.54" stroke-width="4"/>
        <path stroke="#637987" d="M0 150h11m278 0h11M150 0v11m0 278v11"/>
        <circle cx="150" cy="150" r="73" stroke="#233444" stroke-width="1"/>
        ${layers}
      </svg>
      <div class="center"><b id="centerNum">${num(r.agents)}</b><span id="centerLabel">agents</span><small id="centerExtra">${r.groups} groups</small></div>
    </div>`;
}
function stages(r) {
    return r.stages.map((s,k)=>{
        const info = s.done ? (s.caps?`<em>${s.caps} capped</em> · `:"") + `${num(s.tokens)} tokens` +
          (s.speed ? ` · ${num(Math.round(s.speed))} tok/s` : "") : r.phase==="queued"?"Planned":"No responses yet";
        return `<button type="button" class="stage c${k}" data-stage="${k}" aria-pressed="${stage===k}">
            <span><i></i>${stageNames[k]}</span><strong>${num(s.done)}<small> / ${num(s.total)}</small></strong>
            <span class="meta">${info}</span></button>`;
    }).join("");
}
function selectStage(k){
    const r=current();
    if(!r || !document.querySelector(".dial"))return;
    const s=r.stages[k];
    document.querySelector(".dial").dataset.select=k;
    $("centerNum").textContent=s ? num(s.done) : num(r.agents);
    $("centerLabel").textContent=s ? stageNames[k].toLowerCase() : "agents";
    $("centerExtra").textContent=s ? `of ${num(s.total)}` : `${r.groups} groups`;
    for(const el of document.querySelectorAll("[data-stage]"))el.setAttribute("aria-pressed",String(+el.dataset.stage===stage));
}
function evidence(r) {
    const c=r.checks;
    if(c) {
        const matrix=c.groups.map((met,j)=>`<div class="group" tabindex="0" aria-label="Group ${j+1}, ${met} of 9 met">
            <span>${met}</span>${Array.from({length:9},(_,i)=>`<i class="${9-i<=met?"met":""}"></i>`).join("")}
            <small>${pad(j+1)}</small></div>`).join("");
        return `<div class="line"><h3>Thresholds met</h3><strong class="metCount">${c.met}<small> / ${c.cases}</small></strong></div>
          <div class="matrix" role="group" aria-label="Cases meeting thresholds per group">${matrix}</div>
          <div class="caption"><span>Groups 01–${c.groups.length}</span><span>9 cases each</span></div>
          <div class="receipt"><div><span>Rattle program matches</span><b>${c.rattle} / ${c.cases}</b></div>
            <div><span>Lean axiom audits</span><b>${c.audits}</b></div></div>
          <p class="note">Workflow checks cover fixed cases and review structure. They do not certify agent text or a physical design.</p>`;
    }
    const caps=sum(r,"caps");
    const [title,desc]=r.phase==="mismatch"?["Evidence mismatch","A required record is missing or inconsistent. The observer has withheld verification."]:
      r.phase==="failed"?["Workflow failed","The coordinator reported a failure. Review the local run log before relying on its results."]:
      r.phase==="needs-review"&&caps ? [`${caps} capped ${caps===1?"response":"responses"}`,"Some responses hit the length limit. The workflow was held for review."]:
      r.phase==="needs-review"?["Review required","The coordinator withheld verification. Inspect the local records."]:
      r.preflight?["Preflight passed","The preflight receipt matches the plan. No synchronized start or completed review has been reported."]:
      r.phase==="queued"?["Awaiting a start","A plan exists. The coordinator has not reported a start for this run."]:
      category(r)==="stale"?["Update delayed","The last run update is over 150 seconds old. Current activity is unknown."]:
      r.phase==="checking"?["Checking results","The responses are in. Waiting for a consistent workflow receipt."]:
      ["Verification pending","Numerical results will appear after the saved workflow receipt and local records agree."];
    return `<h3>Workflow checks</h3><div class="pending ${category(r)}"><strong>${title}</strong><p>${desc}</p></div>
      <div class="receipt">${r.stages.map((s,i)=>`<div><span>${stageNames[i]}</span><b>${s.done ? s.caps+" capped":"—"}</b></div>`).join("")}</div>
      <p class="note">Workflow receipt unavailable. No verified threshold count for this run.</p>`;
}
function detail(r){
    if(!r)return `<div class="empty">${snapshot.unreadable && !snapshot.runs.length?"Waiting for readable run records.":"No runs match this filter."}</div>`;
    const elapsed = r.start===null ? "—" : duration(r.updated-r.start);
    return `<div class="hero">
       <section class="overview">
         <div class="line"><div class="title"><h2>Run ${pad(r.number)}</h2>${badge(r)}</div>
          ${focusId?'<button id="follow">Follow latest ↗</button>':'<span class="label auto">Following latest</span>'}</div>
         <div class="subtitle">Series ${pad(r.series)}<i>·</i>Edition ${r.edition}${r.model?`<i>·</i>${model(r)} model`:""}</div>
         <div class="visual">${dial(r)}<div class="stages">${stages(r)}</div></div>
         <dl>${[[isPending(r)?"Elapsed":"Duration",elapsed],["Tokens",num(sum(r,"tokens"))],["Peak parallel",r.peak||"—"],["Retries",sum(r,"retries")]].map(([k,v])=>`<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
       </section>
       <section class="evidence">${evidence(r)}</section>
       <div class="source"><span>${r.start?"Started "+when(r.start):"Planned "+when(r.created)}</span><span>${r.start?"Run updated "+when(r.updated)+" UTC":r.preflight?"Preflight "+when(r.updated)+" UTC":"No start reported"}</span></div>
    </div>`;
}
function historyTable(rows,r){
    if(!rows.length)return '<p class="note">Select a different status or series to see runs.</p>';
    return `<div class="row headings" aria-hidden="true"><span>Run</span><span>Series · Edition</span><span>Model</span><span>Status</span><span>Responses</span><span>Thresholds met</span><span>Last change · UTC</span></div>` +
    rows.map(q=>`<button class="row entryRow" data-id="${q.number}" aria-label="View run ${q.number}, series ${q.series}, edition ${q.edition}, ${q.preflight?"Preflight only":titles[q.phase]}" aria-pressed="${q.number===r.number}">
        <strong>${pad(q.number)}</strong><span>${pad(q.series)} · E${q.edition}</span><span>${model(q)}</span>
        <span>${badge(q)}</span><span>${sum(q,"done")}<small> / ${sum(q,"total")}</small></span>
        <span>${q.checks ? `${q.checks.met}<small> / ${q.checks.cases}</small>`:"—"}</span>
        <span>${when(q.updated).replace(/ \d{4} · /," · ")}</span></button>`).join("");
}
function render(){
    if(!snapshot)return;
    const active=document.activeElement;
    const activeSelector=["mode","id","stage"].find(k=>active?.dataset[k]!==undefined);
    const series=[...new Set(snapshot.runs.map(r=>r.series))].sort((a,b)=>a-b);
    if(!series.includes(campaign))campaign=0;
    if($("series").dataset.list!==series.join()){
        $("series").dataset.list=series.join();
        $("series").innerHTML='<option value="0">All series</option>'+series.map(i=>`<option value="${i}">Series ${pad(i)}</option>`).join("");
        $("series").value=String(campaign);
    }
    staleCount=snapshot.runs.filter(q=>category(q)==="stale").length;
    const base=snapshot.runs.filter(q=>!campaign||q.series===campaign);
    const counts={all:base.length,active:0,planned:0,hold:0,verified:0,stale:0};
    for(const q of base)counts[category(q)]++;
    $("totals").innerHTML=Object.keys(filters).filter(k=>k!=="stale"||counts.stale||mode===k).map(k=>
        `<button data-mode="${k}" class="${k}" aria-pressed="${k===mode}"><span>${filters[k]}</span><b>${pad(counts[k])}</b></button>`).join("");
    const rows=getRows(),r=current();
    if(r?.number!==focusId)focusId=0;
    $("detail").innerHTML=detail(r);
    if(stage!==-1)selectStage(stage);
    const done=rows.filter(q=>q.phase==="verified");
    $("assignments").textContent=done.length ? num(done.reduce((total,q)=>total+q.agents,0))+" review assignments across "+done.length+" verified "+(done.length===1?"run":"runs") : "No verified assignments in this view";
    $("matching").textContent=rows.length;
    $("runs").innerHTML=historyTable(rows,r);
    $("published").textContent=`Snapshot published ${when(snapshot.published)} UTC`;
    if(activeSelector)document.querySelector(`[data-${activeSelector}="${active.dataset[activeSelector]}"]`)?.focus({preventScroll:true});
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
    $("ping").textContent=offline?"Refresh failed":`Checked ${clock(lastRead)} UTC`;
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
    require(obj.version===1&&nat(obj.unreadable)&&nat(obj.published)&&Array.isArray(obj.runs));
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
    if((!snapshot || force || currentTime>=nextLookup) && currentTime>=throttledUntil){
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
    const resp=await fetch(feed,options);
    if(!resp.ok)throw Error("Feed unavailable");
    return {frame:await resp.json(),direct:false};
}
async function refresh(force=false){
    if(inFlight)return;
    const ctl=new AbortController();
    inFlight=ctl;
    const timer=setTimeout(()=>ctl.abort(),12500);
    $("refresh").disabled=$("retry").disabled=true;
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
        if(!older)snapshot=next;
        $("dashboard").hidden=false;
        $("loading").hidden=true;
        render();
        if(force)toast(older?"Kept the newer snapshot":direct?"GitHub snapshot checked":"Loaded from the file cache");
    }catch{
        if(inFlight!==ctl)return;
        if(snapshot){offline=true;notices();}
        else{
            $("message").textContent="Unable to load a valid snapshot. The monitor will retry in 30 seconds.";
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
$("refresh").onclick=$("retry").onclick=()=>refresh(true);
$("series").onchange=e=>{
    campaign=Number(e.target.value);focusId=0;stage=-1;render();
};
$("totals").onclick=e=>{
    const el=e.target.closest("[data-mode]");
    if(!el)return;
    mode=el.dataset.mode;stage=-1;focusId=0;render();
};
$("runs").onclick=e=>{
    const el=e.target.closest("[data-id]");
    if(!el)return;
    focusId=+el.dataset.id;stage=-1;render();
    $("detail").scrollIntoView({block:"start",behavior:matchMedia("(prefers-reduced-motion:reduce)").matches?"instant":"smooth"});
};
$("detail").onclick=e=>{
    if(e.target.closest("#follow")){focusId=0;stage=-1;render();return;}
    const el=e.target.closest("[data-stage]");
    if(el){stage=stage===+el.dataset.stage?-1:+el.dataset.stage;selectStage(stage);}
};
$("detail").addEventListener("pointerover",e=>{
    if(e.pointerType!=="mouse")return;
    const el=e.target.closest("[data-stage]");
    if(el)selectStage(+el.dataset.stage);
});
$("detail").addEventListener("pointerout",e=>{
    if(e.target.closest("[data-stage]")&&!e.relatedTarget?.closest?.("[data-stage]"))selectStage(stage);
});
document.addEventListener("visibilitychange",()=>{
    if(!document.hidden && now()-lastRead>=10)void refresh();
});
setInterval(()=>{if(!document.hidden)void refresh();},30000);
setInterval(()=>{
    if(!snapshot||document.hidden)return;
    if(snapshot.runs.filter(q=>category(q)==="stale").length!==staleCount)render();
    else notices();
},5000);

void refresh();
