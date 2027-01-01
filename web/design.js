"use strict";
window.MSDesign=(()=>{
 const $=id=>document.getElementById(id), q=(sel,root=document)=>[...root.querySelectorAll(sel)];
 const esc=s=>String(s??"").replace(/[&<>"']/g,t=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[t]);
 const fmt=x=>Number.isFinite(x)?+x.toFixed(3):"—";
 const api=(action,data={})=>request("/api/design",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,...data})});
 const btn=(label,act,cls="",tip="")=>`<button type="button" data-do="${act}" class="${cls}" title="${esc(tip)}">${label}</button>`;
 const opts=(o,val)=>Object.entries(o).map(([k,t])=>`<option value="${esc(k)}" ${val==k?"selected":""}>${esc(t)}</option>`).join("");
 const check=(k,t)=>`<label class="idCheck"><input type="checkbox" id="di${k}" checked>${t}</label>`;
 const num=(k,t,v,min,max)=>`<label class="idPair">${t}<input type="number" id="di${k}" value="${v}" min="${min}" max="${max}"></label>`;
 const pref=k=>$("di"+k), heading=(title,sub)=>`<div class="idHeading"><h2>${title}</h2><small>${sub}</small></div>`;
 const L=s=>(typeof window.screenLabel==="function"?window.screenLabel(s):s);
 const modes={ge:"不低于",le:"不高于",range:"进入区间",near:"目标 ± 容差",up:"较母体提高 ≥",down:"较母体降低 ≥",pctUp:"提高 ≥ %",pctDown:"降低 ≥ %",keep:"变化幅度 ≤",max:"越高越好",min:"越低越好"};
 const labels={pool:"待选择",waiting:"待计算",accepted:"已计算",invalid:"结构无效",failed:"计算失败",missing:"缺失",rejected:"超出范围"};
 const palette=["#0c9386","#0284c7","#8866da","#c98822","#d06379","#5976aa","#688e3c"], PAGE_SIZE=8;
 let options,S,name="",focus="M0",sample,marks={},picToken=0,busy=false,auto=false,scheduled,checked=new Set(),picked=new Set();
 let activeGroup=null,trayPage=0,trayQuery="",groupCatalog=[],zoom=1,view="state",listPage=0,extraCfg={rate:20,budget:2000,rounds:3,patience:2};
 let convo=[],seedSource,scopeInfo,zoomSeed=1,treeW=0,treeH=0;

 const node=id=>S.nodes[id], all=()=>Object.values(S.nodes), main=()=>$("idRoot");
 const visible=n=>!n.skip&&(!n.parent||visible(node(n.parent)));
 const best=()=>all().filter(x=>x.gen&&x.status==="accepted"&&visible(x)&&x.score!=null).sort((a,b)=>+b.hit-+a.hit||+b.eligible-+a.eligible||b.score-a.score);
 const path=n=>n.parent?[...path(node(n.parent)),n.id]:[n.id];
 const active=n=>S.next==="batch"&&n.gen===S.gen&&n.status==="pool"&&visible(n);
 const canPickNode=n=>active(n)||(S.next==="evolve"&&n.gen===S.gen&&n.status==="accepted"&&visible(n));
 const rapid=()=>S?.cfg.strategy==="fast"&&!S.verify;
 const statusOf=n=>!visible(n)?"已排除":n.status==="screened"?"未入终验":n.preliminary&&n.status==="accepted"?"预筛完成":n.hit&&n.gen?"已达标":n.status==="pool"?(checked.has(n.id)?"推荐计算":n.pred?"模型预测":"待选择"):n.status==="waiting"&&stageRunning()?"计算中":labels[n.status];
 const statusClass=n=>!visible(n)||n.status==="rejected"||n.status==="failed"||n.status==="invalid"?"status-rejected":n.hit&&n.gen?"status-hit":n.status==="accepted"?"status-accepted":n.status==="waiting"?"status-waiting":checked.has(n.id)?"status-picked":"status-pool";
 const img=s=>`<img alt="${esc(s)}" loading="lazy" data-smiles="${esc(s)}" src="${esc(structureUrl(s))}">`;
 const svgData=s=>"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(s);
 const strategyNames=p=>Array.from(p,k=>options.ops[k]).join(" → ");
 const groupLabel=k=>k==="G"?"全部衍生分子":k==="X"?"组合修改":(options.ops[k]||k).replace("保留骨架与","");
 const rankSort=(a,b)=>+!!b.hit-+!!a.hit||+!!b.eligible-+!!a.eligible||(b.score??b.pred?.score??-1e9)-(a.score??a.pred?.score??-1e9)||a.id.localeCompare(b.id,undefined,{numeric:true});
 const goalText=g=>modes[g.mode]+(["max","min"].includes(g.mode)?"":g.value)+(g.mode==="range"?" – "+g.hi:g.mode==="near"?" ± "+g.hi:"");
 const clearAuto=()=>{auto=false;clearTimeout(scheduled)};
 const metricBits=(n,limit=2)=>(S.cfg.rules||[]).slice(0,limit).map(o=>{const v=n.values?.[o.field]??(rapid()?null:n.pred?.values?.[o.field]);return v!=null?`<span>${esc(o.field)} <b>${fmt(v)}</b></span>`:""}).filter(Boolean).join("");
 const cardMetricsHtml=n=>`<span>${rapid()?"趋势":"评分"} <b>${n.pred&&n.score==null?"≈":""}${fmt(n.score??n.pred?.score)}</b></span>`+metricBits(n);
 const highlightChanged=(n,findImg)=>{if(!n?.gen||!n.changed?.length)return;api("inspect",{smi:n.smi,dark:currentTheme()==="dark",marked:n.changed}).then(out=>{const im=findImg();if(S&&im)im.src=svgData(out.svg)}).catch(()=>{})};
 const error=e=>{clearAuto();message(e.message||String(e));if($("idAlert"))$("idAlert").textContent=e.message||String(e)};
 async function guard(fn){if(busy)return;busy=true;main().setAttribute("aria-busy","true");$("idAlert").textContent="";try{await fn()}catch(e){error(e)}finally{busy=false;main().removeAttribute("aria-busy")}}

 function projects(){
   const term=$("projectSearch").value.trim().toLowerCase(),names=config.designs.filter(n=>n.toLowerCase().includes(term));
   $("projects").replaceChildren(...names.map(n=>{const b=cell("button");b.append(literalText("span",n),cell("small",n===name?"当前":"逆向设计"));b.onclick=()=>location.assign("/design/?project="+encodeURIComponent(n));return b}));
   if(!names.length)$("projects").append(cell("div","暂无匹配的设计项目","muted-note"));
   $("projectDirFoot").textContent=`逆向设计 ${config.designs.length} 个 · 剩余 ${config.freeGB} GB`;
 }
 function status(){$("navProjectName").translate=!name;$("navProjectName").textContent=name||"新建设计";renderCancelControls();if(S&&current&&S.waiting!==(current.counts.waiting||0)&&!busy&&!stageRunning())refresh()}
 function refresh(){if(S&&!busy&&!auto)guard(()=>send("read"));else if(S)fit(false)}

 function layout(){
   $("panel-funnel").insertAdjacentHTML("afterbegin",`<div id="idRoot">
    <div class="stage-topbar"><div class="stage-identity"><h1>分子进化树</h1><span id="idSubtitle">逆向设计</span></div><div id="idActions"></div></div>
    <div id="idAlert" role="alert"></div>
    <div id="idGrid"><aside id="idLeft" class="idPaper"></aside><section id="idScene" class="idPaper"><div id="idTools"></div><div id="idViewport" tabindex="0" aria-label="分子进化树画布"><div id="idBounds"><div id="idTree"></div></div></div><div id="idLegend"></div></section><aside id="idRight" class="idPaper"></aside></div>
    <div id="idFoot" class="idPaper"></div>
    <section id="idTray" class="emergent-tray idTray" hidden aria-label="分子显示与详情面板"></section></div>`);
   if(!$("idDialog"))document.body.insertAdjacentHTML("beforeend",'<dialog id="idDialog"></dialog>');
   const onAct=e=>{if(e.target.closest("input[type=checkbox][data-tray-pick]"))return;const b=e.target.closest("[data-do]");if(!b||b.disabled)return;const [a,...args]=b.dataset.do.split(":");if(a==="close")return $("idDialog").close();guard(()=>action(a,args,b))};
   main().onclick=$("idDialog").onclick=onAct;
   const vp=$("idViewport");let drag;
   vp.onpointerdown=e=>{if(e.target.closest("button,input,select")||!S||e.pointerType==="touch")return;drag=[e.clientX+vp.scrollLeft,e.clientY+vp.scrollTop];vp.setPointerCapture(e.pointerId)};
   vp.onpointermove=e=>{if(drag){vp.scrollLeft=drag[0]-e.clientX;vp.scrollTop=drag[1]-e.clientY}};
   vp.onpointerup=vp.onpointercancel=()=>drag=null;
   vp.onwheel=e=>{if((e.ctrlKey||e.metaKey)&&S){e.preventDefault();scale(zoom*(e.deltaY<0?1.12:.89))}};
   new MutationObserver(()=>{if(S){tree();detail()}else if(sample)syncSeedTheme()}).observe(document.documentElement,{attributes:true,attributeFilter:["data-theme"]});
 }

 async function boot(){
   options=await api("options");if(!main())layout();
   document.querySelector('#molStatePills [data-state="accepted"]').textContent="已计算";
   document.querySelector('[data-tab="funnel"]').textContent="进化树";
   $("newDraftBtn").textContent="＋ 新建逆向设计";$("newDraftBtn").onclick=()=>location.assign("/design/");
   $("runDemoBtn").textContent="正向筛选";$("runDemoBtn").onclick=()=>location.assign("/");
   const qs=new URLSearchParams(location.search);
   name=qs.get("project")||"";
   const parentSmi=(qs.get("parent")||"").trim();
   if(name&&config.designs.includes(name))await send("read");else{name="";await draft(parentSmi||"Clc1ncccn1");if(parentSmi)await inspect(true)}
 }

 /* ---- Draft Studio: Parent Seed, A-F Operations, Goals & AI Copilot ---- */
 function combinations(){
   const c=S?S.cfg:settings(),seq=[],depth=c.mode==="single"?1:c.mode==="order"?c.order.length:c.depth;
   if(!Number.isInteger(depth)||depth<1||depth>6||(c.mode==="free"&&depth>4))throw Error("请检查连续修改次数或自定义顺序");
   const add=p=>{if(p&&(c.intermediate||p.length===depth))seq.push(p);if(p.length===depth)return;for(const op of c.mode==="order"?[c.order[p.length]]:c.ops)if(c.ops.includes(op)&&(c.repeat||!p.includes(op)))add(p+op)};
   add("");
   const count=new Map();
   if(S)for(const id of S.pool){const row=node(id);for(const k of new Set(row.orders||row.paths.map(p=>p[1])))count.set(k,(count.get(k)||0)+1)}
   dialog("组合清单 · "+seq.length+" 种顺序",`<p>${S?"第 "+S.gen+" 代生成 "+S.pool.length+" 个去重结构。一个分子可能来自多条顺序。":"选择的操作会按下列顺序尝试。"} 受所选位点、价态和硬约束影响，部分顺序可能没有产物。</p>${S?.truncated?"<p>本代已达到枚举上限，数量仅包含已生成的组合。</p>":""}
     <table><thead><tr><th>顺序</th><th>操作</th>${S?"<th>结构数</th>":""}</tr></thead><tbody>${seq.map(k=>`<tr><td>${k}</td><td>${esc(strategyNames(k))}</td>${S?"<td>"+(count.get(k)||0)+"</td>":""}</tr>`).join("")}</tbody></table>`);
 }
 const operations=()=>Object.entries(options.ops).map(([k,t])=>`<label class="idOp"><input type="checkbox" data-op="${k}" checked><b>${k}</b><span>${esc(k==="E"?"保骨架优化侧链":t)}</span></label>`).join("");

 async function draft(smi="Clc1ncccn1",prev=null){
   S=null;auto=false;current=null;name="";isDraftMode=true;activeGroup=null;trayPage=0;trayQuery="";groupCatalog=[];
   status();marks={lock:[],allow:[],sites:[]};$("idTray").hidden=true;$("idTray").innerHTML="";
   $("idSubtitle").textContent="分子编程 · 新建设计";
   $("idActions").innerHTML=btn("组合清单","combos","idLight")+btn("我的项目","projects","quiet-btn");
   $("idLeft").innerHTML=heading("导入母体","01")+'<div class="idPad"></div>'+heading("分子编程","A–F")+`<div class="idPad"><div class="idRow idSpread"><small>可同时选择多种操作</small>${btn("智能推荐","suggest","idLight")}</div>
    <div id="idOps">${operations()}</div><small id="diReason"></small>
    <select id="dimode" aria-label="组合方式"><option value="free">自由组合 · 含不同顺序</option><option value="single">独立执行</option><option value="order">自定义顺序</option></select>
    <label hidden id="diOrderWrap">操作顺序<input id="diorder" value="BA" maxlength="6"></label>
    ${num("depth","连续修改次数",2,1,4)}${check("core","保护母体环系与连接骨架")}
    <details><summary>组合规则与片段库</summary>${check("adaptive","按已算改善幅度调整自由组合顺序")}${check("repeat","允许重复操作")}${check("intermediate","保留中间结构")}${num("chain","单次增链上限（碳）",1,1,5)}
    <label>杂原子替换可选元素<input id="dielements" value="C N O S"></label>
    ${[["groups","官能团"],["sides","侧链"],["frags","组合片段"]].map(([k,t])=>`<label>${t}<textarea id="di${k}" rows="2" spellcheck="false">${esc(options[k].join(" "))}</textarea></label>`).join("")}
    <small>用空格分隔，* 表示单键连接点。</small><input id="difrom" placeholder="片段来源 SMILES">${btn("从项目提取","fragPick")}${btn("拆分片段","fragments")}</details></div>`;
   $("idViewport").classList.add("draft");$("idTree").style.cssText="";$("idBounds").style.cssText="";
   $("idRight").innerHTML=heading("性能目标","03")+`<div class="idPad"><div id="diGoals"></div>${btn("＋ 添加目标","goal","idLight")}<small>硬约束用于预筛与最终判定。权重 1–10，变化量均与初始母体比较。</small></div>`+
    heading("计算与进化","04")+`<div class="idPad"><label>量化策略<select id="diStrategy"><option value="fast">快速预筛 · 最后 DFT 终验</option><option value="direct">逐轮 DFT · 手动提交</option></select></label><small id="diHint"></small>${num("target","目标数（0 不限）",10,0,10000)}<details id="diEvoMore"><summary>进阶：多代接力进化（默认单轮改造）</summary>${num("generations","最大代数",1,1,10)}${num("parents","每代父代数",3,1,12)}${num("limit","每代候选上限",2000,1,2000)}</details></div>`;
   $("idFoot").innerHTML=`<input id="diName" aria-label="设计项目名" maxlength="80" value="设计-${new Date().toISOString().slice(0,10)}-${Date.now().toString().slice(-4)}"><span>先预览并保存候选，暂不提交量化任务</span>${btn("生成候选分子　→","create","accent-btn")}`;
   initStudio();pref("Smi").value=smi;
   for(const goal of prev?.goals||[])addGoal(goal);
   pref("Strategy").value=prev?.strategy||(options.fast.xtb?"fast":"direct");pref("Strategy").onchange=hint;hint();
   pref("Smi").oninput=()=>{picToken++;sample=null;marks.allow=[];pref("Drawing").innerHTML="<p>导入母体后，在此选择修改位点</p>";pref("Provenance").textContent="";$("idFormula").textContent="";syncDraft()};
   pref("Smi").onfocus=e=>e.target.select();pref("Smi").onkeydown=e=>{if(e.key==="Enter")guard(()=>inspect(true))};pref("from").oninput=()=>{};
   pref("mode").onchange=()=>{pref("OrderWrap").hidden=pref("mode").value!=="order";pref("depth").parentElement.hidden=pref("mode").value!=="free"};
   extraCfg={rate:prev?.rate??20,budget:prev?.budget??2000,rounds:prev?.rounds??3,patience:prev?.patience??2};
   if(prev){
     for(const k of ["depth","chain","limit","target","parents","generations","mode","order"])pref(k).value=prev[k];
     for(const k of ["core","repeat","intermediate","adaptive"])pref(k).checked=prev[k];
     for(const k of ["frags","sides","groups","elements"])pref(k).value=prev[k].join(" ");
     q("[data-op]").forEach(i=>i.checked=prev.ops.includes(i.dataset.op));pref("mode").onchange();
     if(prev.generations>1&&pref("EvoMore"))pref("EvoMore").open=true;
   }
   syncDraft();await inspect(true);
 }

 function hint(){
   if(!pref("Hint"))return;
   const ext=goals().filter(g=>options.metrics[g.field].source==="external"),ranked=ext.filter(g=>options.fast.fields.includes(g.field)&&!["near","range","keep"].includes(g.mode));
   pref("Hint").textContent=!ext.length?"当前目标只需 RDKit，无需量化。":pref("Strategy").value==="direct"?"逐轮复用量化缓存，缺少的数值由算力页确认计算。":
     (ranked.length?"xTB 仅排序 "+ranked.map(g=>options.metrics[g.field].name).join("、")+" 的改善方向。":"本组量化目标均留到终验。预筛只考虑结构多样性和可用的 RDKit 指标。")+"目标数用于推荐终验数量，预筛不判定达标。可提前结束进化并选取分子终验。";
 }

 function addGoal(g={}){
   const fields=Object.values(options.metrics),used=q(".idMetric").map(x=>x.value),f=g.field||(!used.includes("mol_wt")?"mol_wt":fields.find(x=>!used.includes(x.field)).field),box=cell("div",null,"idGoal");
   box.innerHTML=`<div class="idRow"><select class="idMetric" aria-label="目标指标">${opts(Object.fromEntries(fields.map(o=>[o.field,(o.source==="external"?"DFT · ":"")+o.name])),f)}</select>${btn("×","remove","","删除指标")}</div>
     <div class="idRow"><select class="idModeSel" aria-label="目标方向">${opts(modes,g.mode||"ge")}</select><input class="idV" type="number" step="any" aria-label="目标值" value="${g.value??0}"><input class="idH" type="number" step="any" aria-label="上限或容差" value="${g.hi??1}"></div>
     <select class="idIon" aria-label="结合离子">${opts(Object.fromEntries(options.ions.map(k=>[k,k])),g.ion||"Zn2+")}</select>
     <div class="idRow"><small></small><label class="idCheck"><input type="checkbox" ${g.hard?"checked":""}>硬约束</label><label>权重 <input class="idW" type="number" value="${g.weight||1}" min="1" max="10"></label></div>`;
   const redraw=()=>{const r=options.metrics[box.querySelector(".idMetric").value],mode=box.querySelector(".idModeSel").value;box.querySelector("small").textContent=mode.startsWith("pct")?"%":r.unit;box.querySelector(".idV").hidden=["max","min"].includes(mode);box.querySelector(".idH").hidden=!["near","range"].includes(mode);box.querySelector(".idIon").hidden=r.field!=="binding_energy"};
   box.onchange=()=>{redraw();hint()};redraw();pref("Goals").append(box);hint();
 }
 const goals=()=>q(".idGoal").map(box=>{const v=k=>box.querySelector(".id"+k).value;return {field:v("Metric"),mode:v("ModeSel"),value:+v("V"),hi:+v("H"),weight:+v("W"),hard:box.querySelector("input[type=checkbox]").checked,ion:v("Ion")}});
 function settings(){
   const d={...extraCfg,selected:[...marks.allow],strategy:pref("Strategy").value,goals:goals(),ops:q("[data-op]:checked").map(i=>i.dataset.op).join(""),mode:pref("mode").value,order:pref("order").value.toUpperCase()};
   for(const k of ["depth","chain","limit","target","parents","generations"])d[k]=+pref(k).value;
   for(const k of ["core","repeat","intermediate","adaptive"])d[k]=pref(k).checked;
   for(const k of ["frags","groups","sides","elements"])d[k]=pref(k).value.trim().split(/\s+/).filter(Boolean);
   return d;
 }
 function talk(who,text){const line=document.createElement("div");line.className="diBubble "+who;line.textContent=text;pref("Thread").append(line);pref("Thread").scrollTop=pref("Thread").scrollHeight}
 function resetTalk(){convo=[];pref("Thread").replaceChildren();talk("bot","想改善这个分子的哪些性能？告诉我目标、数值范围或优先级，我会把它们整理成可编辑的指标。")}
 function syncDraft(){
   const n=marks.allow.length,qText=pref("Query").value.trim(),gLen=goals().length,b=main().querySelector('[data-do="create"]');
   pref("Ask").disabled=!sample||!n;
   pref("Ready").textContent=!sample?"先导入母体":!n?"在结构上点选修改位置":qText?"将先请 AI 解析目标，再生成组合":gLen?`已选 ${n} 个位点 · ${gLen} 项指标 · 仅生成候选`:"请描述性能目标或手动添加指标";
   b.disabled=!sample||!n||!q("[data-op]:checked").length||(!gLen&&!qText);b.textContent=qText?"AI 解析并生成组合 →":"生成全部组合 →";
   pref("Count").textContent=n+" 个可改";pref("Locked").textContent=(sample?sample.atoms.length-n:0)+" 个保护";
   pref("SiteList").textContent=sample&&n?marks.allow.map(i=>sample.atoms[i]+(i+1)).join("  ·  "):"点击原子选中，再点一次取消";
   const ops=q("[data-op]:checked").length,depth=+pref("depth").value;let sum=0,ways=1;
   for(let k=1;k<=Math.min(depth,4);k++){ways*=pref("repeat").checked?ops:Math.max(0,ops-k+1);if(pref("intermediate").checked||k===depth)sum+=ways}
   pref("Ways").textContent=pref("mode").value==="free"?`最多 ${sum} 种操作顺序 · 去重后最多 ${pref("limit").value} 个结构`:`最多 ${pref("limit").value} 个去重结构`;
 }

 function initStudio(){
   main().classList.add("studio");zoomSeed=1;seedSource=null;sample=null;
   main().querySelector("h1").textContent="分子设计台";$("idSubtitle").textContent="逆向设计";
   $("idLeft").querySelector(".idPad").innerHTML=`<label class="diSource">CAS / EC / 名称 / SMILES</label><div class="diSearch"><input aria-label="母体分子" id="diSmi" spellcheck="false" autocomplete="off" placeholder="输入 CAS / EC / 名称或 SMILES">${btn("导入","inspect","accent-btn")}</div><small id="diProvenance"></small><div class="idRow">${btn("绘制结构","draw")}${btn("从项目选","pick")}${btn("试用 CAS","example","idLight")}</div><small>支持 CAS、EC 号、常见名称与 SMILES；联网查询 PubChem，结构式本地解析。</small>`;
   $("idTools").innerHTML='<div><em>02</em> 选择修改位点</div><div class="idRow"><b id="idFormula"></b>'+btn("−","outSeed")+btn("＋","inSeed")+'</div>';
   $("idTree").innerHTML='<div id="diDrawing"></div>';
   $("idLegend").innerHTML=`<div class="idRow"><b id="diCount"></b><b id="diLocked"></b></div><div id="diSiteList"></div><div class="idRow">${btn("全选","selectAll")}${btn("清空","clear")}</div>`;
   $("idRight").insertAdjacentHTML("afterbegin",heading("AI 设计助手","03")+`<div class="idPad diChat"><div id="diThread" role="log"></div><div class="idRow diSamples">${btn("提高水溶性","idea:0")}${btn("增强锌配位","idea:1")}${btn("调控能隙","idea:2")}</div><div class="diCompose"><textarea id="diQuery" rows="3" maxlength="1200" placeholder="例如，提高水溶性，分子量不超过 200，尽量增大能隙"></textarea><div class="idRow"><select id="diScope" aria-label="模型来源"><option value="personal">个人 API</option></select><button id="diAsk" type="button" data-do="ask" class="accent-btn">发送 ↑</button></div></div><small id="diQuota"></small><small>仅在发送或 AI 生成时，将母体、位点及对话提交给所选模型。</small></div>`);
   const gWrap=pref("Goals").parentElement,gHead=gWrap.previousElementSibling;
   gHead.querySelector("h2").textContent="性能指标";gHead.querySelector("small").textContent="可编辑";
   gWrap.querySelector("button").textContent="＋ 手动添加指标";gWrap.querySelector(":scope > small").textContent="硬约束用于最终判定，数值变化以母体为基准。";
   $("idFoot").querySelector("span").id="diReady";pref("mode").insertAdjacentHTML("afterend",'<small id="diWays"></small>');
   pref("core").checked=false;resetTalk();
   request("/api/copilot").then(info=>{
     if(!pref("Scope"))return;scopeInfo=info;
     const sel=pref("Scope"),saved=info.personal?.saved||{};
     const provs=Object.keys(saved);
     if(provs.length){sel.innerHTML=provs.map(p=>`<option value="personal:${esc(p)}">${esc(p)} (${esc(saved[p].model||"")})</option>`).join("")}
     sel.onchange=()=>{const r=scopeInfo.personal;pref("Quota").textContent=r?.ready?((r.model||r.provider)+" · 已就绪"):"尚未配置 API Key，可在右上角 AI 助手 → API 设置填写或配置环境变量。"};
     sel.onchange();
   }).catch(()=>{});
   pref("Query").onkeydown=e=>{if(!e.isComposing&&e.key==="Enter"&&!e.shiftKey){e.preventDefault();guard(()=>ask())}};
   pref("Query").oninput=pref("limit").oninput=syncDraft;$("idLeft").onchange=$("idRight").onchange=()=>{if(!S)syncDraft()};
 }

 async function ask(){
   const query=pref("Query").value.trim();if(!sample||!marks.allow.length)throw Error("请先点选修改位置");if(!query)throw Error("请描述希望改善的性能");
   const rev=picToken,scope=pref("Scope").value;talk("user",query);pref("Ask").textContent="分析中…";pref("Query").disabled=true;
   try{
     const answer=await api("suggestGoals",{smi:sample.smi,selected:marks.allow,scope,query,history:convo.slice(-8),goals:goals()});
     if(rev!==picToken||S)return false;convo.push(query,answer.reply);talk("bot",answer.reply);pref("Query").value="";
     if(scopeInfo){scopeInfo.left=answer.left;pref("Scope").onchange()}
     if(!answer.goals.length)return false;pref("Goals").replaceChildren();answer.goals.forEach(addGoal);return true;
   }catch(e){talk("bot",e.message);throw e}finally{pref("Query").disabled=false;pref("Ask").textContent="发送 ↑";syncDraft()}
 }

 async function inspect(reset){
   const k=++picToken,term=pref("Smi").value.trim();if(!term)throw Error("请输入 CAS、EC、名称或 SMILES");
   pref("Provenance").textContent="正在解析…";
   try{
     const dark=currentTheme()==="dark",out=await api("importSeed",{smi:term,dark});if(k!==picToken||S)return;
     if(out.matches){seedSource=out.matches;dialog("选择 PubChem 结构",out.matches.map((m,i)=>`<div class="idRow">${img(m.smi)} ${btn("CID "+m.cid,"match:"+i)} <code>${esc(m.smi)}</code></div>`).join(""));pref("Provenance").textContent="此查询对应多个结构，请选择";return}
     if(/stroke:#(?:E5E5E5|CCCCCC|FFFFFF|F[0-9A-F]{5})/i.test(out.svg||"")!==dark){try{const themed=await api("inspect",{smi:out.smi,dark});if(k!==picToken||S)return;out.svg=themed.svg;out.xy=themed.xy}catch{}}
     out._dark=dark;accept(out,out.origin);
   }catch(e){if(k===picToken)pref("Provenance").textContent="未导入";throw e}
 }
 async function syncSeedTheme(){
   if(!sample||S)return;const dark=currentTheme()==="dark";if(sample._dark===dark)return drawSeed();
   const rev=picToken,smi=sample.smi;
   try{const themed=await api("inspect",{smi,dark});if(rev!==picToken||S||!sample||sample.smi!==smi)return;sample.svg=themed.svg;sample.xy=themed.xy;sample._dark=dark}catch{}
   drawSeed();
 }
 function accept(out,src){
   if(sample?.smi!==out.smi){marks.allow=[];resetTalk();zoomSeed=1}
   sample=out;seedSource=src;pref("Smi").value=src.cas||out.smi;
   pref("Provenance").innerHTML=src.cid?`<a target="_blank" rel="noopener noreferrer" href="https://pubchem.ncbi.nlm.nih.gov/compound/${Number(src.cid)}">PubChem · CID ${Number(src.cid)} ↗</a><code>${esc(out.smi)}</code>`:esc(src.source);
   $("idFormula").textContent=out.formula;drawSeed();
 }
 function drawSeed(){
   if(!sample)return;pref("Drawing").style.width=(zoomSeed*100)+"%";
   pref("Drawing").innerHTML=`<img draggable="false" alt="${esc(sample.formula)} 母体结构" src="${svgData(sample.svg)}">`+sample.xy.map(([x,y],i)=>{const on=marks.allow.includes(i),key=sample.atoms[i]+(i+1);return `<button type="button" class="idAtom ${on?"selected":""}" title="${key} · ${on?"取消选择":"选为可修改"}" aria-label="${key}" aria-pressed="${on}" style="left:${x/3.2}%;top:${y/1.8}%" data-do="atom:${i}"><span>${key}</span></button>`}).join("");
   syncDraft();
 }
 function suggest(){
   const s=sample?.smi||"",polar=goals().some(g=>/tpsa|hba|hbd|log_s|mu|binding/.test(g.field));
   const choices=(/[ONSF]|Cl|Br/.test(s)?"A":"")+(/C/.test(s)?"B":"")+"C"+(/\d/.test(s)?"DE":"E")+"F";
   q("[data-op]").forEach(i=>i.checked=choices.includes(i.dataset.op));
   if(polar){pref("groups").value="*O *N *C(N)=O *C#N";pref("frags").value="*CCO *CNC *COC *C(=O)N"}
   else if(goals().some(g=>g.field==="homo_eV"))pref("groups").value="*F *C#N *C(F)(F)F";
   pref("Reason").textContent=(polar?"优先含氧、氮片段，探索极性与配位变化。":"已按结构特征匹配操作。")+"可自行调整，效果需计算确认。";
 }

 /* ---- Active Project: Evolution Tree, Dashboard & Bottom Molecule Tray ---- */
 async function send(action,payload={}){
   const old=S,prevGen=S?.gen||0,data=await api(action,{name,rev:S?.rev,...payload});
   S=data.state;name=data.project.name;if(!config.designs.includes(name))config.designs.unshift(name);
   if(action==="create")history.replaceState(null,"","/design/?project="+encodeURIComponent(name));
   checked=new Set(S.proposal);
   if(S.gen!==prevGen){activeGroup=null;trayPage=0;trayQuery="";focus=S.gen===1?"M0":node(S.pool[0])?.parent||"M0"}
   if((action==="batch"||old?.waiting&&!S.waiting)&&!S.waiting)focus=best()[0]?.id||focus;
   render(data.project);if(S.next==="done"||S.paused||S.next==="error")auto=false;
   main().querySelector("h1").textContent="分子进化树";main().classList.remove("studio");$("idViewport").classList.remove("draft");$("idTray").hidden=false;
   dashboard();tree();detail();
   if(typeof activeTab!=="undefined"&&activeTab==="figure")window.MSFigureStudio?.activate({mode:"inverse",project:name});
   if(!old||old.gen!==S.gen||old.batch!==S.batch||old.next!==S.next)requestAnimationFrame(()=>{if(S){fit();if(zoom<.62){scale(.62);center()}}});
   if(S.next==="screen"&&!S.paused&&["screen","batch","resume"].includes(action)){clearTimeout(scheduled);scheduled=setTimeout(()=>{if(!busy&&S?.next==="screen"&&!S.paused)guard(()=>send("screen"))},240)}else if(auto)step();
 }
 function step(){clearTimeout(scheduled);if(!auto||S.paused)return;if(!["batch","evolve"].includes(S.next)){auto=false;return footer()}scheduled=setTimeout(()=>{if(!auto)return;if(busy||document.hidden||$("idDialog").open)return step();guard(()=>send(S.next,{ids:[...checked]}))},1400)}

 function dashboard(){
   const c=S.cfg,top=best(),pool=all().filter(active);
   $("idSubtitle").textContent=`第 ${S.gen} 代　·　${S.batch?"第 "+S.batch+" 批":"候选预览"}`;
   $("idActions").innerHTML=btn("组合清单","combos")+btn("候选与推荐","list","idLight")+btn("对比 "+picked.size,"compare")+btn("DFT 文件","dftFiles")+btn("导出 CSV","csv")+btn("导出树图","svg")+btn("＋ 新建设计","new");
   $("idLeft").innerHTML=heading("设计进度","G"+S.gen)+`<div class="idPad"><div class="idStats">${[["累计候选",all().length-1],[rapid()?"已预筛":"已计算",all().filter(n=>n.gen&&n.status==="accepted").length],[rapid()?"终验达标":"全部达标",rapid()?"待验":S.hits],["最高评分",fmt(top[0]?.score)]].map(([k,v])=>`<div><small>${k}</small><b>${v}</b></div>`).join("")}</div>
     <div>本代生成 ${S.pool.length} 个 · 预筛排除 ${S.filters} 个</div>${S.truncated?"<small>已达到本次枚举上限，未穷举全部组合。</small>":""}
     <progress max="${Math.max(1,S.pool.length)}" value="${S.pool.filter(i=>!['pool','waiting'].includes(node(i).status)).length}"></progress>
     <small>${c.strategy==="fast"?"预筛预算":"量化候选预算"} ${S.spent} / ${c.budget} · 最多 ${c.generations} 代</small></div>${heading("计算策略",S.full?"全量":c.external.length?"主动学习":"RDKit")}<div class="idPad">
     ${rapid()?`<b>${c.fastFields.length?"GFN2-xTB · 方向排序":"结构初筛 · 数值待验"}</b><small>${c.fastFields.length?"气相单构象，仅用于相对排序。":""}预筛不判定达标。终验时才应用量化阈值。</small>${c.deferred.length?"<small>仅终验　"+c.deferred.map(f=>esc(options.metrics[f].name)).join("、")+"</small>":""}${!S.stopped&&!S.paused&&!S.pending&&S.next!=="done"?btn("提前选择终验分子","verify"):""}`
     :c.external.length?`<small>母体另计 · Gaussian · ${esc(gaussianProtocol)}</small>`:"<small>所选目标均可本地计算，使用全部有效候选。</small>"}
     ${S.next==="batch"?`<b>本批已选 ${checked.size} / ${pool.length}</b><small>${pool.filter(n=>n.cached).length} 个可复用缓存。${S.initial>120&&c.external.length?"首次推荐 "+c.rate+"%，可改为全算。":""}</small><div class="idRow">${btn("调整名单","list:pool")}${btn("恢复推荐","reset")}</div>`:""}
     ${S.model?.method?`<div>${esc(S.model.method)} · ${S.model.samples} 个样本</div>`:""}
     ${S.model?.mae?`<small>袋外平均绝对误差　${Object.entries(S.model.mae).map(([f,v])=>esc(f)+" "+fmt(v)+" "+esc(options.metrics[f].unit)).join(" · ")}。树间标准差仅用于估计不确定性。</small>`:""}
     ${S.next==="evolve"?`<b>推荐父代</b><div class="idRow">${S.proposal.map(i=>btn(i,"focus:"+i)).join("")}</div>${btn("调整父代","list:parent")}`:""}${S.done?`<b>${esc(S.done)}</b>`:""}
     </div>${heading("性能目标",c.goals.length+" 项")}<div class="idPad">
     ${c.goals.map(g=>`<div><b>${esc(options.metrics[g.field].name)}</b> ${esc(g.ion)}<small>${esc(goalText(g))} ${esc(g.mode.startsWith("pct")?"":options.metrics[g.field].unit)} · 权重 ${g.weight}${g.hard?" · 硬约束":""}</small></div>`).join("")}
     <details><summary>编程规则</summary>${esc(strategyNames(c.mode==="order"?c.order:S.priority))}<small>${({order:"固定顺序",single:"单独执行",free:"自由组合 × "+c.depth})[c.mode]} · ${c.core?"保护环系骨架":"允许改造骨架"}</small><small>可修改位点　${(c.selected||[]).map(i=>i+1).join("、")||"旧版设置"}<br>锁定原子　${c.lock.map(i=>i+1).join("、")||"—"}</small></details></div>`;
   $("idTools").innerHTML=`<select aria-label="视图" id="idView">${opts({state:"计算状态",score:"性能评分",op:"修改策略"},view)}</select><div class="idRow">${btn("−","minus","","缩小")}${btn("+","plus","","放大")}${btn("适应","fit")}${btn("最优","best")}${btn("折叠","collapse")}</div>`;
   $("idView").onchange=e=>{view=e.target.value;tree();detail()};footer();
 }

 function footer(){
   const text=S.pending&&!S.paused&&!S.stopped?"本批预筛剩余 "+S.pending.length+" 个":S.paused?"进化已暂停":S.stopped?"进化已终止":S.done||({batch:"预览候选，确认后加入本批",wait:S.waiting+" 个分子等待量化结果",evolve:"本代评估完成，可生成下一代"})[S.next];
   let controls="";
   if(S.paused)controls=btn("恢复进化","resume","accent-btn");
   else if(S.next==="screen")controls=btn("继续预筛","screen");
   else if(S.next==="done"&&rapid()&&!S.stopped)controls=btn("查看预筛结果","list")+btn("选择 DFT 终验分子 →","verify","accent-btn");
   else if(S.next==="wait"||S.next==="error")controls=btn("刷新结果","read")+btn("前往算力页 →","compute","accent-btn");
   else if(S.next==="done")controls=btn(S.hits?"查看推荐 →":"查看接近目标的分子 →",S.hits?"list:best":"list:potential","accent-btn");
   else{
     if(!auto)controls=btn("自动迭代","auto","","自动推进至停止条件或需要确认量化计算时");
     if(S.next==="batch"&&S.initial>120&&S.cfg.external.length&&!S.full)controls+=btn("全部计算","full");
     controls+=btn(S.next==="batch"?(rapid()?"预筛所选 · ":"计算所选 · ")+checked.size:"生成下一代 · "+checked.size,"advance","accent-btn");
   }
   $("idFoot").innerHTML=`<span>${auto?"自动迭代中 · ":""}${esc(text)}</span><div class="idRow">${!S.stopped&&!S.verify&&S.next!=="done"?(S.paused?"":btn("暂停","pause"))+btn("终止","stop","danger-text"):""}${controls}</div>`;
 }

 const tone=n=>!n.gen?"#8b68da":(!visible(n)||n.status==="screened")?"#969aa2":view==="op"?palette[n.op.length>1?6:n.op.charCodeAt(0)-65]:view==="score"?(n.score==null?"#969aa2":`hsl(${Math.round(n.score*1.64)},62%,42%)`):n.hit?"#bd8b14":n.status==="accepted"?"#0a9c75":n.status==="waiting"?"#df872a":n.status==="pool"?(checked.has(n.id)?"#0a93d8":"#a4adb7"):"#df5365";

 function tree(){
   const ranked=best(),prime=ranked[0],latest=ranked.find(x=>x.gen===S.gen)||node(S.pool[0]);
   const groups={},shown=new Set(path(node(focus))),fav=new Set(prime?path(prime):[]);
   if(S.gen>1&&latest)for(const id of path(latest))shown.add(id);
   for(const n of all())if(n.parent)(groups[n.parent]??=[]).push(n);
   const CW=162,CH=134,SX=182,SY=198,cards=[],edges=[],ports=[],opTone=k=>k==="X"?"#0d9488":k==="G"?"#6366f1":palette[(k.charCodeAt(0)-65)%palette.length]||"#0d9488";
   groupCatalog=[];let leaf=0,depth=0;
   const layoutNode=(n,level,par)=>{
     const box={n,level,y:level*SY+22};depth=Math.max(level,depth);if(par)edges.push([par,box]);cards.push(box);
     const kids=groups[n.id]||[],rows=[],bins={},fullBins={};
     for(const child of kids){
       const key=S.gen>1&&n.gen>0?"G":child.op.length>1?"X":child.op;(fullBins[key]??=[]).push(child);
       if(kids.length<=4||shown.has(child.id)||fav.has(child.id)||(child.gen===S.gen&&S.next==="evolve"&&checked.has(child.id)))rows.push(child);else (bins[key]??=[]).push(child);
     }
     for(const [k,items] of Object.entries(bins)){const id=n.id+"-"+k,fullList=(fullBins[k]||items).slice().sort(rankSort);groupCatalog.push({id,parentId:n.id,group:k,label:groupLabel(k),items:fullList});rows.push({id,group:k,items:fullList,hiddenCount:items.length})}
     if(rows.length){const sub=rows.map(item=>layoutNode(item,level+1,box));box.x=(sub[0].x+sub.at(-1).x)/2}else box.x=22+leaf++*SX;
     return box;
   };
   layoutNode(node("M0"),0);if(activeGroup&&!groupCatalog.some(g=>g.id===activeGroup)){activeGroup=null;trayPage=0}
   treeW=Math.max(240,leaf*SX+22);treeH=depth*SY+CH+42;
   const edgePaths=edges.map(([a,b])=>{const x=a.x+CW/2,y=a.y+CH+2,X=b.x+CW/2,Y=b.y-2,dy=Y-y,act=shown.has(b.n.id)||b.n.id===activeGroup||fav.has(b.n.id);ports.push({x,y:y-2,act},{x:X,y:Y+2,act});return `<path class="${act?"idEdgeActive":"idEdgeBase"}" d="M${x} ${y} C${x} ${y+dy*.52} ${X} ${Y-dy*.48} ${X} ${Y}"/>`}).join("");
   const seenPort=new Map();for(const p of ports){const k=p.x+","+p.y;seenPort.set(k,(seenPort.get(k)||false)||p.act)}
   const portSvg=[...seenPort.entries()].map(([k,act])=>{const [px,py]=k.split(",");return `<circle class="idPort ${act?"active":""}" cx="${px}" cy="${py}" r="${act?3.8:3}"/>`}).join("");
   const t=$("idTree");t.style.width=treeW+"px";t.style.height=treeH+"px";
   t.innerHTML=`<svg id="idLines" width="${treeW}" height="${treeH}">${edgePaths}${portSvg}</svg>`+cards.map(({n,x,y})=>{
     const pos=`left:${x}px;top:${y}px`;
     if(n.group){
       const count=n.items.length,isOpen=activeGroup===n.id,topItem=n.items.find(it=>it.score!=null),hits=n.items.filter(it=>it.hit).length;
       const metaText=isOpen?"● 下方展示中":hits?`★ ${hits} 达标`:topItem?`最高 ${fmt(topItem.score)}`:"点击下方展开",opTag=n.group==="X"?"组合":n.group==="G"?"全组":n.group;
       return `<div class="idBranch ${isOpen?"active":""} ${count<=1?"is-single":""}" data-branch="${esc(n.id)}" style="${pos};--op-tone:${opTone(n.group)}"><button type="button" data-do="expand:${esc(n.id)}" aria-pressed="${isOpen}"><div class="idDeckTop"><span class="idDeckOp">${esc(opTag)}</span><span class="idDeckChevron">${isOpen?"●":"▾"}</span></div><div class="idDeckMid"><span class="idDeckCount">${count}</span><span class="idDeckUnit">个分子</span></div><div class="idDeckTitle">${esc(groupLabel(n.group))}</div><div class="idDeckFoot"><span class="idDeckMeta">${esc(metaText)}</span></div></button></div>`;
     }
     const isParent=!n.gen,isHit=!!(n.hit&&n.gen),scoreVal=n.score??n.pred?.score,scorePct=scoreVal!=null?Math.max(6,Math.min(100,scoreVal)):0;
     const badgeCls=isParent?"parent":isHit?"hit":n.status==="accepted"?"accepted":n.status==="waiting"?"waiting":"";
     return `<button type="button" class="idNode ${focus===n.id?"selected":""} ${isParent?"is-parent":""} ${isHit?"is-hit":""}" data-key="${n.id}" data-do="focus:${n.id}" style="${pos};--tone:${tone(n)}"><div class="idNodeTop"><span class="idNodeId">${esc(n.id)}</span><span class="idNodeBadge ${badgeCls}">${esc(isParent?"母体":"G"+n.gen+"·"+n.op+(isHit?" ★":""))}</span></div><div class="idNodeArt">${img(n.smi)}</div><div class="idNodeFoot"><span class="idNodeStat"><i class="idStatDot"></i>${esc(statusOf(n))}</span><span class="idNodeScore">${n.pred&&n.score==null?"≈":""}${fmt(scoreVal)}</span></div>${scorePct?`<div class="idScoreBar"><i style="width:${scorePct.toFixed(0)}%"></i></div>`:""}</button>`;
   }).join("");
   $("idLegend").innerHTML=view==="state"?'<span>● 母体</span><span>● 推荐</span><span>● 待算</span><span>● 已算</span><span>★ 达标</span>':view==="op"?Object.keys(options.ops).concat("组合").map((k,i)=>`<span style="color:${palette[i]}">● ${k}</span>`).join(""):"<small>评分从低到高　<span class='idScale'></span>　灰色为未评分</small>";
   scale(zoom);
 }
 function scale(z){zoom=Math.min(1.7,Math.max(.12,z));$("idTree").style.transform="scale("+zoom+")";$("idBounds").style.width=treeW*zoom+"px";$("idBounds").style.height=treeH*zoom+"px"}
 function fit(force=true){if(!S||!$("idViewport").clientWidth)return;if(force)scale(Math.min(1,($("idViewport").clientWidth-10)/treeW,($("idViewport").clientHeight-10)/treeH));center()}
 function center(){const b=main().querySelector('[data-key="'+focus+'"]'),vp=$("idViewport");if(!b)return;vp.scrollLeft=(b.offsetLeft+81)*zoom-vp.clientWidth/2;vp.scrollTop=(b.offsetTop+67)*zoom-vp.clientHeight/2}

 function detail(){
   if(!S)return;const tray=$("idTray");tray.hidden=false;
   const curGroup=activeGroup?groupCatalog.find(g=>g.id===activeGroup):null,rawList=curGroup?curGroup.items:all().filter(x=>x.gen).sort(rankSort),term=trayQuery.trim().toLowerCase();
   const filtered=term?rawList.filter(x=>(x.id+" "+x.smi+" "+x.op+" "+strategyNames(x.op)+" "+statusOf(x)).toLowerCase().includes(term)):rawList;
   const totalPages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE));trayPage=Math.max(0,Math.min(totalPages-1,trayPage));
   const slice=filtered.slice(trayPage*PAGE_SIZE,(trayPage+1)*PAGE_SIZE);
   const trayTitle=curGroup?`${curGroup.label} · 片段分组分子`:"进化树候选分子";
   const traySub=curGroup?`来自 ${curGroup.parentId} · 共 ${rawList.length} 个分子${term?" · 匹配 "+filtered.length+" 个":""}`:`共 ${rawList.length} 个衍生分子 · 点选上方树分组或下方标签筛选`;
   const groupTabs=`<div class="idTrayTabs" role="tablist" aria-label="分子分组切换"><button type="button" class="idTrayTab ${!curGroup?"active":""}" data-do="trayGroup:all">全部衍生 (${all().length-1})</button>${groupCatalog.map(g=>`<button type="button" class="idTrayTab ${curGroup?.id===g.id?"active":""}" data-do="trayGroup:${esc(g.id)}">${esc(g.label)} (${g.items.length})</button>`).join("")}</div>`;
   const cardsHtml=slice.length?`<div class="spout-mol-strip idTrayGrid">${slice.map(m=>`<div class="mol-card idTrayCard ${focus===m.id?"selected":""}" role="button" tabindex="0" data-do="pickMol:${m.id}" data-mol-id="${m.id}"><div class="mol-card-top"><div class="idCardIdWrap">${canPickNode(m)?`<input type="checkbox" data-tray-pick="${m.id}" aria-label="选择 ${m.id}" ${checked.has(m.id)?"checked":""} ${m.cached&&active(m)?"disabled":""}>`:""}<span class="mol-id">${esc(m.id)}</span><span class="idOpTag">G${m.gen} · ${esc(m.op)}</span></div><span class="status-badge ${statusClass(m)}">${esc(statusOf(m))}</span></div><div class="mol-art">${img(m.smi)}</div><div class="mol-smi" title="${esc(m.smi)}">${esc(m.smi)}</div><div class="mol-metrics-line">${cardMetricsHtml(m)}</div></div>`).join("")}</div>`:`<div class="idTrayEmpty">当前条件下暂无匹配的分子。</div>`;
   const n=node(focus)||node("M0"),r=node("M0"),p=node(n.parent)||r;
   const detailHtml=`<div class="idTrayDetail" id="idDetailPane"><div class="idDetailHead"><div class="idRow"><h3>${esc(n.id)} · ${esc(statusOf(n))}</h3><span class="idPill">${n.gen?"第 "+n.gen+" 代 · "+esc(n.op):"初始母体"}</span><span class="idScoreChip">${rapid()?"趋势评分":"综合评分"} <b>${fmt(n.score)}</b>${n.pred?" · 预测 "+fmt(n.pred.score):""}</span></div>
     <div class="idRow">${btn(picked.has(n.id)?"移出对比":"加入对比","mark","idLight")}${btn("继续优化","fork")}${n.gen&&!S.stopped&&!S.waiting&&!S.verify&&!S.pending?btn(n.skip?"恢复分支":"排除分支","skip"):""}${options.fast.qet?btn("QET 电荷分析","qet","idLight","当前分子与对比栏中的分子"):""}${options.fast.uma==="ready"?btn("UMA 构象复筛","uma","idLight","Meta UMA-S-1.2.1 OMol 构象相对能量与几何复筛"):""}${S.cfg.external.length?btn("DFT 文件","dftFiles:"+n.id,"idLight","下载该分子的 Gaussian .gjf/.log/.chk/.fchk 归档"):""}${btn("在树中定位","locate:"+n.id)}</div></div>
     <div class="idDetailBody"><div class="idDetailVisual"><div class="idMol">${img(n.smi)}</div><code class="idSmiCode">${esc(n.smi)}</code><div class="idRow idLineage">${path(n).map(i=>btn(i,"focus:"+i,i===n.id?"idLight":"")).join('<span class="idArrowSep">→</span>')}</div>${n.note?"<small>"+esc(n.note)+"</small>":""}</div>
     <div class="idDetailData">${n.fast&&Object.keys(n.fast).length?`<details open class="idDetailBlock"><summary>xTB 单点 · 预筛</summary><small>${Object.entries(n.fast).map(([k,v])=>esc(options.metrics[k].name)+" "+fmt(v)+" "+esc(options.metrics[k].unit)).join("　")}</small></details>`:""}
       <div class="idTableWrap"><table><thead><tr><th>指标</th><th>当前</th><th>Δ 父代</th><th>Δ 母体</th></tr></thead><tbody>${S.cfg.rules.map(o=>{const f=o.field,v=n.values[f],est=rapid()?null:n.pred?.values[f],val=v??est;return `<tr title="${esc(n.sources?.[f]||o.name)}"><td>${esc(f)}<small>${esc(o.unit)}</small></td><td>${v==null&&est!=null?"≈":""}${fmt(val)}${n.flags?.[f]&&!(rapid()&&o.source==="external")?" ✓":""}</td><td>${fmt(val-p.values[f])}</td><td>${fmt(val-r.values[f])}</td></tr>`}).join("")}</tbody></table></div>
       <small>${rapid()?"量化表只显示已有 DFT 缓存，空值等待终验。":"≈ 为模型预测，✓ 为单项达标。计算值不代表实验结果。"}</small>${n.pred?"<small>树间标准差 "+Object.entries(n.pred.sd).map(([k,v])=>esc(k)+" "+fmt(v)).join(" · ")+"</small>":""}
       <div class="idPathsWrap">${n.paths.map(([id,k,ds],i)=>`<details ${i===0?"open":""}><summary>${esc(id)} · ${esc(k)} (${esc(strategyNames(k))})</summary><small>${ds.map(esc).join("<br>")}</small></details>`).join("")}${n.more?"<small>仅显示前 32 条路径</small>":""}</div></div></div></div>`;
   tray.innerHTML=`<div class="tray-head idTrayHead"><div class="idTrayTitleBlock"><h2>${esc(trayTitle)}</h2><span class="tray-sub">${esc(traySub)}</span></div><div class="idTrayControls"><input type="search" id="idTraySearch" class="idTraySearch" value="${esc(trayQuery)}" placeholder="筛选编号、操作或 SMILES…" aria-label="筛选分组分子"><div class="idPager"><button type="button" data-do="trayPrev" ${trayPage<=0?"disabled":""}>上一页</button><span id="idTrayPageInfo">${trayPage+1} / ${totalPages}</span><button type="button" data-do="trayNext" ${trayPage>=totalPages-1?"disabled":""}>下一页</button></div>${curGroup?btn("显示全部","trayGroup:all"):""}${btn("完整列表 →","list","idLight")}</div></div>${groupTabs}${cardsHtml}${detailHtml}`;
   const searchEl=$("idTraySearch");
   if(searchEl)searchEl.oninput=e=>{trayQuery=e.target.value;trayPage=0;const pos=searchEl.selectionStart;detail();const next=$("idTraySearch");if(next){next.focus();try{next.setSelectionRange(pos,pos)}catch{}}};
   q("[data-tray-pick]",tray).forEach(cb=>cb.onchange=e=>{e.stopPropagation();cb.checked?checked.add(cb.dataset.trayPick):checked.delete(cb.dataset.trayPick);dashboard();tree();detail()});
   q(".idTrayCard",tray).forEach(card=>card.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();card.click()}});
   highlightChanged(n,()=>focus===n.id?tray.querySelector("#idDetailPane .idMol img"):null);
 }

 /* ---- Dialogs, Candidate Listing, DFT Files & Exports ---- */
 function dialog(title,html){const d=$("idDialog");d.innerHTML=`<div class="idRow idSpread"><h2>${title}</h2>${btn("关闭","close")}</div>`+html;if(!d.open)d.showModal()}
 function listing(filter="all"){listPage=0;dialog("候选与推荐",`<div class="idRow"><select id="diFilter">${opts({all:"全部候选",best:"已达标",potential:"潜力候选",pred:"模型预测 · 待验证",pool:"本代可计算",parent:"本代可选父代",skip:"已排除"},filter)}</select><input type="search" id="diQuery" placeholder="编号、操作或 SMILES"><span id="diCount"></span></div><div id="diTable"></div><div class="idRow idSpread">${btn("上一页","prev")}<span id="diPage"></span>${btn("下一页","next")}</div>`);pref("Filter").onchange=pref("Query").oninput=()=>{listPage=0;table()};table()}
 function table(){
   const filter=pref("Filter").value,text=pref("Query").value.trim().toLowerCase();
   const list=all().filter(n=>n.gen&&({all:true,best:n.hit&&visible(n),potential:!n.hit&&n.eligible&&visible(n),pred:n.pred&&visible(n),pool:active(n),parent:n.gen===S.gen&&n.status==="accepted"&&visible(n),skip:!visible(n)})[filter]&&(n.id+" "+n.smi+" "+n.op+" "+strategyNames(n.op)).toLowerCase().includes(text)).sort((a,b)=>+!!b.hit-+!!a.hit||(b.score??b.pred?.score??-1)-(a.score??a.pred?.score??-1));
   const total=Math.max(1,Math.ceil(list.length/12));listPage=Math.max(0,Math.min(total-1,listPage));
   pref("Count").textContent=`${list.length} 个 · 已选 ${checked.size}`;pref("Page").textContent=`${listPage+1} / ${total}`;
   pref("Table").innerHTML=list.length?`<table><thead><tr><th>选择</th><th>分子</th><th>结构</th><th>修改</th><th>状态</th><th>评分</th></tr></thead><tbody>${list.slice(12*listPage,12*(listPage+1)).map(n=>`<tr><td>${canPickNode(n)?`<input type="checkbox" data-candidate="${n.id}" aria-label="${n.id}" ${checked.has(n.id)?"checked":""} ${n.cached&&active(n)?"disabled":""}>`:""}</td><td>${btn(n.id,"focus:"+n.id,"idLight")}</td><td>${img(n.smi)}</td><td>${n.op}</td><td>${statusOf(n)}</td><td>${n.pred?"≈":""}${fmt(n.score??n.pred?.score)}</td></tr>`).join("")}</tbody></table>`:"<p>暂无符合条件的分子。</p>";
   q("[data-candidate]").forEach(b=>b.onchange=()=>{b.checked?checked.add(b.dataset.candidate):checked.delete(b.dataset.candidate);pref("Count").textContent=`${list.length} 个 · 已选 ${checked.size}`;dashboard();tree();detail()});
 }
 function download(blob,suffix){const link=document.createElement("a");link.download=name+suffix;link.href=URL.createObjectURL(blob);link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000)}
 function csv(){
   const fields=S.cfg.rules.map(o=>o.field),rows=[["id","parent","generation","batch","SMILES","edits","status","score","hit","paths",...fields,...fields.map(k=>(rapid()?"trend_predicted_":"predicted_")+k),"screen_score","screen_method",...options.fast.fields.map(f=>"xtb_"+f)]];
   for(const n of all())rows.push([n.id,n.parent,n.gen,n.batch,n.smi,n.op,statusOf(n),rapid()?"":n.score,rapid()?"":n.hit,JSON.stringify(n.paths),...fields.map(f=>n.values[f]),...fields.map(f=>n.pred?.values[f]),n.preScore,n.fast&&Object.keys(n.fast).length?S.cfg.profile:"",...options.fast.fields.map(f=>n.fast?.[f])]);
   const encode=x=>'"'+String(x??"").replace(/"/g,'""')+'"';
   download(new Blob(["\ufeff"+rows.map(r=>r.map(encode).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}),"-分子.csv");
 }

 async function openDftFiles(molId=""){
   if(!S||!name)return;let scopeMol=molId||"",offset=0;
   const fmtBytes=n=>n<1024?n+" B":n<1048576?Math.ceil(n/1024)+" KB":(n/1048576).toFixed(1)+" MB";
   const dftUrl=(ep,extra="")=>ep+"?name="+encodeURIComponent(name)+extra;
   dialog("Gaussian DFT 计算文件",`<div class="idDftPrefs"><label class="idCheck"><input type="checkbox" id="diDftKeep">保留新任务生成的 .chk 和 .fchk 检查点文件</label><button type="button" id="diDftSavePref" class="idLight">保存偏好</button><span id="diDftPrefMsg"></span></div>
   <small>下载本项目已返回任务的 Gaussian 原始输入（.gjf）、输出日志（.log）及检查点文件。缓存复用的分子无新任务归档。</small>
   <div class="idRow idSpread" style="margin:10px 0 8px"><div class="idRow" id="diDftScopeRow"></div><div class="idRow"><a id="diDftPackAll" class="accent-btn idDftLinkBtn" download>打包下载全部 (.zip)</a><button type="button" id="diDftRefresh">刷新</button></div></div>
   <div id="diDftList"><p>正在读取归档…</p></div><div class="idRow idSpread" style="margin-top:8px"><button type="button" id="diDftPrev" disabled>上一页</button><span id="diDftPage"></span><button type="button" id="diDftNext" disabled>下一页</button></div>`);
   const loadPrefs=async()=>{try{const s=await request("/api/dft_settings");if($("diDftKeep"))$("diDftKeep").checked=!!s.checkpoints}catch{}};
   $("diDftSavePref").onclick=async()=>{const cb=$("diDftKeep"),m=$("diDftPrefMsg");try{await request("/api/dft_settings",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({checkpoints:!!cb.checked})});if(m)m.textContent=L("已保存归档偏好。")}catch(e){if(m)m.textContent=e.message||String(e)}};
   const renderScope=()=>{
     const row=$("diDftScopeRow");if(!row)return;
     row.innerHTML=`<button type="button" class="${!scopeMol?"accent-btn":""}" id="diDftAllBtn">${L("本项目全部")}</button>`+(molId?`<button type="button" class="${scopeMol?"accent-btn":""}" id="diDftMolBtn">${L("仅当前分子")} (${esc(molId)})</button>`:"");
     $("diDftAllBtn").onclick=()=>{scopeMol="";offset=0;renderScope();loadPage()};
     if($("diDftMolBtn"))$("diDftMolBtn").onclick=()=>{scopeMol=molId;offset=0;renderScope();loadPage()};
     if($("diDftPackAll"))$("diDftPackAll").href=dftUrl("/api/dft_zip","&all=1"+(scopeMol?"&mol="+encodeURIComponent(scopeMol):""));
   };
   const loadPage=async()=>{
     const box=$("diDftList");if(!box)return;box.innerHTML=`<p>${L("正在读取归档…")}</p>`;
     try{
       const res=await request(dftUrl("/api/dft_files",(scopeMol?"&mol="+encodeURIComponent(scopeMol):"")+"&offset="+offset)),items=res.items||[];
       if($("diDftPackAll"))$("diDftPackAll").hidden=!items.some(v=>v.size>0);
       box.innerHTML=items.length?`<div class="idDftList">${items.map(v=>{
         const zipUrl=dftUrl("/api/dft_zip","&task="+encodeURIComponent(v.task));
         const zipBtn=v.size?`<a class="idDftZipBtn" href="${zipUrl}" download>ZIP · ${fmtBytes(v.size)}</a>`:`<span class="muted-note">${v.failed?L("归档失败"):L("无归档")}</span>`;
         const ckpts=(v.checkpoints||[]).map(f=>{const [step,base]=f.name.split("/");return `<a class="idDftCkpt" href="${zipUrl}&file=${encodeURIComponent(f.name)}" download>${esc(base)} · #${esc(step)} (${fmtBytes(f.size)})</a>`}).join("");
         return `<div class="idDftRow"><div class="idRow idSpread"><b>${esc(v.mol)} · ${esc(L(options.metrics[v.field]?.name||v.field||"DFT"))}</b>${zipBtn}</div>${ckpts?`<div class="idDftCkpts">${ckpts}</div>`:(v.size?`<small>${L("ZIP 内含 job.gjf 与 job.log；本次未保存检查点文件。")}</small>`:"")}</div>`;
       }).join("")}</div>`:`<p class="muted-note">${L("当前范围尚无已返回的 Gaussian DFT 计算任务归档。")}</p>`;
       $("diDftPrev").disabled=offset<=0;$("diDftNext").disabled=!res.more;$("diDftPage").textContent=items.length?`${offset+1}–${offset+items.length}`:"";
     }catch(e){box.innerHTML=`<p class="error-msg">${esc(e.message||String(e))}</p>`}
   };
   $("diDftPrev").onclick=()=>{offset=Math.max(0,offset-25);loadPage()};$("diDftNext").onclick=()=>{offset+=25;loadPage()};$("diDftRefresh").onclick=loadPage;
   renderScope();await Promise.all([loadPrefs(),loadPage()]);
 }

 async function svg(){
   const linesSvg=$("idLines").innerHTML.replace(/class="idEdgeActive"/g,'fill="none" stroke="#0d9488" stroke-width="2.35" stroke-linecap="round"').replace(/class="idEdgeBase"/g,'fill="none" stroke="#b6c2cc" stroke-width="1.5" stroke-linecap="round"').replace(/class="idPort active"/g,'fill="#0d9488" stroke="#ffffff" stroke-width="1.8"').replace(/class="idPort "/g,'fill="#ffffff" stroke="#b6c2cc" stroke-width="1.5"');
   const parts=[`<svg xmlns="http://www.w3.org/2000/svg" width="${treeW}" height="${treeH}"><rect width="100%" height="100%" fill="#f5f5f7"/>${linesSvg}`];
   for(const card of q(".idNode,.idBranch",$("idTree"))){
     const n=node(card.dataset.key);parts.push(`<g transform="translate(${card.offsetLeft} ${card.offsetTop})" font-size="12" font-family="system-ui,sans-serif" fill="#1d1d1f">`);
     if(n){
       const res=await fetch("/api/structure?theme=light&smiles="+encodeURIComponent(n.smi));if(!res.ok)throw Error("无法导出结构，请稍后重试");
       parts.push(`<rect width="162" height="134" rx="16" fill="#ffffff" stroke="${focus===n.id?"#0d9488":"#d5dbe1"}" stroke-width="${focus===n.id?"2":"1"}"/><rect x="10" y="28" width="142" height="72" rx="10" fill="#fafafc" stroke="#eceef2"/><text x="12" y="20" font-weight="700" font-size="12">${esc(n.id)}</text><text x="150" y="20" text-anchor="end" font-size="10.5" fill="${tone(n)}">${esc(n.gen?("G"+n.gen+"·"+n.op+(n.hit?" ★":"")):L("母体"))}</text><image x="14" y="31" width="134" height="66" href="${svgData(await res.text())}"/><text x="12" y="120" font-size="11" fill="#58585e">${esc(statusOf(n))}</text><text x="150" y="120" text-anchor="end" font-weight="600" font-size="11">${fmt(n.score??n.pred?.score)}</text>`);
     }else{
       parts.push(`<rect x="6" y="6" width="150" height="132" rx="15" fill="#f2f4f7" stroke="#dcdfe4"/><rect width="162" height="134" rx="16" fill="#ffffff" stroke="${card.classList.contains("active")?"#0d9488":"#cfd6dd"}" stroke-width="${card.classList.contains("active")?"2":"1"}"/><text x="14" y="58" font-size="24" font-weight="700" fill="#1d1d1f">${esc(card.querySelector(".idDeckCount")?.textContent||"")}</text><text x="14" y="84" font-size="12.5" font-weight="600" fill="#1d1d1f">${esc(card.querySelector(".idDeckTitle")?.textContent||"")}</text><text x="14" y="116" font-size="10.5" fill="#6e6e75">${esc(card.querySelector(".idDeckMeta")?.textContent||"")}</text>`);
     }
     parts.push("</g>");
   }
   download(new Blob([...parts,"</svg>"],{type:"image/svg+xml"}),"-进化树.svg");
 }

 async function action(a,args,b){
   const [id]=args;
   switch(a){
     case "screen":return send("screen");
     case "verify":{
       clearAuto();const ranks=best(),limit=Math.min(S.cfg.budget,S.cfg.target||10),chosen=[...picked].filter(i=>node(i)?.gen&&visible(node(i)));
       let defaults=chosen.length?chosen:ranks.filter(n=>n.eligible).slice(0,limit).map(n=>n.id);if(!chosen.length&&!S.cfg.previewGoals.length)defaults=[];
       dialog("选择 DFT 终验分子",`<p>终验包含母体，优先复用 DFT 缓存。确认后停止本项目进化，缺少的结果仍需在算力页提交。</p><p>${chosen.length?"已填入对比栏中的候选。":S.cfg.previewGoals.length?"已按预筛趋势填入候选。":"本组目标需 DFT，请按结构选择。"} 可编辑编号，或先将分子加入对比。</p><textarea id="diFinal" rows="3" style="width:100%" placeholder="M0001 M0002">${defaults.join(" ")}</textarea><div class="idRow">${btn("填入全部已预筛","fill")}${btn("确认名单并结束进化","confirmFinal","accent-btn")}</div><div id="diVerifyError" role="alert"></div><table><tr><th>编号</th><th>结构</th><th>趋势分</th><th>DFT 缓存</th></tr>${ranks.slice(0,30).map(n=>`<tr><td>${btn(n.id,"toggleFinal:"+n.id)}</td><td>${img(n.smi)}</td><td>${S.cfg.previewGoals.length?fmt(n.score):"—"}</td><td>${n.cached?"有":"待算"}</td></tr>`).join("")}</table>`);return;
     }
     case "fill":pref("Final").value=best().map(n=>n.id).join(" ");return;
     case "toggleFinal":{const ids=new Set(pref("Final").value.split(/[，,、\s]+/).filter(Boolean));ids.has(id)?ids.delete(id):ids.add(id);pref("Final").value=[...ids].join(" ");return}
     case "confirmFinal":{try{await send("verify",{ids:pref("Final").value.split(/[，,、\s]+/).filter(Boolean)});$("idDialog").close()}catch(e){pref("VerifyError").textContent=e.message}return}
     case "uma":{
       const nid=focus,nd=node(nid);if(!nd)return;
       dialog("UMA 构象复筛",`<p>${L("正在本机运行 Meta UMA-S-1.2.1 (OMol) 构象能量评估（首次加载模型约需 15–25 秒）…")}</p>`);
       try{
         const rows=(await api("uma",{name,ids:[nid]})).rows||[];
         dialog("UMA · 构象能量复筛",`<p>Meta UMA-S-1.2.1 · OMol · ETKDGv3 + MMFF/UFF。${L("仅比较此分子内不同构象的相对能量，不写入 DFT 数据库。")}</p><div style="margin-bottom:8px"><b>${esc(nid)}</b> <code>${esc(nd.smi)}</code></div><table><thead><tr><th>${L("构象")}</th><th>${L("相对能量")} ΔE (kcal/mol)</th><th>${L("最大残余力")} (eV/Å)</th><th>${L("三维坐标")}</th></tr></thead><tbody>${rows.map((r,idx)=>`<tr><td>#${r.id}</td><td><b>${fmt(r.delta)}</b></td><td>${fmt(r.maxForce)}</td><td><button type="button" class="idLight" data-uma-xyz="${idx}">${L("下载 .xyz")}</button></td></tr>`).join("")}</tbody></table>`);
         q("[data-uma-xyz]",$("idDialog")).forEach(el=>el.onclick=()=>{const r=rows[+el.dataset.umaXyz];if(r?.xyz)download(new Blob([r.xyz],{type:"chemical/x-xyz;charset=utf-8"}),`-${nid}-uma-conf${r.id}.xyz`)});
       }catch(e){$("idDialog").close();throw e}return;
     }
     case "qet":{
       clearAuto();const ids=[...new Set([focus,...picked])];
       dialog("QET 电荷分析","<p>正在本机加载模型与计算 "+ids.length+" 个分子，首次运行可能需要约一分钟。</p>");
       try{
         const out=await api("qet",{name,ids});if(!$("idDialog").open)return;
         dialog("QET · 原子部分电荷",`<p>MatPES-PBE · 实验性分析。按输入结构顺序列出原子，氢已补全。仅供比较，不计入评分或 DFT 数据库。</p>${ids.map(i=>{const r=out.rows[i];return r?`<h3>${i}　总电荷 ${r.net} e</h3><code>${esc(node(i).smi)}</code><div class="idRow" style="flex-wrap:wrap">${r.charges.map((v,j)=>`<span class="idPill">${esc(r.symbols[j])}${j+1}　${fmt(v)} e</span>`).join("")}</div>`:"<p>"+i+" · 结构不支持</p>"}).join("")}`);
       }catch(e){$("idDialog").close();throw e}return;
     }
     case "projects":return toggleProjectPopover(true);
     case "draw":return refDraw({oninput(){pref("Smi").value=this.value;pref("Smi").oninput();inspect(true).catch(error)}});
     case "pick":case "fragPick":{const t=a==="pick"?pref("Smi"):pref("from");return refPick({value:"",oninput(){t.value=this.value;t.oninput();if(a==="pick")inspect(true).catch(error)}})}
     case "fragments":{const data=await api("fragments",{smi:pref("from").value});if(!data.fragments.length)throw Error("未找到可用的单连接点 BRICS 片段");pref("frags").value=[...new Set([...pref("frags").value.split(/\s+/),...data.fragments])].join(" ");return}
     case "combos":return combinations();
     case "inspect":return inspect(true);
     case "example":pref("Smi").value="67-68-5";pref("Smi").oninput();return inspect(true);
     case "match":{const row=seedSource[+id];$("idDialog").close();const dark=currentTheme()==="dark",rev=++picToken,out=await api("inspect",{smi:row.smi,dark});out._dark=dark;if(picToken===rev)accept(out,row);return}
     case "inSeed":case "outSeed":zoomSeed=Math.min(4,Math.max(1,zoomSeed+(a==="inSeed"?.5:-.5)));return drawSeed();
     case "atom":{const i=+id;marks.allow=marks.allow.includes(i)?marks.allow.filter(j=>j!==i):[...marks.allow,i];drawSeed();main().querySelector('[data-do="atom:'+id+'"]').focus({preventScroll:true});return}
     case "selectAll":if(sample)marks.allow=sample.atoms.map((_,i)=>i);return drawSeed();
     case "clear":marks.allow=[];return drawSeed();
     case "idea":pref("Query").value=L(["提高水溶性，分子量不超过 200。","增强 Zn²⁺ 配位能力，兼顾水溶性。","增大 HOMO–LUMO 能隙，尽量降低 HOMO。"][id]);pref("Query").focus();syncDraft();return;
     case "ask":return ask();
     case "suggest":return suggest();
     case "goal":if(q(".idGoal").length<10)addGoal();syncDraft();return;
     case "remove":b.closest(".idGoal").remove();hint();syncDraft();return;
     case "create":if(!sample||!marks.allow.length)throw Error("请先导入母体并选择修改位置");if(pref("Query").value.trim()&&!await ask())return;return send("create",{smi:sample.smi,cfg:settings(),name:pref("Name").value.trim()});
     case "new":return location.assign("/design/");
     case "advance":clearAuto();if(S.next==="batch"||S.next==="evolve")return send(S.next,{ids:[...checked]});return;
     case "auto":auto=true;footer();step();return;
     case "full":if(confirm(L("将本代全部有效候选加入计算，并为后续代使用全算策略。量化任务仍需在算力页确认。")))await send("batch",{full:true});return;
     case "compute":return switchTab("compute");
     case "stop":if(!confirm(L("终止后本项目不再进化。已提交任务请在算力页单独取消。")))return;
     case "pause":case "resume":case "read":clearAuto();return send(a);
     case "skip":return send("skip",{id:focus});
     case "reset":checked=new Set(S.proposal);dashboard();tree();detail();return;
     case "minus":scale(zoom*.8);return center();
     case "plus":scale(zoom*1.25);return center();
     case "fit":return fit();
     case "collapse":activeGroup=null;trayPage=0;trayQuery="";tree();detail();return fit();
     case "expand":activeGroup=activeGroup===id?null:id;trayPage=0;trayQuery="";tree();detail();if(activeGroup)$("idTray")?.scrollIntoView({behavior:"smooth",block:"nearest"});return;
     case "trayGroup":activeGroup=id==="all"?null:id;trayPage=0;trayQuery="";tree();detail();return;
     case "trayPrev":if(trayPage>0){trayPage--;detail()}return;
     case "trayNext":trayPage++;detail();return;
     case "pickMol":focus=id||focus;tree();detail();return;
     case "locate":focus=id||focus;tree();center();$("idScene")?.scrollIntoView({behavior:"smooth",block:"nearest"});return;
     case "focus":case "best":$("idDialog").close();focus=id||best()[0]?.id||"M0";tree();detail();return center();
     case "fork":{const n=node(focus),cfg=S.cfg;clearAuto();++serial;history.replaceState(null,"","/design/");picked.clear();activeGroup=null;trayPage=0;trayQuery="";focus="M0";await draft(n.smi,cfg);return}
     case "list":return listing(id);
     case "next":listPage++;return table();
     case "prev":listPage--;return table();
     case "mark":picked.has(focus)?picked.delete(focus):picked.add(focus);detail();return dashboard();
     case "compare":{const rows=[...new Set(["M0",...picked])].map(node);return dialog("分子对比",`<p>在分子详情中选择「加入对比」，表中只列已获得的指标值。</p><table><thead><tr><th>分子</th>${rows.map(n=>`<th>${n.id}${img(n.smi)}</th>`).join("")}</tr></thead><tbody>${[...S.cfg.rules,...(S.cfg.fastFields||[]).map(f=>({...options.metrics[f],name:"xTB · "+options.metrics[f].name,quick:true})),{name:rapid()?"趋势分":"评分",field:"score"}].map(r=>`<tr><td>${esc(r.name)} ${esc(r.unit)}</td>${rows.map(n=>`<td>${fmt(r.field==="score"?n.score:r.quick?n.fast?.[r.field]:n.values[r.field])}</td>`).join("")}</tr>`).join("")}</tbody></table>`)}
     case "csv":return csv();
     case "svg":return svg();
     case "dftFiles":return openDftFiles(id||"");
   }
 }

 function figureData(){
   if(!S||!name)return null;const metrics=[],seen=new Set(),pushM=(key,label,unit,extra={})=>{if(!key||seen.has(key))return;seen.add(key);metrics.push({key,label:label||key,unit:unit||"",...extra})};
   for(const r of (S.cfg?.rules||[])){const m=options?.metrics?.[r.field]||{};pushM(r.field,r.name||m.name||r.field,r.unit||m.unit||"",{min:r.min??null,max:r.max??null})}
   for(const f of (S.cfg?.fastFields||[])){const m=options?.metrics?.[f]||{};pushM("xtb_"+f,"xTB · "+(m.name||f),m.unit||"")}
   pushM("score",rapid()?"趋势分":"综合评分","");
   const items=all().filter(visible).map(n=>{const vals={};for(const [k,v] of Object.entries(n.values||{}))if(Number.isFinite(v))vals[k]=v;for(const [k,v] of Object.entries(n.fast||{}))if(Number.isFinite(v))vals["xtb_"+k]=v;if(n.pred?.values)for(const [k,v] of Object.entries(n.pred.values))if(!(k in vals)&&Number.isFinite(v))vals[k]=v;return {id:n.id,smi:n.smi,gen:n.gen||0,op:n.op||"",status:n.status||"",hit:!!(n.hit&&n.gen),score:Number.isFinite(n.score)?n.score:(Number.isFinite(n.pred?.score)?n.pred.score:null),values:vals}});
   return {mode:"inverse",project:name,parentId:"M0",metrics,items,picked:[...picked]};
 }

 return {boot,projects,status,refresh,figureData,csv,openDftFiles};
})();
