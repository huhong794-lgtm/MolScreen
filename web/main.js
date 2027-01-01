"use strict";
// Preferences are optional if storage is blocked; auth still uses the normal server session.
const prefs = { getItem(k) { try { return localStorage.getItem(k); } catch { return null; } }, setItem(k, v) { try { localStorage.setItem(k, v); } catch {} } };
const copySettings = v => typeof window.structuredClone === "function" ? window.structuredClone(v) : v === undefined ? undefined : JSON.parse(JSON.stringify(v));
const bootEnglish = prefs.getItem("molscreen-language") === "en";
const uiText = (zh, en) => ((document.documentElement.lang === "en" || (document.body.classList.contains("starting") && bootEnglish)) ? en : zh);
window.screenLabel = window.screenLabel || (v => v);
function loadOptional(src, callback, failed) { document.head.append(Object.assign(document.createElement("script"), { async: true, fetchPriority: "low", onload: callback, onerror: failed, src })); }
function loadLanguages() {
  const b = document.getElementById("languageSwitch"); if (!b || b.dataset.requested) return; b.dataset.requested = "1";
  loadOptional("/language.js?v=33-dc", () => {}, () => { delete b.dataset.requested; b.hidden = false; b.textContent = "中文 / English"; b.onclick = () => { b.hidden = true; loadLanguages(); }; });
}
if (bootEnglish) loadLanguages();
const uiConfirm = t => window.confirm(window.screenLabel(t)), uiPrompt = (t, v) => window.prompt(window.screenLabel(t), v), el = id => document.getElementById(id), SVG_NS = "http://www.w3.org/2000/svg";

/* ===== Core DOM, SVG, Event & HTTP Helpers ===== */
function cell(tag, text, cls) { const n = document.createElement(tag); if (text !== undefined && text !== null) n.textContent = text; if (cls) n.className = cls; return n; }
function literalText(tag, val, cls) { const n = cell(tag, val, cls); n.translate = false; return n; }
function svgNode(tag, attrs = {}) { const n = document.createElementNS(SVG_NS, tag); for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) n.setAttribute(k, String(v)); return n; }
const svgText = (attrs, text) => Object.assign(svgNode("text", attrs), { textContent: text });
const svgRect = (x, y, width, height, fill, rx, extra) => svgNode("rect", { x, y, width, height, fill, rx, ...extra });
const h = (tag, cls, ...kids) => { const n = cell(tag, null, cls); n.append(...kids); return n; };
const btnEl = (text, cls, onclick, attrs) => { const b = Object.assign(cell("button", text, cls), { type: "button", onclick }); if (attrs) for (const [k, v] of Object.entries(attrs)) b.setAttribute(k, String(v)); return b; };
const bindClicks = map => { for (const [id, fn] of Object.entries(map)) el(id).onclick = fn; };
const setText = map => { for (const [id, txt] of Object.entries(map)) el(id).textContent = txt; };
const postJson = (url, data, extra) => request(url, { method: "POST", headers: { ...extra, "Content-Type": "application/json" }, body: JSON.stringify(data) });
const setSegActive = (id, attr, val) => { for (const b of el(id).querySelectorAll(".seg-item")) b.classList.toggle("active", b.dataset[attr] === String(val)); };
const bindSeg = (id, attr, fn) => { for (const b of el(id).querySelectorAll(".seg-item")) b.onclick = () => fn(b.dataset[attr], b); };
function downloadBlob(content, type, filename) { const a = Object.assign(cell("a"), { href: URL.createObjectURL(new Blob([content], { type })), download: filename }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); }
function molThumb(m, cls = "", translate = false) { const img = Object.assign(cell("img", null, cls), { loading: "lazy", decoding: "async", alt: m.id, translate, src: structureUrl(m.smiles, "sm") }); img.dataset.smiles = m.smiles || ""; img.dataset.size = "sm"; return img; }
const propTiles = pairs => pairs.map(([k, v]) => h("div", "prop-tile", cell("small", k), cell("strong", v)));
function refreshDraftName() { const i = document.getElementById("draftProjectName"); if (i && i.dataset.autoSuffix && (!i.dataset.autoName || i.value === i.dataset.autoName)) i.value = i.dataset.autoName = window.screenLabel("筛选") + i.dataset.autoSuffix; }
document.addEventListener("molscreen-language", refreshDraftName);
document.getElementById("draftProjectName").addEventListener("input", e => { delete e.target.dataset.autoName; delete e.target.dataset.autoSuffix; });

/* ===== Global State & Constants ===== */
let config = null, current = null, serial = 0, molSerial = 0, activeTab = "funnel";
let isDraftMode = true, draftLibraryKey = "full:pubchem", draftRowLimit = 50000, multiLibraryMode = false, draftLibrarySelection = [];
const RECOMMENDED_LIBRARIES = ["full:solquest_egp", "full:qm9", "full:tmqm"];
const libraryLimits = new Map([["full:qm9", 0], ["full:solquest_egp", 0], ["full:solquest_qm9ipea", 0], ["full:tmqm", 0]]);
const fullLibrarySizes = { "full:qm9": 133885, "full:solquest_egp": 18362, "full:solquest_gdb17": 309468, "full:solquest_qm9ipea": 7000, "full:tmqm": 108541 };
function setDraftLibrary(key) { draftLibraryKey = key; draftRowLimit = libraryLimits.get(key) ?? 50000; }
let rounds = [], editingGateIdx = null;
let molViewMode = prefs.getItem("molscreen-mol-view") || "grid", molFilter = { state: "all", stage: null, q: "", offset: 0, limit: 12 };
let molPageData = { total: 0, items: [] }, activeModalMol = null, workerState = null, pairPaneTab = "desktop", sshExecMode = "direct";
const scanTelemetry = new Map();
let activeSourcePillIndex = 0, draftPick = null, attachedPick = null;
const labels = { accepted: window.MSDesign ? "已计算" : "已入选", rejected: "已淘汰", waiting: "待计算", failed: "计算失败", missing: "缺数据", invalid: "输入无效" };
const endpoint = (op, name) => "/api/" + op + "?name=" + encodeURIComponent(name);

/* ===== Network & Toast ===== */
// GET only. Retrying a submission, cancellation or model call could duplicate work.
async function readWorkspace(url, timeoutMs, signal, allowRetry = false, onRetry = null) {
  for (let attempt = 0; attempt <= (allowRetry ? 1 : 0); attempt++) {
    if (signal?.aborted) throw new DOMException("Canceled", "AbortError");
    const controller = new AbortController(), stop = () => controller.abort();
    let expired = false;
    const timer = setTimeout(() => { expired = true; stop(); }, timeoutMs);
    signal?.addEventListener("abort", stop, { once: true });
    try {
      const target = attempt ? url + (url.includes("?") ? "&" : "?") + "retry=" + Date.now() : url;
      const response = await fetch(target, { signal: controller.signal });
      if (response.status === 401 || (response.redirected && new URL(response.url).pathname === "/login/")) {
        location.replace("/login/");
        throw Object.assign(Error(uiText("会话已过期，请重新登录。", "Session expired. Sign in again.")), { status: 401 });
      }
      if (!response.ok) {
        const detail = await response.json().catch(() => null);
        throw Object.assign(Error(detail?.error || uiText("服务暂时无法响应，请稍后重试。", "Service unavailable. Please try again.")), { status: response.status });
      }
      return await response.json();
    } catch (err) {
      if (signal?.aborted) throw err;
      const transient = expired || err instanceof TypeError || err instanceof SyntaxError || [408, 502, 503, 504].includes(err.status);
      if (!transient || !allowRetry || attempt) {
        if (transient) throw Error(uiText("网络较慢或连接中断，请重试。", "The connection was slow or interrupted. Try again."));
        throw err;
      }
    } finally { clearTimeout(timer); signal?.removeEventListener("abort", stop); }
    onRetry?.();
    await new Promise(r => setTimeout(r, 450 + Math.random() * 300));
  }
}
function styleReady() {
  const style = el("workspaceStyle"); style.media = "all"; if (style.sheet) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const clean = () => { clearTimeout(timer); style.removeEventListener("load", done); style.removeEventListener("error", fail); };
    const done = () => { clean(); resolve(); }, fail = () => { clean(); reject(Error(uiText("页面样式未能加载，请重新加载。", "Could not load the page styles. Reload the page."))); }, timer = setTimeout(fail, 14500);
    style.addEventListener("load", done); style.addEventListener("error", fail);
    setTimeout(() => { if (!style.sheet && document.body.classList.contains("starting")) { const fb = style.cloneNode(false); fb.removeAttribute("id"); document.head.append(Object.assign(fb, { href: style.href + "&recover=1", onload: done, onerror: fail })); } }, 6000);
  });
}
async function request(url, options) {
  if (!options && !url.startsWith("/api/structure")) return readWorkspace(url, url.startsWith("/api/molecules") ? 60000 : 35000);
  if (options?.method === "POST") options.headers = { ...options.headers, "X-CSRFToken": document.cookie.split("; ").find(i => i.startsWith("mscsrf="))?.split("=")[1] };
  let res;
  try { res = await fetch(url, options); }
  catch (err) { throw Error(uiText("网络较慢、请求超时或连接中断，请重试。", "Network slow, timed out, or disconnected. Please try again.")); }
  if (res.status === 401) { location.assign("/login/"); throw Error("请重新登录"); }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Error(data?.error || uiText(`请求失败 (HTTP ${res.status})，请重试`, `Request failed (HTTP ${res.status})`));
  if (!data) throw Error(uiText("服务端返回格式异常，请重试。", "Unexpected server response. Please retry."));
  return data;
}
let toastTimer = null;
function message(text) { const bar = el("notice"); bar.textContent = text || ""; clearTimeout(toastTimer); if (text) toastTimer = setTimeout(() => { if (bar.textContent === window.screenLabel(text)) bar.textContent = ""; }, 4500); }

/* ===== Theme, Navigation, Tooltip & Formatting ===== */
function currentTheme() { return document.documentElement.dataset.theme === "dark" ? "dark" : "light"; }
function applyTheme(theme) {
  const t = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = t; prefs.setItem("molscreen-theme", t); el("themeIcon").textContent = t === "dark" ? "☀" : "☾";
  window.MolScreenFunnelFX?.requestRedraw(); refreshStructureImages();
}
(() => { const s = prefs.getItem("molscreen-theme"); applyTheme(s === "dark" || s === "light" ? s : (window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "dark" : "light")); })();
function switchTab(tabId) {
  activeTab = tabId;
  for (const b of el("mainTabs").querySelectorAll(".tab-item")) { const on = b.dataset.tab === tabId; b.classList.toggle("active", on); b.setAttribute("aria-selected", String(on)); }
  for (const name of ["funnel", "molecules", "compute", "figure"]) { const p = el("panel-" + name); if (p) p.hidden = name !== tabId; }
  hideTooltip();
  if (tabId === "funnel") { if (window.MSDesign) MSDesign.refresh(); else invalidateFunnelGeometry(); }
  if (tabId === "molecules" && current) fetchMolecules();
  if (tabId === "compute") { renderComputeTab(); probeWorker(); window.MSDirectCompute?.load(); }
  if (tabId === "figure") window.MSFigureStudio?.activate({ mode: window.MSDesign ? "inverse" : "forward", project: window.MSDesign ? undefined : (current?.name || "") });
}
for (const b of el("mainTabs").querySelectorAll(".tab-item")) b.onclick = () => switchTab(b.dataset.tab);

const tooltip = el("chartTooltip");
function showTooltip(evt, lines) { tooltip.replaceChildren(...lines.map((ln, idx) => { const d = cell("div", ln); if (idx === 0) d.style.fontWeight = "650"; return d; })); tooltip.hidden = false; moveTooltip(evt); }
function moveTooltip(evt) {
  if (tooltip.hidden) return;
  const pad = 14, r = tooltip.getBoundingClientRect();
  let x = evt.clientX + pad, y = evt.clientY + pad;
  if (x + r.width > window.innerWidth - 10) x = evt.clientX - r.width - pad;
  if (y + r.height > window.innerHeight - 10) y = evt.clientY - r.height - pad;
  tooltip.style.left = Math.max(8, x) + "px"; tooltip.style.top = Math.max(8, y) + "px";
}
function hideTooltip() { tooltip.hidden = true; }
function prettyUnit(u) { return !u || u === "1" || u === "0/1" ? "" : u === "A^2" ? "Å²" : u; }
function threshold(r) {
  if (!r) return "";
  if (r.unit === "0/1") { if (r.min === 1 && (r.max == null || r.max === 1)) return "命中 (= 1)"; if (r.max === 0 && (r.min == null || r.min === 0)) return "排除 (= 0)"; }
  if (r.min == null && r.max == null) return "未设上下限";
  const t = r.min != null && r.max != null ? (r.min === r.max ? "= " + r.min : r.min + " ~ " + r.max) : r.min != null ? "≥ " + r.min : "≤ " + r.max, u = prettyUnit(r.unit);
  return u ? t + " " + u : t;
}
function fmtNum(v, digits = 2) { if (v === null || v === undefined || !Number.isFinite(Number(v))) return "—"; const n = Number(v); return Math.abs(n) >= 100 && digits < 4 ? n.toFixed(1) : Number(n.toFixed(digits)).toString(); }
const gaussianProtocol = "B3LYP/6-31G(d) Opt", vaultFields = new Set(["homo", "homo_eV", "lumo", "lumo_eV", "gap", "gap_eV", "mu", "scf_energy", "esp_min", "esp_max", "binding_energy"]);
function isVaultCachedRule(rule) { return isReference(rule) || (rule?.source === "external" && (vaultFields.has(rule.field) || (specFor(rule) && !["calc_pair", "calc_bde"].includes(rule.field)))); }
function isReference(rule) { const ref = config?.rules.mbis[0]; return !!ref && !!rule && rule.source === ref.source && rule.field === ref.field && rule.unit === ref.unit && rule.params?.protocol === ref.params.protocol && Object.keys(rule.params).length === 1; }

/* ===== Project Switcher & Candidate Libraries ===== */
function toggleProjectPopover(forceOpen) {
  const pop = el("projectPopover"), open = forceOpen !== undefined ? forceOpen : pop.hidden;
  pop.hidden = !open; el("projectTrigger").setAttribute("aria-expanded", String(open)); if (open) renderProjectList();
}
document.addEventListener("click", e => {
  if (!el("projectPopover").hidden && !e.target.closest(".project-picker-wrap")) toggleProjectPopover(false);
  if (!el("atlas").open && !e.target.closest("#atlas") && !el("gateEditor").hidden && !e.target.closest("#gateEditor") && !e.target.closest(".funnel-gate") && !e.target.closest("#addGateBtn")) closeGateEditor();
});
function renderProjectList() {
  if (window.MSDesign) return MSDesign.projects();
  if (!config) return;
  const q = (el("projectSearch").value || "").trim().toLowerCase(), list = config.projects.filter(p => !q || p.toLowerCase().includes(q));
  el("projects").replaceChildren(...(list.length ? list.map(name => {
    const active = !isDraftMode && current?.name === name;
    const b = btnEl("", "", () => { toggleProjectPopover(false); select(name); }, { "aria-current": active });
    b.append(cell("span", name), cell("small", active ? "当前" : "")); return b;
  }) : [cell("div", "暂无匹配项目", "muted-note")]));
  el("projectDirFoot").textContent = `本地项目共 ${config.projects.length} 个 · 剩余 ${config.freeGB} GB`;
}
el("projectSearch").oninput = renderProjectList;

const FEATURED_FULL_LIBS = [
  ["full:pubchem", "PubChem", "全库在线"], ["full:qm9", "QM9", "13.4 万"], ["full:pcqm", "PCQM4Mv2", "375 万"],
  ["full:coconut", "COCONUT", "天然产物"], ["full:moses", "MOSES", "194 万"], ["full:solquest_egp", "SolQuest EGP", "1.8 万 · 电解液"],
  ["full:solquest_gdb17", "SolQuest GDB17", "30.9 万"], ["full:solquest_qm9ipea", "QM9 IP/EA", "7,000"],
  ["full:tmqm", "tmQM", "10.8 万 · 配合物"], ["full:zinc20", "ZINC-20", "2D 在线"]
];
const LIBRARY_HINTS = {
  "full:qm9": "QM9 已有 DFT 数据 · HOMO、LUMO、能隙等直接读取，无需提交计算",
  "full:solquest_egp": "SolQuest EGP · COSMO-RS 39 种溶剂的溶剂化自由能（kcal/mol）· 在线读取 Zenodo 官方包",
  "full:solquest_gdb17": "SolQuest GDB17 · COSMO-RS 39 种溶剂的溶剂化自由能（kcal/mol）· 在线读取 Zenodo 官方包",
  "full:solquest_qm9ipea": "SolQuest QM9 IP/EA · 7,000 个分子的高精度电离能 IP 与电子亲和能 EA",
  "full:tmqm": "tmQM · 10.8 万过渡金属配合物 · TPSSh-D3BJ/def2-SVP 前线轨道、偶极与金属电荷",
  "full:zinc20": "ZINC-20 · 官方 2D tranche 在线读取 · 含分子量和 logP，默认每库 5 万条"
};
function candidateLibraryCatalog() {
  if (!config) return [];
  return [...FEATURED_FULL_LIBS.filter(([k]) => config.full[k.slice(5)]).map(([key, title, badge]) => ({ key, title, badge, sourceMatch: config.full[key.slice(5)].name })),
    { key: "upload", title: "上传自有 CSV", badge: "本地文件", sourceMatch: "__upload__" }];
}
function matchLibraryIndexForProject(proj) {
  const libs = candidateLibraryCatalog(); if (!proj) return 0;
  const raw = proj.ingestion?.key || proj.dataset, exact = libs.findIndex(x => x.key === "full:" + raw);
  if (exact >= 0) return exact;
  if ((raw || "").startsWith("multi:") || (proj.source || "").startsWith("多库合并")) return -1;
  const s = (proj.source || "").toLowerCase(), idx = libs.findIndex(item => { const m = item.sourceMatch.toLowerCase(); return s === m || s.includes(item.title.toLowerCase()) || (item.key.startsWith("full:") && s.includes(item.key.slice(5))); });
  return idx >= 0 ? idx : (libs.length - 1);
}
function renderSourceLibraryPills() {
  const libs = candidateLibraryCatalog(); if (!libs.length) return;
  activeSourcePillIndex = !isDraftMode && current ? matchLibraryIndexForProject(current) : Math.max(0, libs.findIndex(l => l.key === draftLibraryKey));
  el("libraryPills").replaceChildren(...libs.map((item, idx) => {
    const selected = multiLibraryMode && draftLibrarySelection.includes(item.key), active = multiLibraryMode ? selected : idx === activeSourcePillIndex;
    const b = btnEl("", "source-pill" + (active ? " active" : "") + (selected ? " multi-selected" : ""), () => !isDraftMode ? enterDraftMode(item.key) : selectDraftLibrary(item.key));
    b.disabled = multiLibraryMode && item.key === "upload"; b.title = b.disabled ? "多库模式目前仅支持在线分子库" : "";
    b.append(cell("span", (selected ? "✓ " : "") + item.title), cell("small", item.badge)); return b;
  }));
  el("multiLibraryToggle").setAttribute("aria-pressed", String(multiLibraryMode));
  el("multiLibraryToggle").textContent = multiLibraryMode ? "退出多库合并" : "⇧ 多库合并";
  el("recommendedLibrariesBtn").hidden = el("multiLibraryHint").hidden = !multiLibraryMode;
  el("csvUploadInline").hidden = multiLibraryMode || !(isDraftMode && draftLibraryKey === "upload");
  const isFullLib = isDraftMode && (multiLibraryMode || draftLibraryKey.startsWith("full:"));
  el("rowLimitBar").hidden = !isFullLib;
  if (isFullLib) {
    const size = multiLibraryMode ? null : fullLibrarySizes[draftLibraryKey], pc = config?.pubchemCache;
    for (const b of el("rowLimitPills").querySelectorAll(".seg-item")) { b.hidden = !!size && Number(b.dataset.limit) > size; b.classList.toggle("active", Number(b.dataset.limit) === draftRowLimit); }
    el("pubchemCacheHint").textContent = multiLibraryMode ? `已选 ${draftLibrarySelection.length} 个库 · 上限按每个库分别计算 · 重复结构保留先选库`
      : draftLibraryKey === "full:pubchem" ? (pc?.cached ? `⚡ 本地已缓存 (${pc.sizeMB} MB) · 多核边读边筛` : "首次将多路缓存至本地数据目录 · 多核边读边筛只存命中分子")
      : LIBRARY_HINTS[draftLibraryKey] || "开启多核流式边读边筛 · 仅保存通过初筛的分子";
  }
}
bindSeg("rowLimitPills", "limit", val => { draftRowLimit = Number(val); libraryLimits.set(draftLibraryKey, draftRowLimit); renderSourceLibraryPills(); });
el("draftCsvFile").onchange = e => { const f = e.target.files?.[0]; document.dispatchEvent(new Event("lab-project")); el("csvFileName").textContent = f ? `已选文件：${f.name}` : "选择本机 CSV 分子表 (含 id, smiles)…"; };

/* ===== Descriptor Options & Direct-Manipulation Funnel Builder ===== */
const commonFields = new Set(["homo", "homo_eV", "lumo", "lumo_eV", "gap_eV", "esp_min", "esp_max", "mu"]);
function methodLabel(r, key) {
  const spec = specFor(r); if (spec) return spec.method;
  const lib = (key || "").replace(/^full:/, "");
  if (r.source === "column") {
    if ((key || "").startsWith("multi:") || multiLibraryMode) return "多库合并 · 原始列";
    if (lib === "qm9" && config.qm9Options.some(o => o.field === r.field)) return "QM9 · 已有 DFT";
    if (["pcqm", "pcqm4mv2"].includes(lib) && r.field === "gap_eV") return "PCQM4Mv2 · 已有 DFT";
    if (lib === "aqsoldb" && r.field === "Solubility") return "AqSolDB · 实验汇编";
    if (lib === "freesolv") return r.field.includes("_exp_") ? "FreeSolv · 实验值" : "FreeSolv · 计算值";
    if (lib === "solquest_egp" || lib === "solquest_gdb17") return r.field === "energy_Ha" ? "SolQuest · 总能" : "SolQuest · COSMO-RS 溶剂化";
    if (lib === "solquest_qm9ipea") return ["homo_eV", "lumo_eV"].includes(r.field) ? "SolQuest · DF-HF" : "SolQuest · PNO-LCCSD(T)-F12B";
    if (lib === "tmqm") return r.field === "polarizability" ? "tmQM · GFN2-xTB" : "tmQM · TPSSh-D3BJ/def2-SVP";
    return !lib || lib === "upload" ? "CSV 导入" : "分子库原始列";
  }
  if (r.source === "rdkit") return r.field === "esol_log_s" ? "ESOL · 模型预测" : "RDKit · 结构计算";
  if (r.source === "phase") return "热物性查表 / 导入" + (config.phaseCounts?.[r.field] ? " · " + config.phaseCounts[r.field].toLocaleString() + " 个结构" : "");
  return isReference(r) ? "THEMol · MBIS 查库" : "按需量化计算";
}
function methodHint(r, key) {
  if (specFor(r)) return atlasInfo(specFor(r));
  const label = methodLabel(r, key);
  if (r.source === "rdkit" && r.field === "esol_log_s") return "ESOL 模型预测 · Delaney (2004) 系数，使用 RDKit 的 Crippen log P、分子量、可旋转键数和芳香原子占比。仅用于单组分电中性有机分子，不区分 pH。log S 越大越易溶，−3 对应 1 mmol/L。";
  if (r.source === "column" && label.startsWith("QM9")) {
    const raw = r.field.replace(/_eV$/, "");
    return config.qm9Method + " · 直接读取 " + raw + (raw !== r.field ? "，从 Hartree 换算为 eV" : "（" + r.unit + "）") + "，无需提交计算。" + (raw.endsWith("_atom") ? "保留原表符号（分子减去各原子之和）。" : "");
  }
  if (r.source === "column") return label + " · 直接读取 " + (r.field || "指定数值列") + "，无需提交计算。";
  if (r.source === "rdkit") return label + " · 从 SMILES 计算，无需 DFT。";
  if (r.source === "phase") return label + "，默认仅使用已有值。";
  return isReference(r) ? "按分子结构匹配 THEMol 已有 MBIS 电荷。" : "按下方计算方案执行。需要计算时，本轮暂停，等待你确认算力。";
}
function methodTag(r, key) { return Object.assign(cell("span", methodLabel(r, key), "method-tag"), { title: methodHint(r, key) }); }

/* SolQuest COSMO-RS solvents: [SolQuest key, 中文名]; field names must match shared/solquest.py solv_field(). */
const SOLQUEST_SOLVENTS = [
  ["h2o", "水"], ["acetonitrile", "乙腈"], ["dimethylsulfoxide", "二甲基亚砜 (DMSO)"], ["methanol", "甲醇"], ["ethanol", "乙醇"],
  ["glycol", "乙二醇"], ["glycerol", "甘油"], ["propanone", "丙酮"], ["butanone", "丁酮"], ["thf", "四氢呋喃 (THF)"],
  ["dioxane", "1,4-二氧六环"], ["diglyme", "二甘醇二甲醚"], ["diethyleneglycol", "二乙二醇"], ["diethylether", "乙醚"],
  ["ethylacetate", "乙酸乙酯"], ["aceticacid", "乙酸"], ["nitromethane", "硝基甲烷"], ["propanol", "丙醇"], ["2-propanol", "异丙醇"],
  ["1-butanol", "1-丁醇"], ["2-butanol", "2-丁醇"], ["1-octanol", "1-辛醇"], ["1,2-dichloroethane", "1,2-二氯乙烷"],
  ["ch2cl2", "二氯甲烷"], ["chcl3", "氯仿"], ["ccl4", "四氯化碳"], ["benzene", "苯"], ["toluene", "甲苯"], ["pyridine", "吡啶"],
  ["triethylamine", "三乙胺"], ["cyclohexane", "环己烷"], ["hexane", "正己烷"], ["n-heptane", "正庚烷"], ["pentane", "正戊烷"],
  ["1,2-dimethylbenzene", "邻二甲苯"], ["1,3-dimethylbenzene", "间二甲苯"], ["1,4-dimethylbenzene", "对二甲苯"],
  ["chlorobenzene", "氯苯"], ["hexamethylphosphoramide", "六甲基磷酰胺 (HMPA)"]
];
const solquestField = name => "solv_" + name.toLowerCase().replace(/[^0-9a-z]+/g, "_").replace(/^_+|_+$/g, "");
const solquestColumns = () => SOLQUEST_SOLVENTS.map(([name, zh]) => [solquestField(name), "溶剂化自由能 · " + zh, "kcal/mol"]);
function metricOptions(libKey = draftLibraryKey) {
  if (!multiLibraryMode || libKey !== draftLibraryKey || draftLibrarySelection.length < 2) return metricOptionsSingle(libKey);
  const result = [], seen = new Set();
  for (const key of draftLibrarySelection) for (const opt of metricOptionsSingle(key)) {
    const sig = [opt.source, opt.field, opt.unit, JSON.stringify(opt.params || {})].join("|");
    if (!seen.has(sig)) { seen.add(sig); result.push(opt); }
  }
  return result;
}
function metricOptionsSingle(libKey = draftLibraryKey) {
  const lib = (libKey || "").replace(/^full:/, "");
  const cols = {
    freesolv: [["hydration_exp_kcal_mol", "实验水合自由能", "kcal/mol"], ["hydration_calc_kcal_mol", "计算水合自由能", "kcal/mol"]],
    aqsoldb: [["MolWt", "分子量", "g/mol"], ["MolLogP", "MolLogP", "1"], ["TPSA", "TPSA", "A^2"], ["Solubility", "水溶解度 log S", "log(mol/L)"]],
    pubchem_solvents: [["MolWt", "分子量", "g/mol"], ["TPSA", "TPSA", "A^2"], ["XLogP", "XLogP", "1"]],
    coconut: [["MolWt", "分子量", "g/mol"], [libKey === "full:coconut" ? "topological_polar_surface_area" : "TPSA", "TPSA", "A^2"]],
    demo: [["available", "库存可用", "0/1"]], ani: [["atom_count", "构象原子数", "atoms"]],
    solquest_egp: [["energy_Ha", "总能量", "Hartree"], ...solquestColumns()], solquest_gdb17: [["energy_Ha", "总能量", "Hartree"], ...solquestColumns()],
    solquest_qm9ipea: [["ip_eV", "电离能 IP · PNO-LCCSD(T)-F12B", "eV"], ["ea_eV", "电子亲和能 EA · PNO-LCCSD(T)-F12B", "eV"], ["homo_eV", "HOMO 能级 · DF-HF", "eV"], ["lumo_eV", "LUMO 能级 · DF-HF", "eV"]],
    tmqm: [["gap_eV", "HOMO–LUMO 能隙", "eV"], ["homo_eV", "HOMO 能级", "eV"], ["lumo_eV", "LUMO 能级", "eV"], ["mu", "偶极矩", "D"], ["metal_q", "金属自然电荷", "e"], ["polarizability", "极化率", "a.u."], ["electronic_E", "电子能", "Hartree"], ["dispersion_E", "色散能", "Hartree"]],
    zinc20: [["mwt", "分子量", "g/mol"], ["logp", "logP", "1"], ["reactive", "反应性标记", "1"], ["purchasable", "可采购性等级", "1"]]
  };
  const opts = (cols[lib] || []).map(([field, name, unit]) => ({ source: "column", field, name, unit }));
  if (libKey === "full:ani") return opts;
  const qm9 = lib === "qm9", hasGap = lib === "pcqm" || lib === "pcqm4mv2", orbitalCols = qm9 || lib === "tmqm" || lib === "solquest_qm9ipea";
  if (qm9) opts.push(...copySettings(config.qm9Options));
  const mbisRule = Object.assign(copySettings(config.rules.mbis[0]), { name: "氧原子 MBIS 电荷（内置加速）" });
  const common = [
    { name: "ESP 极小值 (ESP_min)", field: "esp_min", unit: "kcal/mol", source: "external", max: -25 },
    { name: "ESP 极大值 (ESP_max)", field: "esp_max", unit: "kcal/mol", source: "external", max: 35 },
    { name: "Li⁺ 配位结合能", field: "binding_energy", unit: "kcal/mol", source: "external", max: -25, params: { ion: "Li+" } },
    ...(orbitalCols ? [] : [
      { name: "HOMO 轨道能级", field: "homo_eV", unit: "eV", source: "external", min: -7.5 }, { name: "LUMO 轨道能级", field: "lumo_eV", unit: "eV", source: "external", max: 1.5 },
      { name: "HOMO–LUMO 能隙", field: "gap_eV", unit: "eV", source: hasGap ? "column" : "external", min: 4.0 }, { name: "偶极矩 (Dipole)", field: "mu", unit: "D", source: "external", min: 1.0 }
    ]), mbisRule
  ];
  for (const r of common) if (r.source === "external" && r !== mbisRule) r.params = { ...r.params, protocol: gaussianProtocol };
  const structures = copySettings(config.structureOptions);
  structures.find(o => o.field === "smarts_match").params = copySettings(config.rules.ether[0].params);
  return opts.concat(structures, config.phaseOptions || [], common, (config.catalogOptions || []).map(atlasRule), [
    { source: "column", field: "", name: "自定义 CSV 数值列…", unit: "" }, { source: "external", field: "", name: "自定义量化指标…", unit: "" }
  ]);
}
function defaultRoundsForLibrary(key) {
  if (multiLibraryMode) return copySettings(config.rules.ether_tpsa);
  if (key === "demo") return copySettings(config.rules.available);
  if (key === "full:qm9" || key === "full:pcqm") return [{ ...config.rules.gap[0], name: "HOMO–LUMO 能隙" }];
  if (key === "full:freesolv") return copySettings(config.rules.hydration);
  if (["full:aqsoldb", "full:coconut", "pubchem_solvents"].includes(key)) return [copySettings(metricOptions(key)[0])];
  const presets = { "full:solquest_egp": ["solv_h2o", { name: "水溶剂化自由能 (COSMO-RS)", min: -20, max: -3 }], "full:solquest_gdb17": ["solv_h2o", { name: "水溶剂化自由能 (COSMO-RS)", min: -20, max: -3 }], "full:solquest_qm9ipea": ["ip_eV", { name: "电离能 IP", min: 4 }], "full:tmqm": ["gap_eV", { name: "HOMO–LUMO 能隙", min: 2 }] };
  if (presets[key]) { const [f, extra] = presets[key]; return [{ ...copySettings(metricOptions(key).find(o => o.field === f)), ...extra }]; }
  return copySettings(config.rules.ether_tpsa);
}
function refreshDraftLibrary() { setDraftLibrary(draftLibraryKey); closeGateEditor(); rounds = defaultRoundsForLibrary(draftLibraryKey); draftPick = null; renderFunnelStage(); }
function selectDraftLibrary(key) {
  window.MolScreenFunnelFX?.triggerWave(2600);
  if (multiLibraryMode) {
    if (key === "upload") return;
    if (draftLibrarySelection.includes(key)) { if (draftLibrarySelection.length <= 1) return message("多库模式至少保留一个在线库"); draftLibrarySelection = draftLibrarySelection.filter(k => k !== key); }
    else draftLibrarySelection.push(key);
    draftLibraryKey = draftLibrarySelection[0];
  } else draftLibraryKey = key;
  refreshDraftLibrary();
}
const selectRecommendedLibs = () => { draftLibrarySelection = RECOMMENDED_LIBRARIES.filter(k => config.full[k.slice(5)]); draftLibraryKey = draftLibrarySelection[0] || "full:pubchem"; refreshDraftLibrary(); };
function enterDraftMode(initialKey = "full:pubchem") {
  draftPick = null; window.MolScreenFunnelFX?.triggerWave(2600); isDraftMode = true;
  if (multiLibraryMode) { if (!draftLibrarySelection.length) draftLibrarySelection = [initialKey]; else if (!draftLibrarySelection.includes(initialKey)) draftLibrarySelection.push(initialKey); draftLibraryKey = draftLibrarySelection[0]; }
  else draftLibraryKey = initialKey;
  setDraftLibrary(draftLibraryKey); editingGateIdx = null; switchTab("funnel");
  const autoInput = el("draftProjectName");
  autoInput.dataset.autoSuffix = "-" + new Date().toISOString().slice(0, 10) + "-" + Date.now().toString().slice(-4);
  delete autoInput.dataset.autoName; refreshDraftName(); rounds = defaultRoundsForLibrary(draftLibraryKey);
  el("navProjectName").translate = true; el("navProjectName").textContent = "新建筛选草稿"; renderFunnelStage();
}

/* ===== Render Funnel Stage & Gates ===== */
function renderFunnelStage() {
  if (window.MSDesign) return MSDesign.status();
  el("pickOpen").hidden = isDraftMode || !current; el("extraData").hidden = !isDraftMode;
  document.dispatchEvent(new Event("lab-project")); renderSourceLibraryPills(); renderCancelControls();
  for (const id of ["draftNameWrap", "copyRulesBtn", "rawRulesBtn", "addGateRow", "launchDraftBtn"]) el(id).hidden = !isDraftMode;
  for (const id of ["liveTitleWrap", "switchToDraftBtn", "tuneRescreenBtn", "stageExportCsvBtn", "stageDftFilesBtn"]) el(id).hidden = isDraftMode || (!current && ["tuneRescreenBtn", "stageExportCsvBtn", "stageDftFilesBtn"].includes(id));
  el("cancelDraftBtn").hidden = !(isDraftMode && current);
  renderRescreenCompare();
  if (isDraftMode) {
    el("coverage").hidden = el("funnelExportBtn").hidden = true;
    const libObj = candidateLibraryCatalog().find(x => x.key === draftLibraryKey);
    setText({
      funnelMouthLabel: multiLibraryMode ? `源头：已选 ${draftLibrarySelection.length} 个库 · 经 ${rounds.length} 层滤网收敛` : `源头：${libObj ? libObj.title : "候选库"} · 经 ${rounds.length} 层滤网收敛`,
      spoutLabel: "预计产出", spoutValue: "动态收敛"
    });
    renderFunnelGatesDraft(); renderEmergentTrayDraft();
  } else if (current) {
    const total = Object.values(current.counts).reduce((a, b) => a + b, 0), acc = current.counts.accepted || 0, wait = current.counts.waiting || 0, reused = current.themolAcceleration?.reusedTotal || 0;
    el("navProjectName").translate = false;
    setText({
      navProjectName: current.name, stageTitle: current.name,
      stageSubtitle: `数据源：${current.source}　·　共 ${total.toLocaleString()} 条候选` + (reused > 0 ? `　·　⚡ 量化缓存已命中 ${reused.toLocaleString()} 条` : ""),
      funnelMouthLabel: `进入漏斗：${total.toLocaleString()} 条分子`, spoutLabel: wait > 0 && acc === 0 ? "待计算推进" : "终筛入选",
      spoutValue: wait > 0 && acc === 0 ? `${wait.toLocaleString()} 待算` : `${acc.toLocaleString()} 入选`
    });
    showProgress(current.ingestion); el("funnelExportBtn").hidden = total <= 0;
    renderFunnelGatesLive(current.stages, total); renderEmergentTrayLive(current.spoutMols || [], acc);
  }
}
const resourceName = target => ({ desktop: "本机计算", shared: "共享超算", ssh: "个人 SSH" })[target] || "未选择";
const scanIncomplete = () => !!current?.ingestion && current.ingestion.state !== "complete";
const waitingStage = () => current?.stages?.findIndex(s => s.waiting > 0) ?? -1;
const stageRunning = () => ["running", "stopping", "cancel_failed"].includes(current?.dispatch?.state);
let submittingStage = false;
function openStageCompute(i) { if (!current || i < 0 || (i !== waitingStage() && i !== current.dispatch?.stage)) return; switchTab("compute"); el("computeStage").scrollIntoView({ block: "center" }); }
function stageRow(gate, rule, i, info) {
  const row = h("div", "stage-line", gate); row.setAttribute("role", "listitem"); if (rule.source !== "external") return row;
  const done = info?.computeDone || 0, total = info?.computeTotal || 0, first = waitingStage(), busy = stageRunning(), st = current?.dispatch?.state;
  const active = !!info && busy && current.dispatch.stage === i, ready = !!info && !scanIncomplete() && first === i && !busy;
  const previous = !!info && ((first >= 0 && first < i) || (busy && current.dispatch.stage < i)), complete = !!info && !info.waiting && !previous && !scanIncomplete() && (total || info.reused);
  const status = !info ? "等待筛选" : active ? (({ stopping: "正在取消", cancel_failed: "待确认" })[st] || (current.dispatch.engine?.includes("排队") ? "排队中" : "计算中"))
    : scanIncomplete() ? "等待初筛" : previous ? "等待上一轮" : ready ? (({ cancelled: "已取消", error: "计算中断", quota: "额度不足" })[st] || "待计算")
    : info.failed ? "有失败项" : complete ? (total ? "已完成" : "已复用") : "无待算分子";
  const box = h("div", "stage-progress" + (ready || active ? " actionable" : ""));
  box.dataset.stage = i; box.setAttribute("aria-label", rule.name + "计算进度");
  const head = h("div", "stage-progress-head", cell("strong", status));
  if (ready || active) head.append(btnEl(active ? "查看" : "计算", "mini-btn " + (ready ? "accent-btn" : "quiet-btn"), () => openStageCompute(i), { "aria-label": (active ? "查看" : "计算") + "第 " + (i + 1) + " 轮 " + rule.name }));
  box.append(head);
  const pct = !total && complete ? 100 : Math.floor((total ? done / total : 0) * 100);
  if (total || complete || !info || previous || scanIncomplete()) {
    const fill = cell("div"); fill.style.width = pct + "%";
    box.append(h("div", "stage-meter", fill), h("div", "stage-progress-counts", cell("span", total ? done.toLocaleString() + " / " + total.toLocaleString() : complete ? info.reused.toLocaleString() + " 条免算" : "— / —"), cell("span", pct + "%")));
  }
  if (total) box.title = "进度按本轮已收回的结果统计，包含失败回执，缓存命中单独统计。";
  if (info?.failed) box.append(cell("span", "其中失败 " + info.failed.toLocaleString(), "danger-text"));
  row.append(box); return row;
}
function renderComputeStage() {
  const running = stageRunning(), i = running && Number.isInteger(current.dispatch.stage) ? current.dispatch.stage : waitingStage(), s = current?.stages?.[i];
  const target = running ? current.dispatch.target : workerState?.activeTarget;
  el("computeStage").hidden = !s;
  el("fastPreview").hidden = !!window.MSDesign || !s || running || scanIncomplete() || s.rule.source !== "external" || !vaultFields.has(s.rule.field);
  if (!s) return;
  setText({
    computeStageTitle: "第 " + (i + 1) + " 轮 · " + s.rule.name,
    computeStageInfo: current.name + "　·　" + s.waiting.toLocaleString() + " 条待算　·　" + (running ? "本轮使用" : "已选") + resourceName(target),
    computeStageHint: scanIncomplete() ? "初筛结束后可开始计算" : running ? "本轮结束后，下一个待算指标需要单独确认。" : "请选择下方算力，点击「开始计算」仅提交本轮。"
  });
}
function renderGates(items, libKey, getRule, buildExtra) {
  el("funnelGates").classList.toggle("has-compute", items.some(x => getRule(x).source === "external"));
  invalidateFunnelGeometry(); window.MolScreenFunnelFX?.setHoverGate(null);
  const n = items.length;
  el("funnelGates").replaceChildren(...items.map((item, i) => {
    const rule = getRule(item), baseW = Math.max(46, 86 - i * Math.min(12, 36 / Math.max(1, n)));
    const { wPct = baseW, tags = [], right = [], cls = "", info, bind } = buildExtra(item, i, n, baseW);
    const gate = h("div", "funnel-gate" + cls,
      cell("span", String(i + 1).padStart(2, "0"), "gate-step"),
      h("div", "gate-main", cell("span", rule.name || "点击选择指标", "gate-title"), cell("span", threshold(rule), "gate-cond"), methodTag(rule, libKey), ...tags),
      h("div", "gate-metrics", ...right));
    gate.style.setProperty("--gate-w", wPct.toFixed(1) + "%");
    gate.addEventListener("mouseenter", () => window.MolScreenFunnelFX?.setHoverGate(i));
    gate.addEventListener("mouseleave", () => window.MolScreenFunnelFX?.setHoverGate(null));
    bind(gate);
    return stageRow(gate, rule, i, info);
  }));
}
function renderFunnelGatesDraft() {
  renderGates(rounds, draftLibraryKey, r => r, (r, i, n) => ({
    cls: editingGateIdx === i ? " editing" : "",
    tags: [...(r.source === "phase" ? [cell("span", r.params?.estimate ? "缺失时估算" : "实测 / 导入", "gate-fast-tag")] : []), ...(isVaultCachedRule(r) ? [cell("span", "⚡ 自动入库免重算", "gate-fast-tag")] : [])],
    right: [cell("span", "编辑 ✎", "gm-drop"), ...(n > 1 ? [btnEl("删除", "mini-btn danger-text draftRemove", e => { e.stopPropagation(); changeDraftStep(i, 0); }, { "aria-label": "删除第 " + (i + 1) + " 轮 " + r.name })] : [])],
    bind: gate => { gate.onclick = e => { e.stopPropagation(); openGateEditor(i); }; }
  }));
}
const distCache = new Map(), openDistStages = new Set();
let compareBaseline = null, pendingCompareBase = null;
function nextRoundName(base) {
  const m = base.match(/^(.*?)-r(\d+)$/), root = m ? m[1] : base;
  let n = m ? Number(m[2]) + 1 : 2;
  const existing = new Set(config?.projects || []);
  while (existing.has(`${root}-r${n}`) && n < 99) n++;
  return `${root}-r${n}`.slice(0, 80);
}
function enterTuneRescreen(targetIdx = null, overrides = null) {
  if (!current || !config) return;
  const prev = current, raw = prev.ingestion?.key || prev.dataset || "";
  const isMulti = raw.startsWith("multi:");
  const keys = isMulti ? raw.slice(6).split(",").map(k => "full:" + k) : [config.full[raw] ? "full:" + raw : (candidateLibraryCatalog()[matchLibraryIndexForProject(prev)]?.key || "full:pubchem")];
  pendingCompareBase = {
    name: prev.name, accepted: prev.counts.accepted || 0, waiting: prev.counts.waiting || 0,
    total: Object.values(prev.counts).reduce((a, b) => a + b, 0)
  };
  multiLibraryMode = isMulti; draftLibrarySelection = isMulti ? [...keys] : [];
  enterDraftMode(keys[0]);
  const lim = overrides?.rowLimit ?? prev.ingestion?.row_limit;
  if (Number.isInteger(lim) && lim >= 0) draftRowLimit = lim;
  rounds = prev.stages.map(s => copySettings(s.rule));
  if (overrides?.mutateRounds) overrides.mutateRounds(rounds);
  draftPick = prev.aiPick ? copySettings(prev.aiPick) : null;
  const inp = el("draftProjectName"); delete inp.dataset.autoName; delete inp.dataset.autoSuffix; inp.value = nextRoundName(prev.name);
  renderFunnelStage();
  if (Number.isInteger(targetIdx) && targetIdx >= 0 && targetIdx < rounds.length) openGateEditor(targetIdx);
  message(`已带入「${prev.name}」的库与全部滤网，修改阈值后点「开始筛选」即可快速重筛对比`);
}
function renderRescreenCompare() {
  const bar = el("rescreenCompareBar"); if (!bar) return;
  if (isDraftMode || !current || !compareBaseline || compareBaseline.target !== current.name) { bar.hidden = true; return; }
  const b = compareBaseline, acc = current.counts.accepted || 0, wait = current.counts.waiting || 0;
  bar.hidden = false;
  bar.replaceChildren(
    h("div", "cmp-deltas",
      cell("strong", `多轮重筛对比 · 相对「${b.name}」`),
      cell("span", `入选：${b.accepted.toLocaleString()} → ${acc.toLocaleString()}`),
      cell("span", `待算：${b.waiting.toLocaleString()} → ${wait.toLocaleString()}`)
    ),
    h("div", "cmp-actions",
      btnEl("切回上一轮", "mini-btn", () => select(b.name)),
      btnEl("继续收紧", "mini-btn accent-btn", () => enterTuneRescreen(0)),
      btnEl("关闭", "mini-btn", () => { compareBaseline = null; bar.hidden = true; })
    )
  );
}
async function loadDistData(projName) {
  const total = current ? Object.values(current.counts).reduce((a, b) => a + b, 0) : 0;
  const key = `${projName}|${total}|${current?.counts?.accepted || 0}|${current?.counts?.waiting || 0}`;
  if (distCache.has(key)) return distCache.get(key);
  const data = await request(endpoint("distributions", projName));
  distCache.set(key, data); if (distCache.size > 12) distCache.delete(distCache.keys().next().value);
  return data;
}
function renderDistSvg(dist, rule) {
  const bins = dist?.bins || []; if (!bins.length) return cell("small", "该层暂无可绘制的数值分布。", "muted-note");
  const W = 520, H = 114, padL = 32, padR = 12, padT = 10, padB = 22, pw = W - padL - padR, ph = H - padT - padB;
  const maxC = Math.max(1, ...bins.map(b => b.total || 0));
  const svg = svgNode("svg", { viewBox: `0 0 ${W} ${H}`, class: "stage-dist-svg", role: "img", "aria-label": `${rule.name} 分布直方图` });
  svg.append(svgNode("line", { x1: padL, y1: padT + ph, x2: W - padR, y2: padT + ph, stroke: "currentColor", "stroke-opacity": 0.25 }));
  const bw = pw / bins.length;
  bins.forEach((b, idx) => {
    const x = padL + idx * bw + 1, w = Math.max(2, bw - 2);
    const hPass = (b.passed / maxC) * ph, hRej = (b.rejected / maxC) * ph;
    const tip = b.label ? `${b.label}：通过 ${b.passed} / 淘汰 ${b.rejected}` : `[${fmtNum(b.x0, 3)}, ${fmtNum(b.x1, 3)}]：通过 ${b.passed} / 淘汰 ${b.rejected}`;
    if (hRej > 0) { const r = svgRect(x, padT + ph - hPass - hRej, w, hRej, "rgba(148,163,184,0.45)", 2); r.append(Object.assign(svgNode("title"), { textContent: tip })); svg.append(r); }
    if (hPass > 0) { const r = svgRect(x, padT + ph - hPass, w, hPass, "var(--accent,#0d9488)", 2); r.append(Object.assign(svgNode("title"), { textContent: tip })); svg.append(r); }
  });
  const dom = dist.domain;
  if (dom && dom[1] > dom[0]) {
    const sx = v => padL + ((v - dom[0]) / (dom[1] - dom[0])) * pw;
    for (const [lim, lbl] of [[rule.min, "下限"], [rule.max, "上限"]]) {
      if (lim == null || !Number.isFinite(lim) || lim < dom[0] || lim > dom[1]) continue;
      const lx = sx(lim);
      svg.append(svgNode("line", { x1: lx, y1: padT, x2: lx, y2: padT + ph, stroke: "#d97706", "stroke-width": 1.6, "stroke-dasharray": "4 3" }));
      svg.append(svgText({ x: Math.min(W - padR - 2, Math.max(padL + 2, lx + 3)), y: padT + 9, fill: "#d97706", "font-size": 10 }, `${lbl} ${fmtNum(lim, 3)}`));
    }
    svg.append(svgText({ x: padL, y: H - 5, fill: "currentColor", "fill-opacity": 0.65, "font-size": 10 }, fmtNum(dom[0], 3)));
    svg.append(svgText({ x: W - padR, y: H - 5, "text-anchor": "end", fill: "currentColor", "fill-opacity": 0.65, "font-size": 10 }, fmtNum(dom[1], 3)));
  }
  svg.append(svgText({ x: padL - 4, y: padT + 8, "text-anchor": "end", fill: "currentColor", "fill-opacity": 0.6, "font-size": 9 }, String(maxC)));
  return svg;
}
async function populateStageDist(drawer, stageIdx, projName) {
  drawer.replaceChildren(cell("small", "正在加载本层分布直方图…", "muted-note"));
  try {
    const data = await loadDistData(projName), item = data.stages?.[stageIdx];
    if (!drawer.isConnected || current?.name !== projName) return;
    const d = item?.dist;
    if (!d) return drawer.replaceChildren(cell("small", "本层尚无数值记录（可能待计算或全部被前序层淘汰）。", "muted-note"));
    const stats = `样本 ${d.count.toLocaleString()} · 通过 ${d.passedCount.toLocaleString()} · 均值 ${fmtNum(d.meanVal, 3)} · 中位数 ${fmtNum(d.medianVal, 3)} · 范围 [${fmtNum(d.minVal, 3)}, ${fmtNum(d.maxVal, 3)}]`;
    drawer.replaceChildren(
      h("div", "stage-dist-head", cell("span", stats),
        btnEl("收紧 / 调整本层阈值 →", "mini-btn accent-btn", e => { e.stopPropagation(); enterTuneRescreen(stageIdx); })),
      renderDistSvg(d, item.rule)
    );
  } catch (e) { drawer.replaceChildren(cell("small", e.message || "加载分布失败", "danger-text")); }
}
function renderFunnelGatesLive(stages, totalMols) {
  renderGates(stages, current.dataset, s => s.rule, (s, i, _n, baseW) => {
    const wPct = totalMols > 0 && s.entered > 0 ? Math.max(46, Math.min(88, 44 + 44 * Math.pow(s.entered / totalMols, 0.25))) : baseW;
    const distOpen = openDistStages.has(i);
    const right = [
      cell("span", `通过 ${s.passed.toLocaleString()}`, "gm-pass"),
      btnEl(distOpen ? "收起分布" : "分布", "mini-btn" + (distOpen ? " accent-btn" : ""), evt => {
        evt.stopPropagation();
        if (openDistStages.has(i)) openDistStages.delete(i); else openDistStages.add(i);
        renderFunnelGatesLive(current.stages, Object.values(current.counts).reduce((a, b) => a + b, 0));
      })
    ];
    if (s.missing > 0) right.push(btnEl("缺数据 " + s.missing.toLocaleString(), "mini-btn phase-missing", evt => {
      evt.stopPropagation(); molFilter.stage = i; el("clearStageFilter").hidden = false; el("clearStageFilter").textContent = "第 " + (i + 1) + " 轮分子 ✕";
      el("molStatePills").querySelector('[data-state="missing"]').click(); switchTab("molecules");
    }));
    if (s.rule.source === "phase" && s.invalid) right.push(cell("span", "无效 " + s.invalid.toLocaleString(), "gm-drop"));
    if (s.rejected > 0) right.push(cell("span", `淘汰 ${s.rejected.toLocaleString()}`, "gm-drop"));
    if (s.waiting > 0) right.push(cell("span", `待算 ${s.waiting.toLocaleString()}`, "gm-wait"));
    return {
      wPct, info: s, right,
      tags: [...(s.rule.source === "phase" ? [cell("span", s.rule.params?.estimate ? "含估算 " + s.estimated.toLocaleString() : "实测 / 导入", "gate-fast-tag")] : []),
        ...(s.reused > 0 ? [cell("span", `⚡ 免算直通 ${s.reused.toLocaleString()}`, "gate-fast-tag")] : []),
        ...(!s.reused && isVaultCachedRule(s.rule) ? [cell("span", "⚡ 自动入库免重算", "gate-fast-tag")] : [])],
      bind: gate => {
        gate.onmouseenter = evt => { const entered = s.entered || 0, pct = entered > 0 ? ((s.passed / entered) * 100).toFixed(1) + "%" : "等待前序轮次"; showTooltip(evt, [`第 ${i + 1} 轮 · ${s.rule.name}`, `筛选条件：${threshold(s.rule)}`, `进入本轮：${entered.toLocaleString()} 条（留存率 ${pct}）`, "点击查看该轮分子明细，或点右侧「分布」看直方图"]); };
        gate.onmousemove = moveTooltip; gate.onmouseleave = hideTooltip;
        gate.onclick = () => { molFilter.stage = i; molFilter.offset = 0; el("clearStageFilter").hidden = false; el("clearStageFilter").textContent = `第 ${i + 1} 轮分子 ✕`; switchTab("molecules"); };
        if (distOpen) {
          queueMicrotask(() => {
            const row = gate.closest(".stage-line"); if (!row) return;
            const drawer = h("div", "stage-dist-drawer"); drawer.style.setProperty("--gate-w", wPct.toFixed(1) + "%");
            row.after(drawer); populateStageDist(drawer, i, current.name);
          });
        }
      }
    };
  });
}

/* ===== Direct-Manipulation Gate Editor & Rules Management ===== */
function newGateRule(opt) { const r = copySettings(opt); if (r.source === "rdkit" && r.field === "element_count") r.name = r.params.element + " 原子数"; return r; }
const showGateSec = (id, on, fn) => { el(id).hidden = !on; if (on && fn) fn(); };
function openGateEditor(idx) {
  editingGateIdx = idx; renderFunnelGatesDraft();
  const r = rounds[idx], pop = el("gateEditor"); pop.hidden = false;
  el("gateEditorTitle").textContent = `配置第 ${idx + 1} 层滤网`;
  el("gateUpBtn").disabled = idx === 0; el("gateDownBtn").disabled = idx === rounds.length - 1; el("gateDelBtn").disabled = rounds.length <= 1;
  const opts = metricOptions(draftLibraryKey).filter(o => o.field === r.field || !manualMetric(o, draftLibraryKey) || el("supplementFile").files.length || draftLibraryKey === "upload");
  let matchIdx = opts.findIndex(o => o.source === r.source && o.field === r.field && o.field);
  if (matchIdx < 0 && r.source) matchIdx = opts.findIndex(o => o.source === r.source && !o.field);
  if (matchIdx < 0 && r.source) matchIdx = opts.push(copySettings(r)) - 1;
  const sel = el("gateMetricSelect"); sel.replaceChildren(); const groups = new Map();
  opts.forEach((o, n) => {
    const key = !o.field ? "自定义指标" : specFor(o)?.category || methodLabel(o, draftLibraryKey);
    if (!groups.has(key)) { const g = Object.assign(cell("optgroup"), { label: key }); groups.set(key, g); sel.append(g); }
    groups.get(key).append(new Option(o.name + (prettyUnit(o.unit) ? " · " + prettyUnit(o.unit) : ""), String(n)));
  });
  sel.value = String(Math.max(0, matchIdx));
  sel.onchange = () => { window.MolScreenFunnelFX?.triggerWave(2000); rounds[idx] = newGateRule(opts[Number(sel.value)]); openGateEditor(idx); };
  const chosen = opts[Number(sel.value)] || {}, isSmarts = r.source === "rdkit" && r.field === "smarts_match";
  el("gateMethod").textContent = methodHint(r, draftLibraryKey);
  showGateSec("gateCustomFields", !chosen.field, () => { el("gateCustomField").value = r.field || ""; el("gateCustomUnit").value = r.unit || ""; });
  showGateSec("phaseOptions", r.source === "phase", () => {
    const box = el("phaseEstimate"), upd = () => { el("phaseEstimateHint").textContent = box.checked ? "估算只用于初筛，结果单独标记。不适用的结构仍归入「缺数据」。" : "查不到的分子归入「缺数据」，不进入下一轮。"; };
    el("phaseHint").textContent = (r.field === "boiling_point_c" ? "常压沸点按 1 atm（760 mmHg）筛选，请勿填入减压值。" : "熔点按摄氏度筛选。") + "优先读取 CSV 的 " + r.field + " 列（仅填 °C 数值），留空时按分子结构查实测库。";
    box.checked = r.params?.estimate === true; upd();
    box.onchange = () => { r.params = { estimate: box.checked }; upd(); renderFunnelGatesDraft(); };
  });
  showGateSec("gateElementWrap", r.source === "rdkit" && r.field === "element_count", () => {
    const picker = el("gateElementSelect");
    picker.replaceChildren(...[...new Set(["O", "N", "F", "C", "H", "S", "P", "Cl", "Br", "I", "Li", "Na", "K", "Mg", "Zn", "B", "Si", ...config.elements])].map(s => new Option(s, s)));
    picker.value = r.params.element; picker.onchange = () => { r.params.element = picker.value; r.name = picker.value + " 原子数"; renderFunnelGatesDraft(); };
  });
  showGateSec("gateSmartsWrap", isSmarts, () => { el("gateSmartsInput").value = r.params?.smarts || ""; });
  showGateSec("gateIonWrap", r.field === "binding_energy");
  for (const b of el("gateIonWrap").querySelectorAll("[data-ion]")) {
    b.setAttribute("aria-pressed", String(b.dataset.ion === r.params?.ion));
    b.onclick = () => { window.MolScreenFunnelFX?.triggerWave(2000); r.params = { ...r.params, ion: b.dataset.ion }; r.name = b.textContent + " 配位结合能"; openGateEditor(idx); };
  }
  showGateSec("gateProtocolWrap", r.source === "external" && !isReference(r), () => {
    r.params ??= {}; if (!r.params.protocol || r.params.protocol === "DEMO_UNCONFIGURED") r.params.protocol = gaussianProtocol;
    el("gateProtocolInput").value = r.params.protocol;
    for (const b of el("gateProtocolWrap").querySelectorAll("[data-protocol]")) b.onclick = () => { window.MolScreenFunnelFX?.triggerWave(2000); el("gateProtocolInput").value = r.params.protocol = b.textContent; };
  });
  atlasParams(r, idx);
  const discrete = specFor(r) ? specFor(r).integer : r.source === "rdkit" && !["mol_wt", "crippen_logp", "tpsa", "esol_log_s"].includes(r.field);
  for (const inp of [el("gateMinInput"), el("gateMaxInput")]) {
    inp.step = discrete ? "1" : "any"; inp.min = specFor(r)?.bounds?.[0] ?? (discrete && r.field !== "formal_charge" ? "0" : ""); inp.max = specFor(r)?.bounds?.[1] ?? (isSmarts ? "1" : "");
  }
  const dispU = isSmarts ? "0/1" : prettyUnit(r.unit);
  el("gateMinLabel").firstChild.textContent = `下限 ≥ ${dispU ? "(" + dispU + ")" : ""}`; el("gateMaxLabel").firstChild.textContent = `上限 ≤ ${dispU ? "(" + dispU + ")" : ""}`;
  el("gateMinInput").value = r.min ?? ""; el("gateMaxInput").value = r.max ?? ""; el("gateAccelHint").hidden = !isVaultCachedRule(r);
  if (document.documentElement.lang === "en") requestAnimationFrame(() => { if (!pop.hidden) { const b = pop.getBoundingClientRect(); if (b.top < 116 || b.bottom > innerHeight - 12) pop.scrollIntoView({ block: "center", behavior: "instant" }); } });
}
function closeGateEditor() { editingGateIdx = null; el("gateEditor").hidden = true; if (isDraftMode) renderFunnelGatesDraft(); }
for (const [id, fn, redraw] of [
  ["gateCustomField", (r, v) => { r.field = v.trim(); r.name = v.trim() || "自定义指标"; }, true], ["gateCustomUnit", (r, v) => { r.unit = v.trim(); }, true],
  ["gateSmartsInput", (r, v) => { r.params = { ...r.params, smarts: v }; }, false], ["gateProtocolInput", (r, v) => { r.params = { ...r.params, protocol: v }; }, false],
  ["gateMinInput", (r, v) => { if (v === "") delete r.min; else r.min = Number(v); }, true], ["gateMaxInput", (r, v) => { if (v === "") delete r.max; else r.max = Number(v); }, true]
]) el(id).oninput = e => { if (editingGateIdx === null) return; window.MolScreenFunnelFX?.triggerWave(2000); fn(rounds[editingGateIdx], e.target.value); if (redraw) renderFunnelGatesDraft(); };

function reviseSteps(items, pick, index, delta) {
  const refs = r => r.source !== "local" ? [] : r.field === "formula" ? [...r.params.expression.matchAll(/\bs(\d+)\b/g)].map(m => Number(m[1]) - 1) : r.field === "relative" && /^s\d+$/.test(r.params.metric) ? [Number(r.params.metric.slice(1)) - 1] : [];
  const order = items.map((_, i) => i), dropped = new Set();
  if (delta === 0) {
    dropped.add(index); items.forEach((r, i) => { if (refs(r).some(j => dropped.has(j))) dropped.add(i); });
    const extra = [...dropped].slice(1);
    if (extra.length && !uiConfirm("以下轮次引用了要删除的指标，也会一起删除。\n" + extra.map(i => "第 " + (i + 1) + " 轮 · " + items[i].name).join("\n") + "\n确认删除？")) return;
    for (const i of [...dropped].sort((a, b) => b - a)) order.splice(i, 1);
  } else { const j = index + delta; if (j < 0 || j >= items.length) return; [order[index], order[j]] = [order[j], order[index]]; }
  const pos = new Map(order.map((old, i) => [old, i]));
  const rules = order.map((old, i) => {
    const r = copySettings(items[old]), remap = (_, n) => "s" + (pos.get(Number(n) - 1) + 1);
    if (refs(r).some(j => !pos.has(j) || pos.get(j) >= i)) throw Error("第 " + (old + 1) + " 轮依赖前面的指标，请将引用它的公式或参照放在后面。");
    if (r.source === "local" && r.field === "formula") r.params.expression = r.params.expression.replace(/\bs(\d+)\b/g, remap);
    if (r.source === "local" && r.field === "relative") r.params.metric = r.params.metric.replace(/^s(\d+)$/, remap);
    return r;
  });
  let next = pick ? copySettings(pick) : null;
  if (next?.goals.length) { next.goals = next.goals.filter(g => pos.has(g.stage - 1)).map(g => ({ ...g, stage: pos.get(g.stage - 1) + 1 })); if (!next.goals.length) next = null; }
  return { rules, pick: rules.length ? next : null, order };
}
function changeDraftStep(i, delta) {
  if (!isDraftMode || i == null) return;
  try {
    const next = reviseSteps(rounds, draftPick, i, delta); if (!next) return;
    if (!next.rules.length) return message("草稿至少需要保留一个指标。可直接更换本层指标。");
    window.MolScreenFunnelFX?.triggerWave(2000); rounds = next.rules; draftPick = next.pick;
    if (delta) openGateEditor(i + delta); else { closeGateEditor(); renderFunnelStage(); }
  } catch (e) { message(e.message); }
}
function parseRules(text, library = draftLibraryKey) {
  const a = JSON.parse(text); if (!Array.isArray(a) || !a.length) throw Error("请至少设置一层筛选滤网。");
  for (const [i, r] of a.entries()) {
    const fail = m => { throw Error("第 " + (i + 1) + " 层：" + m); };
    if (!r || !["rdkit", "column", "phase", "external", "local"].includes(r.source)) fail("请选择有效指标。");
    for (const k of ["name", "unit", "field"]) if (typeof r[k] !== "string" || !r[k].trim()) fail("请完整填写字段名与单位。");
    if (library === "full:qm9" && ["column", "external"].includes(r.source)) {
      const opt = config.qm9Options.find(o => o.field === r.field);
      if (opt && opt.unit !== r.unit) fail("QM9 的 " + r.field + " 单位应为 " + opt.unit + "，请重新选择指标。");
      if (opt && r.source === "external") fail("QM9 已提供该指标，请改选「QM9 · 已有 DFT」。自定义计算方案和库内方法可能不同。");
    }
    if (r.min == null && r.max == null) fail("请至少填写一个下限或上限。");
    for (const k of ["min", "max"]) if (k in r && r[k] != null) { r[k] = Number(r[k]); if (!Number.isFinite(r[k])) fail("阈值须为有限数字。"); }
    if (r.min != null && r.max != null && r.min > r.max) fail("下限不能大于上限。");
    if (r.source === "phase" && (r.min < -273.15 || r.max < -273.15)) fail("温度不能低于 −273.15 °C。");
    if (r.source === "rdkit" && r.field === "element_count" && !config.elements.includes(r.params?.element)) fail("请选择有效的元素符号。");
    if (r.field === "smarts_match" && r.source === "rdkit" && !r.params?.smarts?.trim()) fail("请填写 SMARTS 子结构表达式。");
  }
  return a;
}
async function copyProjectRules(name) {
  const data = await request(endpoint("project", name)), clean = (await atlasApi("check", { rules: parseRules(JSON.stringify(data.stages.map(s => copySettings(s.rule)))) })).rules;
  if (!isDraftMode) throw Error("请先新建筛选草稿");
  rounds = clean; draftPick = data.aiPick ? verifyPick(data.aiPick, clean.length) : null;
  closeGateEditor(); renderFunnelStage(); el("atlas").close();
  message(`已复制「${data.name}」的 ${clean.length} 层指标，请重新确认分子库与筛选规模`);
}
el("rulesFile").onchange = async e => { if (e.target.files?.[0]) el("rulesJsonText").value = await e.target.files[0].text(); };
async function createProjectRequest(name, rulesJson, file, catalogKey, hpcMode, rowLimit = 0, supplement = undefined, pick = null, selectedLibraries = []) {
  const form = new FormData(), extra = supplement === undefined && isDraftMode && catalogKey && catalogKey !== "demo" ? el("supplementFile").files[0] : supplement;
  form.append("rules", rulesJson); if (extra) form.append("supplement", extra); if (pick) form.append("aiPick", JSON.stringify(pick));
  form.append("hpc", hpcMode); if (file) form.append("library", file);
  if (selectedLibraries.length > 1) { form.append("full", JSON.stringify(selectedLibraries.map(k => k.replace(/^full:/, "")))); if (rowLimit > 0) form.append("rowLimit", String(rowLimit)); }
  else if (catalogKey?.startsWith("full:")) { form.append("full", catalogKey.slice(5)); if (rowLimit > 0) form.append("rowLimit", String(rowLimit)); }
  else if (catalogKey && catalogKey !== "demo" && catalogKey !== "upload") form.append("catalog", catalogKey);
  const data = await request(endpoint("create", name), { method: "POST", headers: { "X-MolScreen": "1" }, body: form }), ticket = ++serial;
  try { await loadConfig(); } catch { message("项目已创建，请刷新项目列表。"); }
  if (serial === ticket) render(data);
}

/* ===== Emergent 2D Tray & 60fps Optical Funnel Canvas ===== */
function structureUrl(smiles, size = "sm") { const p = new URLSearchParams({ smiles: smiles || "", theme: currentTheme(), size }); if (el("smartsHighlight")?.checked && current?.smartsHint) p.set("smarts", current.smartsHint); return "/api/structure?" + p.toString(); }
function refreshStructureImages() { for (const img of document.querySelectorAll("img[data-smiles]")) img.src = structureUrl(img.dataset.smiles, img.dataset.size || "sm"); if (activeModalMol && el("molModal").open) el("modalMolImg").src = structureUrl(activeModalMol.smiles, "lg"); }
function renderEmergentTrayDraft() {
  setText({ trayTitle: "产出分子预览区", traySubtitle: "启动筛选后，通过全部滤网的终筛分子将在此处实时呈现 2D 结构" }); el("goAllMolsBtn").hidden = !current;
  const demo = [["示例 · 乙二醇二甲醚", "COCCOC", 90.12, -0.03], ["示例 · 二乙醚", "CCOCC", 74.12, 1.03], ["示例 · 四氢呋喃", "C1CCOC1", 72.11, 0.60], ["示例 · 二甘醇二甲醚", "COCCOCCOC", 134.17, -0.02]];
  el("spoutMolStrip").replaceChildren(...demo.map(([id, smiles, mw, logp]) => buildMiniMolCard({ id, smiles, state: "accepted", props: { valid: true, mw, logp } }, true)));
}
function renderEmergentTrayLive(mols, acceptedCount) {
  el("goAllMolsBtn").hidden = false;
  setText({ trayTitle: acceptedCount > 0 ? `终筛入选分子 (${acceptedCount.toLocaleString()})` : "漏斗前沿候选分子", traySubtitle: acceptedCount > 0 ? "已通过全部筛选滤网的目标分子结构" : "计算完成后自动更新入选分子" });
  const tray = el("emergentTray"); tray.querySelector(".sim-guide-card")?.remove();
  const simIdx = current?.stages?.findIndex(s => s.rule?.field === "similarity") ?? -1;
  if (simIdx >= 0 && !scanIncomplete() && acceptedCount <= 10 && !(current?.counts?.waiting > 0)) {
    const simRule = current.stages[simIdx].rule, refSmi = simRule.params?.reference || "", lim = current.ingestion?.row_limit ?? 0;
    const acts = [];
    if ((simRule.min ?? 0) > 0.25) acts.push(btnEl("调低相似度至 ≥ 0.25 重筛", "mini-btn accent-btn", () => enterTuneRescreen(simIdx, { mutateRounds: rs => { if (rs[simIdx]) rs[simIdx].min = 0.25; } })));
    if (lim > 0 && lim < 500000) acts.push(btnEl("扩大扫描规模至 50 万条重筛", "mini-btn", () => enterTuneRescreen(simIdx, { rowLimit: 500000 })));
    if (refSmi) acts.push(btnEl("前往逆向设计衍生此参照分子 →", "mini-btn", () => location.assign("/design/?parent=" + encodeURIComponent(refSmi))));
    tray.querySelector(".tray-head").after(h("div", "sim-guide-card",
      cell("strong", `相似结构命中较少（当前仅 ${acceptedCount} 个）`),
      cell("span", "小分子含氟醚或特种结构在 5 万条抽样子集中较稀少，且 Morgan r=2 Tanimoto 对单基团变化掉分较快。建议调低相似度阈值、扩大分子库扫描规模，或直接用「逆向设计」围绕该参照分子定向衍生结构。"),
      h("div", "sim-guide-actions", ...acts)
    ));
  }
  el("spoutMolStrip").replaceChildren(...(mols.length ? mols.slice(0, 8).map(m => buildMiniMolCard(m, false)) : [cell("div", "正在等待候选分子流进入漏斗…", "empty-box")]));
}
function buildMiniMolCard(m, isSample) {
  const card = h("div", "mol-card",
    h("div", "mol-card-top", (isSample ? cell : literalText)("span", m.id, "mol-id"), cell("span", isSample ? "示意" : (labels[m.state] || m.state), `status-badge status-${m.state || "accepted"}`)),
    h("div", "mol-art", molThumb(m, "", isSample)),
    h("div", "mol-metrics-line", ...(m.props?.valid ? [cell("span", `MW ${m.props.mw}`), cell("span", `LogP ${m.props.logp}`)] : [cell("span", m.smiles || "构象记录")]))
  );
  if (!isSample) card.onclick = async () => {
    if (m.history) return openMolModal(m);
    const name = current.name;
    try { const data = await request("/api/molecules?" + new URLSearchParams({ name, id: m.id, limit: 1 })); if (current?.name === name && data.items[0]?.id === m.id && !el("molModal").open) openMolModal(data.items[0]); }
    catch (err) { message(err.message); }
  };
  return card;
}
function measureFunnelGeometry() {
  const stageEl = el("opticalStage"); if (!stageEl || el("panel-funnel").hidden) return null;
  const sr = stageEl.getBoundingClientRect(); if (sr.width < 40 || sr.height < 40) return null;
  const gateNodes = [...el("funnelGates").querySelectorAll(".funnel-gate")];
  const gates = gateNodes.map((g, idx) => {
    const r = g.getBoundingClientRect(); let passProb = 0.68, fastProb = 0;
    if (!isDraftMode && current?.stages?.[idx]) {
      const st = current.stages[idx];
      if (st.entered > 0 && (st.passed > 0 || st.rejected > 0)) passProb = Math.max(0.14, Math.min(0.95, st.passed / st.entered));
      else if (st.waiting > 0) passProb = 0.58;
      if (st.reused) fastProb = Math.min(1, st.reused / Math.max(1, st.entered));
    } else if (isDraftMode && isReference(rounds[idx])) fastProb = 0.18;
    return { y: (r.top + r.bottom) / 2 - sr.top, halfW: r.width / 2, passProb, fastProb, qc: isVaultCachedRule(isDraftMode ? rounds[idx] : current?.stages?.[idx]?.rule) };
  });
  const spoutRect = el("spoutCounter").getBoundingClientRect(), firstGate = gateNodes[0]?.getBoundingClientRect(), yMouth = 36;
  const ySpout = Math.max(yMouth + 120, spoutRect.top - sr.top + 8), cx = firstGate ? firstGate.left + firstGate.width / 2 - sr.left : sr.width / 2;
  const mouthHalfW = gates.length ? Math.min(sr.width * 0.44, gates[0].halfW * 1.08) : sr.width * 0.36, pr = el("libraryPills").children[activeSourcePillIndex]?.getBoundingClientRect();
  return { w: sr.width, h: sr.height, cx, srcX: pr ? Math.max(40, Math.min(sr.width - 40, (pr.left + pr.right) / 2 - sr.left)) : cx, yMouth, ySpout, mouthHalfW, spoutHalfW: 24, gates };
}
let measuredGeometry = null, measuredAt = -Infinity, rafId = 0;
function scheduleFunnelFrame() { if (window.MolScreenFunnelFX && !rafId && activeTab === "funnel" && !document.hidden) rafId = requestAnimationFrame(renderOpticalCanvas); }
function invalidateFunnelGeometry() { measuredGeometry = null; window.MolScreenFunnelFX?.requestRedraw(); }
function renderOpticalCanvas(now) {
  rafId = 0; const canvas = el("funnelCanvas");
  if (activeTab !== "funnel" || document.hidden) { measuredGeometry = null; return; }
  if (!measuredGeometry || now - measuredAt >= 100) { measuredGeometry = measureFunnelGeometry(); measuredAt = now; }
  const geo = measuredGeometry; if (!geo) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1), tw = Math.round(geo.w * dpr), th = Math.round(geo.h * dpr);
  if (canvas.width !== tw || canvas.height !== th) { canvas.width = tw; canvas.height = th; }
  const ctx = canvas.getContext("2d"); if (!ctx || !window.MolScreenFunnelFX) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, geo.w, geo.h);
  const project = isDraftMode ? null : current, stages = project?.stages || [], ingesting = project?.ingestion?.state === "running", dispatching = project?.dispatch?.state === "running";
  if (window.MolScreenFunnelFX.renderFrame(ctx, geo, {
    dark: currentTheme() === "dark", isDraft: isDraftMode, ingesting, dispatching, completed: !isDraftMode && !ingesting && !dispatching && !project?.counts?.waiting,
    waitingByStage: stages.map(s => s.waiting), reusedByStage: stages.map(s => s.reused), acceptedCount: project?.counts?.accepted || 0
  })) scheduleFunnelFrame();
}
window.MolScreenFunnelFX?.bindWake(scheduleFunnelFrame);
window.addEventListener("resize", invalidateFunnelGeometry);
document.addEventListener("visibilitychange", () => { if (!document.hidden) invalidateFunnelGeometry(); });
scheduleFunnelFrame();

/* ===== Full-Library Streaming Bar & TAB 2 Swift Charts Distributions ===== */
function recordScanPoint(projectName, total) {
  if (!scanTelemetry.has(projectName)) scanTelemetry.set(projectName, []);
  const arr = scanTelemetry.get(projectName), now = Date.now();
  if (!arr.length || arr.at(-1).total !== total || now - arr.at(-1).t > 4000) { arr.push({ t: now, total }); if (arr.length > 20) arr.shift(); }
  return arr;
}
function showProgress(s) {
  if (!isDraftMode && (s?.state === "running" || current?.dispatch?.state === "running")) scheduleFunnelFrame();
  el("coverage").hidden = !s || isDraftMode; if (!s) return;
  const states = { ready: "准备读取", running: "流式读取中", paused: "读取已暂停", error: "读取异常", complete: "全库入库完成" };
  const expected = s.expectedTotal || current?.expectedTotal || null, limitStr = s.row_limit ? ` / ${s.row_limit.toLocaleString()}` : "";
  const pct = s.state === "complete" ? 100 : expected ? Math.min(99.5, (s.total / expected) * 100) : s.parts > 0 ? Math.min(95, (s.part / s.parts) * 100 + Math.log10(s.total + 1) * 10) : 0;
  el("scanDot").className = "stream-dot" + (s.state === "running" ? " running" : "");
  el("scanBarFill").style.width = Math.max(s.total > 0 ? 4 : 0, pct).toFixed(1) + "%";
  el("progressText").textContent = `${states[s.state] || s.state} · 已扫描 ${s.total.toLocaleString()}${limitStr} 条` + (s.note ? ` · ${s.note}` : "");
  el("pauseScan").disabled = s.state !== "running" || cancellationPending();
  el("resumeScan").disabled = ["running", "complete"].includes(s.state) || cancellationPending();
  if (current?.name) {
    const hist = recordScanPoint(current.name, s.total);
    const rate = hist.length >= 2 && s.state === "running" ? Math.max(0, Math.round((hist.at(-1).total - hist.at(-2).total) / Math.max(0.2, (hist.at(-1).t - hist.at(-2).t) / 1000))) : 0;
    el("scanRateText").textContent = rate > 0 ? `${rate.toLocaleString()} 条/秒` : "";
  }
}
/* ===== Molecule 2D Studio & Detail Modal ===== */
function setMolViewMode(mode) {
  molViewMode = mode === "table" ? "table" : "grid"; prefs.setItem("molscreen-mol-view", molViewMode);
  el("viewGridBtn").classList.toggle("active", molViewMode === "grid"); el("viewTableBtn").classList.toggle("active", molViewMode === "table");
  el("molGrid").hidden = molViewMode !== "grid"; el("molTableWrap").hidden = molViewMode !== "table";
  molFilter.limit = molViewMode === "grid" ? 12 : 24; molFilter.offset = 0; if (current) fetchMolecules();
}
el("smartsHighlight").onchange = refreshStructureImages;
bindSeg("molStatePills", "state", state => { molFilter.state = state; molFilter.offset = 0; setSegActive("molStatePills", "state", state); if (current) fetchMolecules(); });
let searchTimer = null;
el("molSearch").oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { molFilter.q = el("molSearch").value.trim(); molFilter.offset = 0; if (current) fetchMolecules(); }, 200); };
async function fetchMolecules() {
  if (!current) return;
  const ticket = ++molSerial, params = new URLSearchParams({ name: current.name, state: molFilter.state, offset: String(molFilter.offset), limit: String(molFilter.limit) });
  if (molFilter.stage !== null) params.set("stage", String(molFilter.stage)); if (molFilter.q) params.set("q", molFilter.q);
  try { const data = await request("/api/molecules?" + params.toString()); if (ticket !== molSerial) return; molPageData = data; renderMoleculesStudio(data); }
  catch (e) { if (ticket === molSerial) { el("molCountBadge").textContent = uiText("请再次点击分子重试", "Select Molecules again to retry"); message(e.message); } }
}
function renderMoleculesStudio(data) {
  const { total, offset, limit, items } = data, start = total > 0 ? offset + 1 : 0, end = Math.min(total, offset + items.length);
  setText({ molCountBadge: total > 0 ? `共 ${total.toLocaleString()} 条候选 · 显示 ${start}–${end}` : "当前过滤条件下无分子", molPageInfo: `${Math.floor(offset / limit) + 1} / ${Math.max(1, Math.ceil(total / limit))}` });
  el("molPrev").disabled = offset <= 0; el("molNext").disabled = offset + limit >= total;
  el("molGrid").replaceChildren(...(items.length ? items.map(m => Object.assign(h("div", "mol-card",
    h("div", "mol-card-top", literalText("span", m.id, "mol-id"), cell("span", labels[m.state] || m.state, `status-badge status-${m.state}`)),
    h("div", "mol-art", molThumb(m)), cell("div", m.smiles || "—", "mol-smi"),
    h("div", "mol-metrics-line", ...(m.props?.valid ? [cell("span", `MW ${m.props.mw}`), cell("span", `LogP ${m.props.logp}`), cell("span", `TPSA ${m.props.tpsa}`)] : m.note ? [cell("span", m.note)] : []))
  ), { onclick: () => openMolModal(m) })) : [cell("div", "没有匹配的分子记录", "empty-box")]));
  el("mols").replaceChildren(...items.map(m => Object.assign(h("tr", "", h("td", "", molThumb(m, "table-thumb")), literalText("td", m.id), cell("td", m.smiles || "—"),
    cell("td", m.props?.valid ? `${m.props.formula} · MW ${m.props.mw} · LogP ${m.props.logp}` : "—"),
    h("td", "", cell("span", labels[m.state] || m.state, `status-badge status-${m.state}`)), cell("td", m.note || "—")), { onclick: () => openMolModal(m) })));
}
function openMolModal(m) {
  purchaseInfo(m.purchase); activeModalMol = m;
  setText({ modalMolId: m.id, modalMolState: labels[m.state] || m.state, modalMolSmiles: m.smiles || "—" });
  el("modalMolState").className = `status-badge status-${m.state}`; el("modalMolImg").src = structureUrl(m.smiles, "lg");
  const p = m.props;
  el("modalMolProps").replaceChildren(...propTiles(p?.valid ? [["分子式", p.formula], ["分子量", `${p.mw} g/mol`], ["Crippen log P", `${p.logp}`], ["极性表面积", `${p.tpsa} Å²`], ["重原子", `${p.atoms}`], ["环系", `${p.rings}`]] : [["拓扑结构", "无 SMILES 结构"]]));
  el("modalQm9").hidden = !m.qm9;
  if (m.qm9) {
    el("modalQm9Source").textContent = config.qm9Method + " · 能量由 Hartree 换算为 eV";
    el("modalQm9Props").replaceChildren(...propTiles([["homo_eV", "HOMO"], ["lumo_eV", "LUMO"], ["gap_eV", "能隙"], ["mu", "偶极矩"]].map(([f, t]) => [t, m.qm9[f] == null ? "—" : fmtNum(Number(m.qm9[f]), 4) + (f === "mu" ? " D" : " eV")])));
  }
  const rows = (m.history || []).map(hItem => {
    const u = prettyUnit(hItem.unit), nEl = cell("span", `${hItem.stage + 1}. ${hItem.name}`);
    if (hItem.origin) nEl.append(cell("small", hItem.origin, "phase-origin"));
    return h("div", "traj-row", nEl, cell("strong", `${fmtNum(hItem.value, 4)}${u ? " " + u : ""}`), cell("span", hItem.passed ? (window.MSDesign ? "已计算" : "通过") : "淘汰", `status-badge status-${hItem.passed ? "accepted" : "rejected"}`));
  });
  if (m.state === "missing" || (m.state === "invalid" && m.note)) rows.push(cell("div", m.note, "phase-options"));
  if (!rows.length) rows.push(cell("div", m.note ? `当前状态：${m.note}` : "等待首轮远程计算", "traj-row"));
  el("modalMolHistory").replaceChildren(...rows); el("molModal").showModal();
}

/* ===== TAB 4: Compute Control Center, Pairing Sheet & Cancellation ===== */
let workerProbeBusy = false;
const syncWorkerUI = () => { renderNavComputeStatus(); renderComputeTab(); window.MSDirectCompute?.sync?.(); if (!isDraftMode) renderFunnelStage(); };
async function probeWorker() {
  if (workerProbeBusy) return; workerProbeBusy = true;
  try { const prev = workerState, next = await request("/api/worker_status"); if (workerState !== prev) return; workerState = next; syncWorkerUI(); }
  catch (e) { if (!workerState) el("navNodeLabel").textContent = uiText("重新检测算力", "Check compute"); if (activeTab === "compute") message(e.message); }
  finally { workerProbeBusy = false; }
}
function renderNavComputeStatus() {
  if (!workerState) return;
  const dot = el("navNodeDot"), lbl = el("navNodeLabel"), st = current?.dispatch?.state;
  const [cls, txt] = st === "stopping" ? ["busy", "正在取消"] : st === "running" ? ["busy", "计算中"]
    : workerState.connected && workerState.remote ? ["online", workerState.activeTarget === "shared" ? "共享超算 · 在线" : `${workerState.activeTarget === "ssh" ? "个人 SSH" : "本机计算"} · ${workerState.remote.cpuCores} 核`]
    : workerState.configured ? ["offline", "算力未连通"] : ["", "连接算力"];
  dot.className = cls ? "status-dot " + cls : "status-dot"; lbl.textContent = txt;
}
function renderComputeTab() {
  if (!config) return;
  renderCancelControls(); renderComputeStage();
  const vault = current?.qcVault || config.qcVault, reused = current?.qcVault?.reusedTotal || current?.themolAcceleration?.reusedTotal || 0;
  setText({
    accelCacheCount: vault ? `${vault.moleculeCount.toLocaleString()} 组分子 · ${vault.propertyCount.toLocaleString()} 项指标` + (vault.sharedMoleculeCount ? `（含全站共享 ${vault.sharedMoleculeCount.toLocaleString()} 组）` : "") : "—",
    vaultCoverage: vault ? `轨道 ${vault.orbitalCount.toLocaleString()} · 偶极 ${vault.dipoleCount.toLocaleString()} · ESP ${vault.espCount.toLocaleString()}` + (vault.surfaceEspCount ? ` · 表面 MPI ${vault.surfaceEspCount.toLocaleString()}` : "") + ` · 结合能 ${vault.bindingCount.toLocaleString()}` : "—",
    accelProjectSaved: reused ? `免重算 ${reused.toLocaleString()} 次` : "自动待命", accelHitHeadline: reused ? `已省去 ${reused.toLocaleString()} 次量化计算` : "量化缓存引擎就绪", accelDiskFree: `${config.freeGB} GB`
  });
  if (!workerState) return;
  const activeTarget = workerState.activeTarget || "desktop", shared = workerState.shared;
  el("platformTarget").hidden = el("platformHint").hidden = !shared?.granted; el("platformTarget").disabled = el("pairPlatformTab").hidden = !shared?.ready;
  let hint = "";
  setText({ platformHint: hint, computeHeadline: ({ shared: "共享超算", ssh: "自有超算 · SSH 加速" })[activeTarget] || "本机计算", umaState: umaDescription(), computePairBtn: activeTarget === "ssh" ? "管理超算连接" : "接入自有超算" });
  el("umaState").hidden = activeTarget !== "desktop"; setSegActive("activeTargetSwitch", "target", activeTarget);

  const ch = workerState[activeTarget], setCard = (pillCls, pillTxt, t, d, tags = []) => { el("computeNodeBadge").className = pillCls; setText({ computeNodeBadge: pillTxt, computeNodeTitle: t, computeNodeDesc: d }); el("computeCapabilities").replaceChildren(...tags); };
  if (!ch?.configured) setCard("node-pill", "未配置", "尚未接入超算", "可随时切换到本机计算。");
  else if (!ch.connected) setCard("node-pill offline", "离线", activeTarget === "ssh" ? (workerState.settings.sshHost || "SSH 服务器") : "本机计算", ch.error || "连接未响应，请检查设备在线状态或防火墙设置。");
  else {
    const rem = ch.remote, rk = rem.engines?.rdkit, gs = rem.engines?.gaussian;
    const tags = activeTarget === "desktop"
      ? [...(rk?.available ? [cell("span", `RDKit 初筛最多 ${rk.workers} 线程`, "cap-tag ok")] : []), cell("span", "内置电荷库检索", "cap-tag ok"), cell("span", gs?.available ? `${gs.version} 就绪` : "Gaussian 未就绪", "cap-tag" + (gs?.available ? " ok" : ""))]
      : [cell("span", ({ direct: "SSH 后台直跑", slurm: "Slurm (sbatch)", pbs: "PBS (qsub)" })[rem.mode] || "SSH 直连", "cap-tag ok"), ...(rem.schedulers?.length ? [cell("span", `检出调度器: ${rem.schedulers.join(", ")}`, "cap-tag ok")] : [])];
    if (rem.engines?.multiwfn?.available) tags.push(cell("span", "Multiwfn 已就绪", "cap-tag ok"));
    setCard("node-pill online", "在线就绪", activeTarget === "desktop" ? "本机计算 · " + rem.cpuCores + " 个逻辑核" : `${rem.hostname} · ${rem.cpuCores} 核处理器`,
      activeTarget === "desktop" ? `${rem.os} · 本地直接运行。量化任务按分子顺序计算并自动写入本地缓存。` : `${rem.os} · 可用空间 ${rem.freeGB} GB · 单批推送 ${workerState.settings.batchSize.toLocaleString()} 条`, tags);
  }
  const disp = current?.dispatch, running = disp?.state === "running", next = waitingStage(), btn = el("dispatchBtn");
  btn.disabled = submittingStage || stageRunning() || next < 0 || scanIncomplete() || !workerState.connected;
  btn.textContent = submittingStage ? "提交中…" : cancellationPending() ? "等待停止确认" : running ? "正在计算…" : scanIncomplete() ? "请先完成分子库读取" : next < 0 ? "无待算任务" : !workerState.connected ? "请先连接算力" : "开始计算 · " + resourceName(activeTarget);
  const showDisp = disp && (running || cancellationPending() || disp.state === "cancelled" || (disp.state === "complete" && next < 0) || disp.state === "error" || (disp.state === "quota" && activeTarget === "shared"));
  el("dispatchBox").hidden = !showDisp;
  if (showDisp) {
    el("dispatchBarFill").style.width = (disp.batchTotal > 0 ? Math.min(100, (disp.batchCompleted / disp.batchTotal) * 100) : (disp.state === "complete" ? 100 : 0)).toFixed(1) + "%";
    setText({
      dispatchText: disp.state === "quota" && shared?.quota && !shared.quota.blocked ? "额度已可用，点击开始计算继续" : disp.state === "error" ? `执行异常：${disp.error}` : running ? `${disp.engine} (${disp.batchCompleted.toLocaleString()} / ${disp.batchTotal.toLocaleString()})` : `${disp.engine}${disp.note ? " · " + disp.note : ""}`,
      dispatchRateText: running && disp.rate > 0 ? `${disp.rate.toLocaleString()} 条/秒` : ""
    });
  }
}
bindSeg("activeTargetSwitch", "target", async target => {
  if (target !== "desktop") return openPairModal(target);
  try { workerState = await postJson("/api/worker_settings", { activeTarget: target }, { "X-MolScreen": "1" }); syncWorkerUI(); } catch (e) { message(e.message); }
});
const SSH_FIELDS = [
  ["wGaussianNproc", "gaussianNproc", 4, 1], ["wGaussianMem", "gaussianMemGB", 8, 1], ["wBatchSize", "batchSize", 10, 1], ["sHost", "sshHost", "", 0],
  ["sUser", "sshUser", "", 0], ["sPort", "sshPort", 22, 1], ["sMultiwfnExe", "sshMultiwfnExe", "", 0], ["sRemoteDir", "sshRemoteDir", "~/molscreen-jobs", 0],
  ["sPython", "sshPython", "python3", 0], ["sSchedArgs", "sshSchedulerArgs", "", 0], ["sExternalWorker", "sshExternalWorker", "", 0]
];
function setPairPane(tab) {
  pairPaneTab = tab === "shared" && workerState?.shared?.ready ? "shared" : tab === "ssh" ? "ssh" : "desktop";
  setSegActive("pairTabSwitch", "pairTab", pairPaneTab);
  el("pairPlatformPane").hidden = pairPaneTab !== "shared"; el("pairDesktopPane").hidden = pairPaneTab !== "desktop";
  el("pairSshPane").hidden = el("sshResources").hidden = el("testPairBtn").hidden = pairPaneTab !== "ssh";
  el("savePairBtn").textContent = ({ ssh: "保存并启用 SSH" })[pairPaneTab] || "使用本机计算";
  for (const f of document.querySelectorAll("#pairSshPane input, #sshResources input")) f.disabled = pairPaneTab !== "ssh";
  el("pairProbeBox").hidden = true; el("pairError").textContent = "";
}
bindSeg("pairTabSwitch", "pairTab", setPairPane);
bindSeg("sshModeSwitch", "sshMode", m => { sshExecMode = m; setSegActive("sshModeSwitch", "sshMode", m); });
function openPairModal(tab) { const s = workerState?.settings || config?.workerSettings || {}; setPairPane(tab || s.activeTarget || "desktop"); for (const [id, key, def] of SSH_FIELDS) el(id).value = s[key] || def; sshExecMode = s.sshMode || "direct"; setSegActive("sshModeSwitch", "sshMode", sshExecMode); el("pairModal").showModal(); }
function collectPairPayload() { if (pairPaneTab !== "ssh") return { activeTarget: pairPaneTab }; const p = { activeTarget: pairPaneTab, autoAdvance: false, sshMode: sshExecMode }; for (const [id, key, def, isNum] of SSH_FIELDS) p[key] = isNum ? Number(el(id).value || def) : el(id).value.trim(); return p; }
function renderPairProbeFeedback(st) {
  const box = el("pairProbeBox"), ch = st[pairPaneTab]; box.hidden = false;
  if (ch?.connected && ch.remote) { box.className = "probe-feedback"; box.textContent = `✓ 已连通 ${ch.remote.hostname}（${ch.remote.os} · ${ch.remote.cpuCores} 核 · 可用 ${ch.remote.freeGB} GB）`; }
  else { box.className = "probe-feedback fail"; box.textContent = `✕ 未能连通：${ch?.error || "请确认地址、密钥及防火墙设置"}`; }
}
el("pairForm").onsubmit = async e => {
  e.preventDefault(); el("savePairBtn").disabled = true; el("pairError").textContent = ""; el("pairProbeBox").hidden = true;
  try {
    const st = await postJson("/api/worker_settings", collectPairPayload(), { "X-MolScreen": "1" });
    if (!st.connected) return renderPairProbeFeedback(st);
    workerState = st; syncWorkerUI(); renderPairProbeFeedback(st); setTimeout(() => { if (el("pairModal").open) el("pairModal").close(); }, 550);
    message("已选择" + resourceName(st.activeTarget) + "，点击「开始计算」提交本轮");
  } catch (err) { el("pairError").textContent = err.message; } finally { el("savePairBtn").disabled = false; }
};
function cancellationPending() { return ["stopping", "cancel_failed"].includes(current?.dispatch?.state); }
function renderCancelControls() {
  const d = current?.dispatch, scanning = ["running", "ready"].includes(current?.ingestion?.state), retry = d?.state === "cancel_failed", pending = d?.state === "stopping", available = d?.state === "running" || scanning || pending || retry;
  for (const id of ["cancelTaskBtn", "stopDispatchBtn"]) { const b = el(id); b.hidden = !available || (isDraftMode && id === "cancelTaskBtn"); b.disabled = pending; b.textContent = pending ? "正在取消…" : retry ? "重试取消" : "取消任务"; }
  const status = el("cancelTaskStatus"); status.hidden = isDraftMode || !(pending || retry || d?.state === "cancelled"); status.textContent = status.hidden ? "" : d.engine; status.classList.toggle("danger-text", retry);
  if (available || !workerState) el("dispatchBtn").disabled = true;
  el("retry").disabled = available || !current?.counts?.failed;
}
async function cancelTask() {
  if (!current || current.dispatch?.state === "stopping") return;
  const { name, dispatch } = current, remote = ["ssh", "shared"].includes(dispatch?.target), action = dispatch?.state === "cancel_failed" ? "重试取消" : "取消任务";
  if (!uiConfirm(action + "「" + name + "」？\n将停止本项目的筛选和计算。已保存的结果会保留，未完成的分子可以继续计算。")) return;
  const ticket = ++serial; current.dispatch = { ...dispatch, state: "stopping", engine: "正在发送取消请求" }; renderCancelControls();
  try {
    const data = await request(endpoint("stop_dispatch", name) + "&quick=1" + (dispatch?.runId ? "&run=" + encodeURIComponent(dispatch.runId) : ""), { method: "POST", headers: { "X-MolScreen": "1" } });
    if (current?.name !== name || serial !== ticket) return;
    current.dispatch = data.dispatch; renderCancelControls();
    if (data.dispatch?.state === "stopping") syncWorkerUI(); else await select(name, false);
  } catch (error) {
    if (current?.name !== name || serial !== ticket) return;
    current.dispatch = dispatch; renderCancelControls(); message("未确认取消结果，请刷新查看。" + error.message); await select(name, false);
  }
}

/* ===== Main Project Lifecycle, Polling, Config & Boot ===== */
function render(data) {
  const sameProject = current?.name === data.name; current = data; scanPollSignature = dispatchPollSignature = ""; isDraftMode = false;
  const raw = data.ingestion?.key || data.dataset || "";
  multiLibraryMode = raw.startsWith("multi:"); draftLibrarySelection = multiLibraryMode ? raw.slice(6).split(",").map(k => "full:" + k) : [];
  if (multiLibraryMode) draftLibraryKey = draftLibrarySelection[0];
  if (!window.MSDesign) prefs.setItem("molscreen-project", data.name);
  el("smartsSwitchWrap").hidden = !data.smartsHint;
  el("molStatePills").querySelector('[data-state="missing"]').hidden = !data.stages.some(s => ["phase", "local"].includes(s.rule.source));
  el("tasks").disabled = !data.counts.waiting; el("retry").disabled = !data.counts.failed;
  if (!sameProject) {
    openDistStages.clear();
    molFilter = { state: "all", stage: null, q: "", offset: 0, limit: molViewMode === "grid" ? 12 : 24 };
    el("molSearch").value = ""; el("clearStageFilter").hidden = true; setSegActive("molStatePills", "state", "all");
  }
  renderFunnelStage(); renderNavComputeStatus(); renderComputeTab();
  ++molSerial;
  if (!sameProject) { molPageData = { total: 0, items: [] }; for (const id of ["molGrid", "mols"]) el(id).replaceChildren(); setText({ molCountBadge: "加载中…" }); }
  if (activeTab === "molecules") fetchMolecules();
  if (activeTab === "figure" && !window.MSDesign) window.MSFigureStudio?.activate({ mode: "forward", project: data.name });
}
async function select(name, openProject = true) {
  const ticket = ++serial;
  try { const data = await request(endpoint("project", name)); if (ticket === serial) { if (openProject) window.MolScreenFunnelFX?.triggerWave(2800); render(data); } }
  catch (e) { if (ticket === serial) message(e.message); }
}
const ACTION_MSGS = { retry: "失败分子已转为待算，请重新确认算力", collect: "计算回执已导入并推进筛选", pause: "已暂停流式读取", resume: "已继续流式读取", dispatch: "已提交本轮计算，下一个待算指标需单独确认" };
async function updateProjectAction(op, body) {
  if (!current) return;
  const name = current.name, ticket = ++serial;
  try {
    const data = await request(endpoint(op, name), { method: "POST", headers: op === "dispatch" ? { "Content-Type": "application/json" } : { "X-MolScreen": "1" }, body });
    if (ticket !== serial) return; render(data);
    if (data.dispatch?.state === "quota") { if (workerState?.shared && data.dispatch.quota) workerState.shared.quota = data.dispatch.quota; renderComputeTab(); return message(data.dispatch.engine); }
    if (op === "dispatch") { if (data.dispatch?.state === "error") return message(data.dispatch.error); switchTab("funnel"); document.querySelector('.stage-progress[data-stage="' + data.dispatch?.stage + '"]')?.scrollIntoView({ block: "center" }); }
    message(ACTION_MSGS[op] || "");
  } catch (e) { if (ticket === serial) message(e.message); }
}
el("results").onchange = async e => { const f = e.target.files?.[0]; if (f) await updateProjectAction("collect", f); e.target.value = ""; };
for (const b of document.querySelectorAll(".close")) b.onclick = () => b.closest("dialog")?.close();

let polling = false, dispatchPolling = false, scanPollSignature = "", dispatchPollSignature = "", heartbeatAt = Date.now();
setInterval(async () => {
  if (document.hidden || !workspaceReady) return;
  if (Date.now() - heartbeatAt > 30000) { heartbeatAt = Date.now(); request("/api/heartbeat").catch(() => {}); }
  if (["running", "stopping"].includes(current?.dispatch?.state) && !dispatchPolling) {
    const name = current.name, ticket = serial; dispatchPolling = true;
    try {
      const dp = await request(endpoint("dispatch_progress", name));
      if (current?.name === name && ticket === serial) {
        const prevB = current.dispatch?.batchesDone || 0, sig = JSON.stringify([dp.dispatch, dp.counts || null, dp.quota || null]), changed = sig !== dispatchPollSignature;
        dispatchPollSignature = sig; current.dispatch = dp.dispatch; if (dp.quota && workerState?.shared) workerState.shared.quota = dp.quota; if (dp.counts) current.counts = dp.counts;
        if (changed) { if (["quota", "cancelled", "cancel_failed"].includes(dp.dispatch?.state)) message(dp.dispatch.engine); syncWorkerUI(); }
        if (!isDraftMode && (!["running", "stopping"].includes(dp.dispatch?.state) || (dp.dispatch.batchesDone || 0) > prevB)) await select(name, false);
      }
    } catch {} finally { dispatchPolling = false; }
  }
  if (!current?.ingestion || polling || ["complete", "paused", "error"].includes(current.ingestion.state)) return;
  const name = current.name, scanTicket = serial; polling = true;
  try {
    const st = await request(endpoint("progress", name));
    if (current?.name === name && scanTicket === serial && st.state) {
      const sig = JSON.stringify(st); if (sig === scanPollSignature) return;
      scanPollSignature = sig; current.ingestion = st; if (st.counts) current.counts = st.counts;
      if (!isDraftMode) renderFunnelStage(); if (st.state === "complete" && !isDraftMode) await select(name, false);
    }
  } catch {} finally { polling = false; }
}, 2200);

async function loadConfig() { useConfig(await request("/api/config")); }
function useConfig(incoming) {
  if (!Array.isArray(incoming?.rules?.ether_tpsa) || !incoming.rules.ether_tpsa.length || !Array.isArray(incoming.projects) || !incoming.full || !Array.isArray(incoming.structureOptions))
    throw Error(uiText("配置不完整，请重试。", "Incomplete configuration. Please retry."));
  config = incoming; el("dir").textContent = config.directory;
  if (config.materials && !el("domain8")) {
    const menu = atlasSelect([["", "按研究方向填入示例…"], ...[
      ["高分子材料", "开环单体的聚合可行性，区分聚合热力学和聚合物 Tg"], ["绿色溶剂", "兼顾低挥发与溶解性，说明如何输入目标 Hansen 参数"],
      ["有机光电", "筛选强发光且单三重态能差小的有机发光体"], ["胶黏剂与涂层", "寻找多官能团环氧交联剂，比较环氧当量"],
      ["分离与吸附", "寻找耐湿气体分离膜，关注选择性和渗透通量"], ["催化与配体", "比较膦配体的配位位点与空间位阻"],
      ["热管理材料", "为相变蓄热筛选低挥发的储热介质"], ["有机储能", "比较有机正极的理论容量和氧化还原电位"]
    ].map(([n, g]) => ["请为" + n + "设计可编辑方案，目标是" + g + "。请解释各项理由与数据要求。", n])]);
    menu.id = "domain8"; menu.setAttribute("aria-label", "研究方向示例");
    menu.onchange = () => { if (!menu.value) return; const i = el("labText"); i.value = window.screenLabel(menu.value); i.dispatchEvent(new Event("input")); i.focus(); menu.value = ""; };
    el("labTools").before(menu);
    el("browseMetrics").after(atlasAction("查覆盖量", () => showCoverage(atlasDialog("离线表覆盖量", "按当前漏斗的条件统计。范围仅限内置物性和材料表，不含 PubChem 在线数据、项目补充表和模型推断。"), isDraftMode ? rounds : current?.stages.map(s => s.rule))));
  }
}

const bootPanel = el("workspaceBoot"), bootHeading = el("bootLabel"), bootDetail = el("bootDetail");
let bootRetried = false, bootPending = null, workspaceReady = false, bootTarget = null;
setText({ bootReload: uiText("重新加载", "Reload"), bootDraft: uiText("先进入新草稿", "Open a new draft"), bootRetry: uiText("重试", "Retry") });
function bootStatus(title, detail, failed = false) { bootHeading.textContent = title; bootDetail.textContent = detail; bootPanel.classList.toggle("bootFailure", failed); el("bootRetry").hidden = !failed; }
function finishWorkspace() {
  if (workspaceReady) return;
  workspaceReady = true; bootPending = null; bootPanel.hidden = true; document.body.classList.remove("starting"); document.dispatchEvent(new Event("workspace-ready"));
  if (location.hash === "#ssh") { switchTab("compute"); openPairModal("ssh"); history.replaceState(null, "", "/"); }
  const dcMatch = location.hash.match(/^#compute-job=([A-Za-z0-9_-]{3,80})$/);
  if (dcMatch) { switchTab("compute"); window.MSDirectCompute?.focus(dcMatch[1]); history.replaceState(null, "", "/"); }
  invalidateFunnelGeometry();
  if (!window.MSDesign && !window.MolScreenFunnelFX) loadOptional("/funnel_fx.js?v=1", () => { window.MolScreenFunnelFX?.bindWake(scheduleFunnelFrame); invalidateFunnelGeometry(); scheduleFunnelFrame(); }, () => { el("funnelCanvas").hidden = true; });
  if (!bootEnglish) loadLanguages();
  setTimeout(() => { if (activeTab !== "compute" && !workerState) probeWorker(); }, 450);
}
function openBlankWorkspace() {
  if (!config || workspaceReady) return;
  bootPending?.abort(); bootPending = null; current = null; multiLibraryMode = false;
  try { enterDraftMode("full:pubchem"); finishWorkspace(); }
  catch { config = null; bootTarget = null; bootRetried = true; el("bootDraft").hidden = true; bootStatus(uiText("无法打开新草稿", "Could not open a new draft"), uiText("请重试或重新加载页面。", "Retry or reload this page."), true); }
}
async function openWorkspace() {
  if (workspaceReady || bootPending) return;
  const attempt = new AbortController(); bootPending = attempt; const { signal } = attempt;
  try {
    if (!config) {
      bootStatus(uiText("正在载入筛选配置", "Loading screening settings"), uiText("正在获取分子库、指标和项目列表。", "Loading libraries, metrics and projects."));
      const [incoming] = await Promise.all([readWorkspace(bootRetried ? "/api/config?reload=" + Date.now() : "/api/config", 10500, signal, true, () => {
        if (!signal.aborted) bootStatus(uiText("正在重新连接", "Reconnecting"), uiText("正在重试读取配置，无需再次登录。", "Retrying your settings. You do not need to sign in again."));
      }), styleReady()]);
      if (signal.aborted) return; useConfig(incoming);
    }
    if (location.pathname === "/design/") { if (!window.MSDesign) throw Error("逆向设计组件加载失败，请刷新"); await MSDesign.boot(); return finishWorkspace(); }
    const incomingDraft = location.hash.match(/^#mcp-([a-zA-Z0-9_-]{43})$/);
    if (incomingDraft) {
      const data = await readWorkspace("/account/mcp/draft/" + incomingDraft[1], 12000, signal); if (signal.aborted) return;
      const imported = parseRules(JSON.stringify(data.rules), data.library);
      current = null; multiLibraryMode = false; draftLibrarySelection = []; enterDraftMode(data.library);
      rounds = imported; draftPick = null; renderFunnelStage(); finishWorkspace(); history.replaceState(null, "", "/");
      return message(uiText("已载入 MCP 草稿。请核对条件和筛选规模后再开始。", "MCP draft loaded. Check the rules and screening size before starting."));
    }
    if (!config.projects.length) return openBlankWorkspace();
    const saved = new URLSearchParams(location.search).get("project") || prefs.getItem("molscreen-project");
    bootTarget = config.projects.includes(saved) ? saved : config.projects[0]; el("bootDraft").hidden = false;
    bootStatus(uiText("正在打开项目", "Opening project"), bootTarget + uiText(" · 大型项目可能需要更多时间，也可以先进入新草稿。", " · Large projects can take longer. You can start a draft instead."));
    const data = await readWorkspace(endpoint("project", bootTarget), 30000, signal); if (signal.aborted) return;
    if (data?.name !== bootTarget || !Array.isArray(data.stages) || !data.counts) throw Error(uiText("项目数据不完整。", "Incomplete project data."));
    render(data); finishWorkspace();
  } catch (e) {
    if (signal.aborted || workspaceReady) return;
    attempt.abort(); bootPending = null; bootRetried = true;
    bootStatus(bootTarget ? uiText("项目未能打开", "Could not open project") : uiText("工作台未能加载", "Could not load workspace"), window.screenLabel(e.message), true);
    if (!config) el("bootDraft").hidden = true;
    if (!el("workspaceStyle").sheet && !Array.from(document.styleSheets).some(s => s.href?.includes("/style.css"))) el("bootRetry").onclick = () => location.reload();
  }
}
window.addEventListener("online", () => { if (!workspaceReady && !bootPending && bootPanel.classList.contains("bootFailure")) openWorkspace(); });

/* ===== Shared Static Button Bindings & Result Downloads ===== */
const openReport = () => current ? window.location.assign(endpoint("report", current.name)) : message("请先打开一个项目再导出结果");
const exportCurrentResults = () => window.MSDesign?.csv ? (current ? window.MSDesign.csv() : message("请先打开一个项目再导出结果")) : openReport();
async function openDftFilesModal(molId = "") {
  if (window.MSDesign?.openDftFiles) return current ? window.MSDesign.openDftFiles(molId) : message("请先打开一个项目再下载 DFT 文件");
  if (!current?.name) return message("请先打开一个项目再下载 DFT 文件");
  const proj = current.name, fmtB = n => n < 1024 ? n + " B" : n < 1048576 ? Math.ceil(n / 1024) + " KB" : (n / 1048576).toFixed(1) + " MB";
  let scopeMol = molId || "", offset = 0;
  const body = atlasDialog("Gaussian DFT 计算文件", "下载本项目已返回任务的 Gaussian 原始输入（.gjf）、输出日志（.log）及检查点文件（.chk / .fchk）。");
  const prefChk = Object.assign(document.createElement("input"), { type: "checkbox" });
  const prefMsg = cell("small", "");
  const prefRow = atlasRow(h("label", "toggle-inline", prefChk, cell("span", "保留新任务生成的 .chk 和 .fchk 检查点文件")),
    atlasAction("保存偏好", async () => { await postJson("/api/dft_settings", { checkpoints: prefChk.checked }); prefMsg.textContent = window.screenLabel("已保存归档偏好。"); }), prefMsg);
  const scopeRow = atlasRow(), packLink = Object.assign(cell("a", "打包下载全部 (.zip)", "accent-btn"), { download: "" });
  packLink.style.textDecoration = "none";
  const list = cell("div", null, "atlasList"), pageInfo = cell("span", "");
  const prevBtn = atlasAction("上一页", () => { offset = Math.max(0, offset - 25); loadPage(); });
  const nextBtn = atlasAction("下一页", () => { offset += 25; loadPage(); });
  body.append(prefRow, atlasRow(scopeRow, packLink, atlasAction("刷新", () => loadPage())), list, atlasRow(prevBtn, pageInfo, nextBtn));
  const dftUrl = (base, extra = "") => `${base}?name=${encodeURIComponent(proj)}${extra}`;
  const renderScope = () => {
    scopeRow.replaceChildren(
      atlasAction("本项目全部", () => { scopeMol = ""; offset = 0; renderScope(); loadPage(); }, !scopeMol),
      ...(molId ? [atlasAction(`仅当前分子 (${molId})`, () => { scopeMol = molId; offset = 0; renderScope(); loadPage(); }, !!scopeMol)] : [])
    );
    packLink.href = dftUrl("/api/dft_zip", "&all=1" + (scopeMol ? "&mol=" + encodeURIComponent(scopeMol) : ""));
  };
  const loadPage = async () => {
    list.replaceChildren(cell("p", "正在读取归档…", "muted-note"));
    try {
      const res = await request(dftUrl("/api/dft_files", (scopeMol ? "&mol=" + encodeURIComponent(scopeMol) : "") + "&offset=" + offset));
      const items = res.items || [];
      packLink.hidden = !items.some(v => v.size > 0);
      if (!items.length) list.replaceChildren(cell("p", "当前范围尚无已返回的 Gaussian DFT 计算任务归档。", "muted-note"));
      else list.replaceChildren(...items.map(v => {
        const zUrl = dftUrl("/api/dft_zip", "&task=" + encodeURIComponent(v.task));
        const dl = v.size ? Object.assign(cell("a", `ZIP · ${fmtB(v.size)}`, "quiet-btn"), { href: zUrl, download: "" }) : cell("span", v.failed ? "归档失败" : "无归档", "muted-note");
        dl.style.textDecoration = "none";
        const rowEl = h("div", "surface-card", h("div", "card-row-between", cell("b", `${v.mol} · 第 ${v.stage} 轮 ${v.field || "DFT"}`), dl));
        rowEl.style.padding = "10px 12px";
        if (v.checkpoints?.length) {
          const ck = atlasRow(...v.checkpoints.map(f => {
            const [step, base] = f.name.split("/"), a = Object.assign(cell("a", `${base} · #${step} (${fmtB(f.size)})`, "mini-btn"), { href: zUrl + "&file=" + encodeURIComponent(f.name), download: "" });
            a.style.textDecoration = "none"; return a;
          }));
          rowEl.append(ck);
        } else if (v.size) rowEl.append(cell("small", "ZIP 内含 job.gjf 与 job.log；本次未保存检查点文件。", "muted-note"));
        return rowEl;
      }));
      prevBtn.disabled = offset <= 0; nextBtn.disabled = !res.more;
      pageInfo.textContent = items.length ? `${offset + 1}–${offset + items.length}` : "";
    } catch (e) { list.replaceChildren(cell("p", e.message || String(e), "error-msg")); }
  };
  renderScope();
  try { const s = await request("/api/dft_settings"); prefChk.checked = !!s.checkpoints; } catch {}
  await loadPage();
}
bindClicks({
  themeToggle: () => applyTheme(currentTheme() === "dark" ? "light" : "dark"), goAllMolsBtn: () => { if (current) switchTab("molecules"); },
  projectTrigger: e => { e.stopPropagation(); toggleProjectPopover(); }, recommendedLibrariesBtn: selectRecommendedLibs,
  multiLibraryToggle: () => { multiLibraryMode = !multiLibraryMode; if (multiLibraryMode) selectRecommendedLibs(); else { draftLibrarySelection = []; refreshDraftLibrary(); } },
  newDraftBtn: () => { toggleProjectPopover(false); enterDraftMode(draftLibraryKey || "full:pubchem"); }, switchToDraftBtn: () => enterDraftMode(draftLibraryKey || "full:pubchem"),
  cancelDraftBtn: () => { pendingCompareBase = null; if (current) { isDraftMode = false; closeGateEditor(); render(current); } },
  tuneRescreenBtn: () => enterTuneRescreen(null),
  runDemoBtn: async () => { toggleProjectPopover(false); try { await createProjectRequest(window.screenLabel("库存示例") + "-" + Date.now().toString().slice(-6), JSON.stringify(config.rules.available), null, null, "jsonl"); message("已建立并完成库存示例筛选"); } catch (e) { message(e.message); } },
  backToStage: () => switchTab("funnel"), fastPreview: showFastForward, gateCloseBtn: closeGateEditor,
  gateUpBtn: () => changeDraftStep(editingGateIdx, -1), gateDownBtn: () => changeDraftStep(editingGateIdx, 1), gateDelBtn: () => changeDraftStep(editingGateIdx, 0),
  addGateBtn: e => { e.stopPropagation(); const opts = metricOptions(draftLibraryKey); window.MolScreenFunnelFX?.triggerWave(2000); rounds.push(newGateRule(opts.find(o => o.field && !rounds.some(r => r.field === o.field)) || opts[0])); renderFunnelStage(); openGateEditor(rounds.length - 1); },
  copyRulesBtn: () => {
    if (!isDraftMode || !config) return;
    const body = atlasDialog("复制历史指标", "只复制指标、参数、阈值和多目标设置；保留当前分子库、补充表与筛选规模，原项目不变");
    if (!config.projects.length) return body.append(cell("p", "暂无可复制的历史项目", "muted-note"));
    const search = atlasInput("", "搜索历史项目…"), list = cell("div", null, "atlasList"); search.setAttribute("aria-label", "搜索历史项目");
    const draw = () => { const q = search.value.trim().toLowerCase(), names = config.projects.filter(n => !q || n.toLowerCase().includes(q)); list.replaceChildren(...(names.length ? names.map(n => { const b = atlasAction("", () => copyProjectRules(n)); b.style.justifyContent = "space-between"; b.append(literalText("span", n), cell("small", "复制指标")); return b; }) : [cell("p", "没有匹配的历史项目", "muted-note")])); };
    search.oninput = draw; body.append(atlasLabel("历史项目", search), list); draw();
  },
  rawRulesBtn: () => { el("rulesJsonText").value = JSON.stringify(rounds, null, 2); el("jsonModalError").textContent = ""; el("jsonModal").showModal(); },
  applyJsonBtn: () => { try { rounds = parseRules(el("rulesJsonText").value); draftPick = null; el("jsonModal").close(); renderFunnelStage(); } catch (e) { el("jsonModalError").textContent = e.message; } },
  launchDraftBtn: async () => {
    const btn = el("launchDraftBtn"); btn.disabled = true;
    try {
      if (multiLibraryMode && draftLibrarySelection.length < 2) throw Error("多库模式请至少选择两个在线分子库");
      const cleanRounds = (await atlasApi("check", { rules: parseRules(JSON.stringify(rounds)) })).rules, name = (el("draftProjectName").value || "").trim();
      if (!name) throw Error("请输入筛选项目名称");
      let file = null; if (!multiLibraryMode && draftLibraryKey === "upload") { file = el("draftCsvFile").files?.[0]; if (!file) throw Error("请先选择要上传的本机 CSV 分子表"); }
      if (pendingCompareBase) { compareBaseline = { ...pendingCompareBase, target: name }; pendingCompareBase = null; } else compareBaseline = null;
      await createProjectRequest(name, JSON.stringify(cleanRounds), file, draftLibraryKey, "worker", (multiLibraryMode || draftLibraryKey.startsWith("full:")) ? draftRowLimit : 0, undefined, draftPick, multiLibraryMode ? draftLibrarySelection : []);
      if (draftPick) attachedPick = { name, options: draftPick }; draftPick = null; el("supplementFile").value = ""; closeGateEditor();
      message(waitingStage() >= 0 && !scanIncomplete() ? "初筛已完成，请在待算指标右侧点击「计算」" : "筛选项目已创建");
    } catch (e) { message(e.message); } finally { btn.disabled = false; }
  },
  pauseScan: () => updateProjectAction("pause"), resumeScan: () => updateProjectAction("resume"), refreshCounts: () => current && select(current.name),
  viewGridBtn: () => setMolViewMode("grid"), viewTableBtn: () => setMolViewMode("table"),
  clearStageFilter: () => { molFilter.stage = null; molFilter.offset = 0; el("clearStageFilter").hidden = true; if (current) fetchMolecules(); },
  molPrev: () => { if (molFilter.offset >= molFilter.limit) { molFilter.offset -= molFilter.limit; fetchMolecules(); } },
  molNext: () => { if (molFilter.offset + molFilter.limit < molPageData.total) { molFilter.offset += molFilter.limit; fetchMolecules(); } },
  copySmilesBtn: async () => { if (!activeModalMol?.smiles) return; try { await navigator.clipboard.writeText(activeModalMol.smiles); el("copySmilesBtn").textContent = "已复制"; setTimeout(() => { el("copySmilesBtn").textContent = "复制"; }, 1200); } catch {} },
  getKeyBtn: async () => { try { const r = await request("/api/worker_key", { method: "POST" }); el("keyWrap").hidden = false; el("sshPublicKey").value = r.publicKey; el("sshPublicKey").select(); } catch (e) { el("pairError").textContent = e.message; } },
  openPairBtn: () => openPairModal(), computePairBtn: () => openPairModal("ssh"),
  testPairBtn: async () => { el("pairError").textContent = ""; el("testPairBtn").disabled = true; try { renderPairProbeFeedback(await postJson("/api/worker_settings", { ...collectPairPayload(), testOnly: true })); } catch (e) { el("pairError").textContent = e.message; } finally { el("testPairBtn").disabled = false; } },
  dispatchBtn: async () => { const stage = waitingStage(); if (stage < 0 || submittingStage || stageRunning() || scanIncomplete() || !workerState?.connected) return; submittingStage = true; renderComputeTab(); try { await updateProjectAction("dispatch", JSON.stringify({ stage, target: workerState.activeTarget })); } finally { submittingStage = false; renderComputeTab(); } },
  stopDispatchBtn: cancelTask, cancelTaskBtn: cancelTask, pingWorkerBtn: probeWorker, retry: () => updateProjectAction("retry"),
  tasks: () => current && window.location.assign(endpoint("tasks", current.name)), report: openReport, funnelExportBtn: openReport,
  stageExportCsvBtn: exportCurrentResults, molExportCsvBtn: exportCurrentResults, computeExportCsvBtn: exportCurrentResults,
  stageDftFilesBtn: () => openDftFilesModal(""), molDftFilesBtn: () => openDftFilesModal(""), computeDftFilesBtn: () => openDftFilesModal(""),
  modalMolDftBtn: () => { const mid = activeModalMol?.id || ""; el("molModal").close(); openDftFilesModal(mid).catch(e => message(e.message)); },
  bootRetry: openWorkspace, bootDraft: openBlankWorkspace, atlasClose: () => el("atlas").close(), clearSupplement: () => { el("supplementFile").value = ""; },
  browseMetrics: () => atlasBrowse(), gateBrowse: () => atlasBrowse(editingGateIdx),
  pickOpen: () => showPick(current?.aiPick || (attachedPick?.name === current?.name ? attachedPick.options : null))
});

/* ===== Shared Metric Picker (Atlas), Multi-Objective Pick & Purchase Info ===== */
const atlasApi = (action, data = {}) => postJson("/api/catalog", { action, ...data });
const specFor = r => config?.catalogOptions?.find(o => o.field === r?.field && o.source === r.source);
function atlasMsg(t = "") { el("atlasMsg").textContent = t; el("atlasMsg").hidden = !t; }
function atlasAction(name, fn, active = false) {
  const b = btnEl(name, active ? "atlasPrimary" : "atlasBtn", async ev => {
    ev.stopPropagation(); b.disabled = true; atlasMsg();
    try { await fn(); } catch (e) { if (el("atlas").open) atlasMsg(e.message); else message(e.message); } finally { b.disabled = false; }
  }); return b;
}
function atlasDialog(name, detail) {
  const d = el("atlas"), body = el("atlasBody"); setText({ atlasTitle: name, atlasSub: detail }); atlasMsg();
  body.replaceChildren(); if (!d.open) d.showModal(); body.scrollTop = 0; return body;
}
function atlasRow(...nodes) { return h("div", "atlasRow", ...nodes); }
function atlasLabel(t, i) { const l = cell("label", t); l.append(i); return l; }
function atlasInput(value = "", placeholder = "", number = false) { return Object.assign(cell("input"), { type: number ? "number" : "text", value, placeholder, ...(number ? { step: "any" } : {}) }); }
function atlasSelect(items, value) { const s = cell("select"); for (const [k, l] of items) s.add(new Option(l, k)); if (value != null) s.value = value; return s; }
function atlasRule(o) {
  const r = copySettings(o); if (r.source === "external" && r.params?.protocol) r.params.protocol = gaussianProtocol;
  for (const k of ["coverage", "integer", "bounds", "category", "method", "pubCount"]) delete r[k]; return r;
}
const ATLAS_HINTS = {
  relative: "用候选值减去或除以参照值。前序量化层需要本人同方法缓存，分母为零单列缺失。", formula: "只支持四则运算和括号。引用此前轮次 s1、s2 或无参数结构指标。缺数据和除零单列。",
  ring_strain: "RSE 采用 Benson 型独立环增量的经验估算（kcal/mol），用于环开聚合单体的相对比较。稠环/桥环及大环仅近似；不是 MMFF 或 DFT 构象能量。无环分子为 0，大于 16 元环不支持。",
  poly_enthalpy: "ΔHp 单位 kJ/mol，放热为负。烯烃按文献基准与取代修正估算；常见内酯、内酰胺、环醚采用开环聚合文献典型值。不代表具体催化剂、浓度、温度或立构条件下的实测值；未识别支持位点时没有有效估算值。",
  sa_score: "Ertl SA 约 1 至 10，越高合成难度越大。", group_count: "按 SMARTS 的唯一原子集合计数。", pfas: "按全氟甲基或亚甲基结构匹配，不能代替法规认定。",
  calc_bde: "仅处理唯一匹配的非环单键。需要多个优化和频率任务。", calc_pair: "指定中性配对分子，单初始构型优化，未做 BSSE 校正。",
  softness: "S = 1/(IP − EA)，单位 eV⁻¹。", hardness: "η = (IP − EA)/2。", esp_balance: "ν = σ²+ σ²− / (σ²tot)²。",
  ghs: "读取 ghs_codes 或 PubChem 各来源报告的 H 代码并集。0 仅表示清单未列，未知单列。", supplier: "按供应商名字包含关键字匹配。", has_cas: "仅判断有无登记号记录。"
};
function atlasInfo(o) {
  const extra = ["auto_cp", "auto_k", "gas_cp", "est_dgp", "chi_h", "packing_v"].includes(o.field) ? "温度以 °C 输入，无需补充表。" : o.params?.temp_c != null ? "按温度匹配，超范围不外推。导入需 temperature_c。" : "";
  return [o.method, o.field + " · " + o.unit, o.coverage ? "离线 " + o.coverage.toLocaleString() + " 个结构" : "", o.pubCount ? "PubChem " + o.pubCount.toLocaleString() + " 个 CID" : "",
    extra, ATLAS_HINTS[o.field] || "", o.source === "external" ? "待算时须手动选择算力。" : "",
    o.category === "安全与环境" ? "GHS 汇总各来源，分类标记只提取阳性，结论可能有分歧。缺失不等于安全，请核对最新 SDS。" : ""].filter(Boolean).join("　");
}
async function showCoverage(d, rules) {
  const text = cell("p", "正在统计…"), f = n => typeof fmt === "function" ? fmt(n) : Number(n).toLocaleString(); d.append(text);
  try { const r = await atlasApi("coverage", { rules }); text.textContent = r.items.length ? r.items.map(([n, c]) => n + "　" + f(c) + " 个结构").join("　·　") + "。共同覆盖 " + f(r.common) + " 个结构，尚未与所选分子库求交。" : "当前条件未使用可统计的离线表。"; }
  catch (e) { text.textContent = e.message; }
}
function manualMetric(o, key) {
  const spec = specFor(o); if (!spec) return false;
  if (spec.method?.startsWith("需导入") || spec.field === "has_url") return true;
  const keys = String(key).replace(/^full:|^multi:/, "").split(",");
  if (o.field === "dipole_density") return !keys.every(k => ["qm9", "tmqm"].includes(k));
  return o.field === "transfer_dg" ? !keys.every(k => ["solquest_egp", "solquest_gdb17"].includes(k)) : false;
}
function atlasBrowse(index = null) {
  const key = isDraftMode ? draftLibraryKey : current?.dataset && config.full[current.dataset] ? "full:" + current.dataset : "full:pubchem";
  const opts = metricOptions(key).filter(o => o.field), group = o => specFor(o)?.category || methodLabel(o, key);
  const body = atlasDialog("指标库", opts.length + " 项可选 · " + (index != null ? "替换第 " + (index + 1) + " 层" : isDraftMode ? "追加到当前草稿" : "选中指标后新建草稿，原项目保持不变"));
  const cov = config.tables;
  if (cov?.cids) body.append(h("details", "atlasStats", cell("summary", "离线数据　" + cov.structures.toLocaleString() + " 个物性与环境表结构　·　" + cov.cids.toLocaleString() + " 个 PubChem CID"),
    cell("p", "PubChem 全库提供候选结构。按 CID 查询已整理的 GHS、闭杯闪点、自燃温度、黏度、蒸气压与表面张力注释。其他库可按 " + cov.mapped.toLocaleString() + " 个已核验的结构映射查询。各表有重叠，熔沸点表另计。"),
    cell("p", "每项显示的是可查记录数，实际命中还要匹配温度等条件。缺失单列，可在新建时导入补充表。GHS 按多个来源的报告汇总，未列出危害不能视为安全。")));
  const sourceMode = atlasSelect([["auto", "直接计算或查表"], ["manual", "仅需自备数据的指标"], ["all", "所有指标"]], key === "upload" || el("supplementFile").files.length ? "all" : "auto");
  sourceMode.id = "metricSource9"; sourceMode.setAttribute("aria-label", "指标数据来源");
  const q = atlasInput("", "搜索中文、英文、单位或字段，如 MPI、比热、Tg"), cats = atlasSelect([["", "全部分类"], ...[...new Set(opts.map(group))].map(g => [g, g])]), list = cell("div", null, "atlasList"), count = cell("small");
  const refresh = () => {
    list.replaceChildren(); const term = q.value.trim().toLowerCase();
    for (const o of opts) {
      if (sourceMode.value !== "all" && manualMetric(o, key) !== (sourceMode.value === "manual")) continue;
      const spec = specFor(o), detail = spec ? atlasInfo(spec) : methodHint(o, key);
      if (cats.value && group(o) !== cats.value || !(window.screenLabel(o.name) + " " + window.screenLabel(group(o)) + " " + o.name + " " + o.field + " " + group(o) + " " + detail).toLowerCase().includes(term)) continue;
      const b = atlasAction("", () => {
        el("atlas").close(); const wasDraft = isDraftMode; if (!wasDraft) enterDraftMode(key);
        const pos = index ?? (wasDraft ? rounds.length : 0); if (!wasDraft) rounds = [];
        rounds[pos] = newGateRule(o); renderFunnelStage(); openGateEditor(pos); el("gateEditor").scrollIntoView({ block: "nearest" });
      });
      b.title = detail; b.append(cell("b", o.name + "　" + prettyUnit(o.unit)), cell("small", group(o) + " · " + o.field),
        cell("span", spec ? [spec.method, spec.coverage ? spec.coverage.toLocaleString() + " 个结构" : "", spec.pubCount ? spec.pubCount.toLocaleString() + " 个 PubChem CID" : ""].filter(Boolean).join(" · ") : methodLabel(o, key)));
      list.append(b);
    }
    count.textContent = list.children.length + " 项匹配。结构与 PubChem CID 可能重叠，按全部温度统计。其他分子库仅匹配已核验的结构映射。";
  };
  body.append(atlasRow(q, cats, sourceMode), count, list); q.oninput = cats.onchange = sourceMode.onchange = refresh; refresh(); q.focus();
}
function atlasParams(r, idx) {
  const wrap = el("atlasParams"), o = specFor(r); wrap.replaceChildren(); wrap.hidden = !o; if (!o) return;
  r.params = { ...o.params, ...r.params }; const p = r.params, prev = rounds.slice(0, idx), unit = cell("small"), inputs = {};
  const calcUnit = async () => {
    if (!["formula", "relative"].includes(r.field)) return;
    const v = JSON.stringify(p);
    try { const ans = await atlasApi("unit", { rule: r, prev }); if (v !== JSON.stringify(p)) return; r.unit = ans.unit; unit.textContent = "结果单位　" + ans.unit; renderFunnelGatesDraft(); for (const [id, lbl] of [["gateMinLabel", "下限 ≥ "], ["gateMaxLabel", "上限 ≤ "]]) el(id).firstChild.textContent = lbl + ans.unit; }
    catch (e) { unit.textContent = e.message; }
  };
  let timer; const change = () => { renderFunnelGatesDraft(); clearTimeout(timer); timer = setTimeout(calcUnit, 330); };
  const names = {
    target_delta: "目标聚合物 δ (MPa½)", site_pattern: "配位原子 SMARTS", bond_length: "金属–配位原子距离 (Å)", entropy_p: "假设 ΔSp (J/mol·K)，请核对",
    conversion: "假设反应转化率 p (0–1)", solvent: "溶剂 SMILES", polymer: "选择目标聚合物", delta_d: "目标 δD (MPa½)", delta_p: "目标 δP (MPa½)",
    delta_h: "目标 δH (MPa½)", radius0: "溶解球 R₀ (MPa½)", donors: "配位元素（英文逗号）", electrons: "每分子电子数", from_sol: "起始溶剂",
    to_sol: "目标溶剂", temp_c: "温度 (°C)", element: "元素符号", code: "GHS H 代码", smarts: "SMARTS", text: "供应商关键字", reference: "参照 SMILES",
    expression: "公式", mode: "比较方式", metric: "比较指标", bond: r.field === "calc_bde" ? "断键 SMARTS" : "键标识（对应 bond 列）"
  };
  for (const k in o.params) {
    if (k === "protocol") continue;
    const numeric = typeof o.params[k] === "number";
    const i = k === "polymer" || k === "from_sol" || k === "to_sol" ? atlasSelect((k === "polymer" ? config.materials.polymers : config.materials.solvents).map(v => [v, v]), p[k])
      : k === "mode" ? atlasSelect([["difference", "候选 − 参照"], ["ratio", "候选 ÷ 参照"]], p[k])
      : k === "metric" ? atlasSelect([...prev.flatMap((x, n) => x.source === "column" || ["calc_bde", "calc_pair", "formula", "relative"].includes(x.field) ? [] : [["s" + (n + 1), "第 " + (n + 1) + " 层 · " + x.name]]), ...metricOptions().filter(x => x.source === "rdkit" && !Object.keys(x.params || {}).length).map(x => [x.field, x.name])], p[k])
      : atlasInput(p[k], "", numeric);
    i.oninput = () => { p[k] = numeric ? i.valueAsNumber : i.value.trim(); change(); };
    inputs[k] = i; wrap.append(atlasLabel(names[k] || k, i));
    if (k === "reference") {
      i.placeholder = "SMILES、CAS 号（如 16627-68-2）或名称（如 TTE）";
      const previewBox = h("div", "ref-resolve-preview"); previewBox.hidden = true;
      const showRefPreview = (smi, meta = "") => {
        if (!smi) { previewBox.hidden = true; return; }
        previewBox.hidden = false;
        previewBox.replaceChildren(Object.assign(cell("img"), { src: structureUrl(smi, "sm"), alt: smi }), h("div", "", cell("b", smi), ...(meta ? [cell("div", meta)] : [])));
      };
      if (p[k]) showRefPreview(p[k]);
      const doResolve = async () => {
        const qv = i.value.trim(); if (!qv) throw Error("请先输入 CAS 号、分子名称或 SMILES");
        const res = await atlasApi("resolve", { query: qv }), hit = res.items?.[0];
        if (!hit?.smi) throw Error("未找到匹配分子，请核对 CAS 号或直接输入 SMILES");
        i.value = hit.smi; i.oninput();
        const tag = [hit.title, hit.cas ? "CAS " + hit.cas : "", hit.source].filter(Boolean).join(" · ");
        showRefPreview(hit.smi, tag || "已解析规范 SMILES");
        message("已解析参照分子：" + (hit.title || qv) + " → " + hit.smi);
      };
      i.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); doResolve().catch(err => message(err.message)); } };
      wrap.append(atlasRow(
        atlasAction("解析 CAS/名称", doResolve, true),
        atlasAction("从项目选择", () => refPick(i)),
        atlasAction("绘制分子", () => refDraw(i))
      ), previewBox);
    }
  }
  if (r.field === "formula") {
    const i = inputs.expression, saved = atlasSelect([["", "我的公式"]]);
    const choose = atlasSelect([["", "插入指标或示例"], ...prev.map((x, j) => ["s" + (j + 1), "s" + (j + 1) + " " + x.name]), ["tpsa / labute_area", "示例 · 极性面积比例"], ...metricOptions().filter(x => x.source === "rdkit" && !Object.keys(x.params || {}).length).map(x => [x.field, x.name + " · " + x.field])]);
    choose.onchange = () => { if (!choose.value) return; i.setRangeText(choose.value, i.selectionStart, i.selectionEnd, "end"); choose.value = ""; i.focus(); i.oninput(); };
    const fill = data => { saved.options.length = 1; for (const [n, v] of data.saved) { const opt = new Option(n, v); opt.translate = false; opt.dataset.originalName = n; saved.add(opt); } };
    atlasApi("list").then(fill).catch(e => message(e.message));
    saved.onchange = () => { if (saved.value) { i.value = saved.value; r.name = saved.selectedOptions[0].text; i.oninput(); } };
    wrap.append(choose, saved, atlasRow(
      atlasAction("保存公式", async () => { const name = uiPrompt("输入公式名，同名将更新", r.name); if (!name) return; fill(await atlasApi("save", { name, expression: p.expression, prev })); r.name = name; renderFunnelGatesDraft(); message("公式已保存到当前账号"); }),
      atlasAction("删除所选", async () => { if (saved.value && uiConfirm("删除所选公式？")) fill(await atlasApi("remove", { name: saved.selectedOptions[0].dataset.originalName || saved.selectedOptions[0].text })); })));
  }
  wrap.append(unit); calcUnit();
}
function applyRef(i, s) { i.value = s; i.oninput(); el("atlas").close(); }
function refPick(i) {
  const body = atlasDialog("从项目选择", "仅查询本账号的项目，显示前 25 条匹配记录。"), project = atlasSelect(config.projects.map(n => [n, n]), current?.name), q = atlasInput("", "分子 ID 或 SMILES"), list = cell("div", null, "atlasList");
  project.translate = false;
  const find = async () => { const res = await atlasApi("reference", { name: project.value, q: q.value }); list.replaceChildren(...res.items.map(([id, s]) => atlasAction(id + " · " + s, () => applyRef(i, s)))); };
  body.append(atlasRow(project, q, atlasAction("查询", find, true)), list); if (project.value) find().catch(e => atlasMsg(e.message));
}
function refDraw(input) {
  if (window.MSMolEditor?.open) {
    return window.MSMolEditor.open("", smi => { input.value = smi; input.oninput?.(); });
  }
  message("结构编辑器尚未加载，请刷新页面重试");
}
function verifyPick(x, n) {
  if (!x || !["diverse", "scaffold", "cluster", "all", ...(config.materials ? ["weighted"] : [])].includes(x.mode) || !Array.isArray(x.goals || []) || (x.goals || []).length > 8) throw Error("精选模式或目标无效");
  const count = x.count ?? 20, cutoff = x.cutoff ?? 0.75;
  if (!Number.isInteger(count) || count < 1 || count > 500 || !Number.isFinite(cutoff) || cutoff < 0 || cutoff > 1) throw Error("请检查精选数量与相似度");
  const goals = (x.goals || []).map(g => {
    if (!Number.isInteger(g.stage) || g.stage < 1 || g.stage > n || !["min", "max", "target"].includes(g.direction) || (g.direction === "target" && !Number.isFinite(g.target))) throw Error("请核对目标轮次与方向");
    if (x.mode === "weighted" && (!Number.isFinite(g.weight ?? 1) || (g.weight ?? 1) <= 0 || (g.weight ?? 1) > 1000)) throw Error("权重需大于 0 且不超过 1000");
    return { stage: g.stage, direction: g.direction, target: g.target, ...(x.mode === "weighted" ? { weight: g.weight ?? 1 } : {}) };
  });
  return { mode: x.mode, count, cutoff, goals };
}
const pickNames = { weighted: "加权评分", all: "按入库顺序", diverse: "MaxMin 多样性", cluster: "相似性聚类", scaffold: "骨架分组" };
function umaDescription() {
  if (config?.umaStatus === "ready") return uiText("Meta UMA · 已就绪。适用分子在本机 Gaussian 优化前优先尝试几何预优化。", "Meta UMA is ready for geometry pre-optimization before eligible local Gaussian jobs.");
  if (config?.umaStatus === "unverified") return uiText("Meta UMA · 等待推理验证。当前沿用原计算流程。", "Meta UMA verification pending. Standard workflow active.");
  return uiText("Meta UMA · 等待管理员授权并下载权重。当前沿用原计算流程。", "Meta UMA is awaiting administrator activation. Standard workflow active.");
}
function showPick(pre = null) {
  if (!current || isDraftMode) throw Error("请选择已建项目");
  const snapshot = current, stages = snapshot.stages, body = atlasDialog("多目标与多样性", snapshot.name + " · 基于当前已入选分子，交互分析上限 10,000 条。不更改漏斗。");
  const mode = atlasSelect(Object.entries(pickNames).filter(([k]) => config.materials || k !== "weighted"), pre?.mode || "diverse");
  const count = atlasInput(pre?.count ?? 20, "", true), cut = atlasInput(pre?.cutoff ?? 0.75, "", true), settings = cell("div", null, "atlasGoals"), output = cell("div"), caption = cell("p");
  const controls = stages.map((s, i) => {
    const goal = pre?.goals?.find(g => g.stage === i + 1), select = atlasSelect([["", "仅约束"], ["min", "越小越好"], ["max", "越大越好"], ["target", "接近目标"]], goal?.direction || "");
    const target = atlasInput(goal?.target ?? "", "目标值", true), weight = atlasInput(goal?.weight ?? 1, "权重", true); weight.setAttribute("aria-label", "第 " + (i + 1) + " 轮权重");
    select.onchange = () => { target.hidden = select.value !== "target"; weight.hidden = mode.value !== "weighted" || !select.value; }; select.onchange();
    settings.append(atlasRow(cell("span", (i + 1) + "　" + s.rule.name + " (" + s.rule.unit + ")"), select, target, weight));
    return { select, target, weight };
  });
  const thresholdBox = atlasLabel("相似度阈值", cut);
  const captions = { weighted: "选择方向后填写权重。入选分子各项按最优至最差归一到 100–0 分，常量同分，接近目标按绝对偏差。按加权平均分排序，不取 Pareto 前沿。", all: "保持入库顺序。", diverse: "Morgan 指纹 + MaxMin，固定种子，优先覆盖结构差异。", cluster: "依次与已有代表比较，达到阈值即归入最相似组，每组取首个分子。", scaffold: "按 Murcko 骨架分组，无环分子按通用连接骨架分组，每组取首个。" };
  const describe = () => { thresholdBox.hidden = mode.value !== "cluster"; controls.forEach(c => c.select.onchange()); caption.textContent = captions[mode.value]; };
  mode.onchange = describe; describe();
  body.append(cell("p", "除加权评分外，先按选中的方向取 Pareto 前沿，再精选代表。只保留已有阈值时直接精选。"), settings,
    atlasRow(atlasLabel("代表选择", mode), atlasLabel("最多保留 1–500 个", count), thresholdBox), caption,
    atlasAction("运行精选", async () => {
      const goals = controls.flatMap(({ select, target, weight }, i) => select.value ? [{ stage: i + 1, weight: weight.valueAsNumber, direction: select.value, target: target.valueAsNumber }] : []);
      const opts = verifyPick({ goals, mode: mode.value, count: count.valueAsNumber, cutoff: cut.valueAsNumber }, stages.length);
      output.replaceChildren(cell("p", "正在分析…"));
      const res = await atlasApi("pick", { name: snapshot.name, ...opts }), weighted = opts.mode === "weighted";
      const titles = ["id", "smiles", ...(weighted ? ["加权评分"] : []), "分组", "组内数量", ...res.labels, "cas", "supplier", "in_stock", "purity_pct", "price_cny_g", "quote_date", "product_url"];
      const vals = res.rows.map(v => [v.id, v.smiles, ...(weighted ? [v.score] : []), v.group, v.groupSize, ...v.values, ...titles.slice(-7).map(k => v.purchase[k] ?? "")]);
      output.replaceChildren(cell("p", "入选 " + res.total + (weighted ? " → 加权评分" : goals.length ? " → Pareto 前沿 " + res.front : "") + (res.groups ? " → " + res.groups + " 组" : "") + " → 代表 " + vals.length + " 个，跳过无效结构 " + res.skipped + " 个。"),
        atlasAction("下载代表分子 CSV", () => downloadBlob("\ufeff" + [titles.map(window.screenLabel), ...vals].map(r => r.map(x => { const t = String(x); return '"' + (typeof x === "string" && /^\s*[=+@-]/.test(t) ? "'" : "") + t.replaceAll('"', '""') + '"'; }).join(",")).join("\r\n"), "text/csv", snapshot.name + window.screenLabel("-精选.csv"))));
      if (goals.length >= 2) {
        const [a, b] = goals, svg = svgNode("svg", { viewBox: "0 0 500 180", class: "atlasPlot" }), axis = g => { const v = res.rows.map(r => r.values[g.stage - 1]), lo = Math.min(...v), hi = Math.max(...v); return v.map(x => hi === lo ? 0.5 : (x - lo) / (hi - lo)); };
        const xs = axis(a), ys = axis(b);
        res.rows.forEach((v, i) => { const pt = svgNode("circle", { cx: 15 + 470 * xs[i], cy: 165 - 150 * ys[i], r: 4, fill: "var(--accent)", opacity: 0.76 }); pt.append(Object.assign(svgNode("title"), { textContent: v.id + "　" + v.values[a.stage - 1] + " / " + v.values[b.stage - 1] })); svg.append(pt); });
        output.append(cell("small", "代表分子 · 横轴 " + res.labels[a.stage - 1] + "　纵轴 " + res.labels[b.stage - 1]), svg);
      }
      const list = cell("div", null, "atlasList");
      for (const v of res.rows) {
        const t = h("div", "atlasResult", Object.assign(cell("img"), { loading: "lazy", decoding: "async", alt: "", src: structureUrl(v.smiles) }), cell("b", v.id + (weighted ? " · " + v.score + " 分" : "")), cell("small", v.smiles), cell("small", (res.groups ? "组内 " + v.groupSize + " 个　" : "") + v.values.map(x => fmtNum(x, 3)).join(" / ")));
        if (config.materials) for (const engine of (config.umaStatus === "ready" ? ["uma", "ani"] : ["ani"])) {
          const uma = engine === "uma", ename = uma ? "Meta UMA" : "ANI-2x";
          t.append(atlasAction(ename + uiText(" 构象复筛", " conformers"), async () => {
            const panel = cell("div", null, "aniResults"); t.querySelector(".aniResults")?.remove(); t.append(panel);
            panel.append(cell("small", ename + uiText(" · 正在比较构象…", " · Comparing conformers…")));
            try {
              const rows = await atlasApi(engine, { name: snapshot.name, id: v.id });
              panel.replaceChildren(cell("small", (uma ? "UMA-S-1.2.1 · OMol · ETKDG + MMFF/UFF" : "ANI-2x · ETKDG + MMFF") + uiText(" · 仅比较此分子内构象。相对能量 kcal/mol，最大力 eV/Å。", " · Same molecule only. Relative energy in kcal/mol, maximum force in eV/Å.")));
              for (const c of rows.rows) panel.append(atlasAction("#" + c.id + "　ΔE " + c.delta + "　Fmax " + c.maxForce + "　↓ XYZ", () => downloadBlob(c.xyz, "text/plain", engine + "-conformer-" + c.id + ".xyz")));
            } catch (e) { panel.replaceChildren(cell("small", e.message)); }
          }, uma));
        }
        list.append(t);
      }
      if (config.materials) output.append(cell("p", umaDescription() + (config.umaStatus === "ready" ? uiText(" 构象复筛限无形式电荷的单一闭壳层分子，≤32 重原子，限 H/C/N/O/F/Si/P/S/Cl/Br/I。", " Conformer screening supports single closed-shell molecules without formal charges, ≤32 heavy atoms, H/C/N/O/F/Si/P/S/Cl/Br/I.") : "")),
        cell("p", "按需点击 ANI-2x，在平台 CPU 上为单个分子比较最多 6 个构象。仅限中性闭壳层 H/C/N/O/F/S/Cl，最多 32 个重原子。结果不写入 DFT 缓存。"));
      output.append(list); output.scrollIntoView({ block: "start" });
    }, true), output);
}
function purchaseInfo(p) {
  const box = el("purchaseInfo"); box.replaceChildren(); box.hidden = !p || !Object.keys(p).length; if (box.hidden) return;
  for (const [k, l] of Object.entries({ cas: "CAS", supplier: "供应商", in_stock: "现货（1 有，0 无）", purity_pct: "纯度 (%)", price_cny_g: "价格 (元/g)", quote_date: "报价日期" })) if (p[k]) box.append(cell("div", l + "　" + p[k]));
  if (p.product_url && /^https:\/\//i.test(p.product_url)) box.append(Object.assign(cell("a", "打开供应商链接 ↗"), { href: p.product_url, rel: "noopener noreferrer", target: "_blank" }));
}

/* ===== AI Assistant Drawer (#lab) ===== */
;(() => {
  const lab = el("lab"), title = t => cell("div", t, "labTitle"), note = t => cell("small", t), card = () => cell("div", null, "labCard");
  const row = (...items) => h("div", "labRow", ...items), msg = t => { el("labMsg").hidden = !t; el("labMsg").textContent = t || ""; }, post = (op, data) => postJson("/api/" + op, data);
  const btn = (t, fn, primary = false) => btnEl(t, primary ? "labPrimary" : "", async ev => { const b = ev.currentTarget; b.disabled = true; msg(""); try { await fn(); } catch (e) { msg(e.message); } finally { b.disabled = false; } });
  const input = (t, type = "text", value = "") => {
    const box = cell("label", t), i = Object.assign(cell("input"), { type, value, autocomplete: type === "password" ? "new-password" : "off" });
    if (type === "checkbox") { i.checked = !!value; box.prepend(i); } else box.append(i); return { box, i };
  };
  const paneNames = ["ask", "inspect", "files", "api"], start = el("aiStart"), textBox = el("labText");
  let state = null, tab = "ask", ticket = 0, pending = false, creating = false, lastContext = "";
  const platformLabel = p => p;
  const sourceName = src => src.keys.map(k => candidateLibraryCatalog().find(x => x.key === k)?.title || k).join(" + ");
  const context = () => { el("labContext").translate = isDraftMode || !current; el("labContext").textContent = isDraftMode ? "筛选草稿 · " + sourceName(freezeSource()) : current?.name || "工作台"; };
  async function show(which) {
    tab = which; const tick = ++ticket; msg(""); context();
    for (const n of paneNames) el(n).hidden = n !== which;
    for (const b of lab.querySelectorAll("nav button")) b.setAttribute("aria-pressed", String(which === b.dataset.pane));
    el("labBody").scrollTop = 0; if (which !== "api") el("api").replaceChildren();
    try {
      if (which === "inspect") return inspect(); if (which === "files") return await filePane();
      if (which !== "ask" || !state) { if (which !== "ask") el(which).replaceChildren(note("正在读取…")); const next = await request("/api/copilot"); if (tick !== ticket) return; state = next; modes(); }
      if (which === "api") settingsPane();
    } catch (e) { msg(e.message); }
  }
  const open = which => { document.body.classList.add("with-assistant"); el("labOpen").hidden = true; el("labOpen").setAttribute("aria-expanded", "true"); lab.hidden = false; show(which); };
  const close = () => { document.body.classList.remove("with-assistant"); ticket++; lab.hidden = true; el("labOpen").hidden = false; el("labOpen").setAttribute("aria-expanded", "false"); el("api").replaceChildren(); el("labOpen").focus(); };
  el("labOpen").onclick = () => open(tab); el("labClose").onclick = close; lab.onkeydown = e => { if (e.key === "Escape") close(); };
  for (const b of lab.querySelectorAll("nav button")) b.onclick = () => show(b.dataset.pane);
  const smallScreen = matchMedia("(max-width:680px)");
  const placeAssistant = () => { const opener = el("labOpen"); if (smallScreen.matches && document.documentElement.lang === "en") { opener.setAttribute("aria-label", "Open AI assistant"); document.querySelector(".nav-right").prepend(opener); } else { opener.removeAttribute("aria-label"); lab.before(opener); } };
  if (smallScreen.addEventListener) smallScreen.addEventListener("change", placeAssistant); else smallScreen.addListener?.(placeAssistant);
  document.addEventListener("molscreen-language", placeAssistant); placeAssistant();

  function modes() {
    const mode = el("labMode"), old = mode.value; mode.replaceChildren();
    const cfg = state.personal || {};
    const provs = [...new Set([...(cfg.ready ? [cfg.provider] : []), ...Object.keys(cfg.saved || {})])].filter(Boolean);
    if (!provs.length) mode.add(new Option(uiText("未配置 API", "No API configured"), "personal"));
    else for (const p of provs) mode.add(new Option(p + (cfg.saved?.[p]?.model ? " · " + cfg.saved[p].model : ""), "personal:" + p));
    if ([...mode.options].some(o => o.value === old)) mode.value = old; mode.onchange();
  }
  el("labMode").onchange = () => {
    if (!state) return;
    const model = state.personal || {}, blocked = !model.ready;
    el("labSend").disabled = blocked || pending || creating; aiScope(); el("labSend").textContent = pending ? "回答中…" : "仅提问";
    el("labHint").textContent = !model.ready ? "尚未配置模型 API，请在「API 设置」填写密钥或设置环境变量（如 DEEPSEEK_API_KEY / OPENAI_API_KEY）。"
      : "使用你的个人 API 或本机兼容端点。仅发送问题、库名与指标目录，不发送本地文件内容。";
  };
  function freezeSource() {
    const raw = current?.ingestion?.key || current?.dataset, active = isDraftMode || !current ? draftLibraryKey : config?.full[raw] ? "full:" + raw : candidateLibraryCatalog()[matchLibraryIndexForProject(current)]?.key;
    let keys = active ? [active] : []; if (isDraftMode && multiLibraryMode) keys = [...draftLibrarySelection]; else if (!isDraftMode && raw?.startsWith("multi:")) keys = raw.slice(6).split(",").map(k => "full:" + k);
    const key = keys[0];
    return { key, keys, file: key === "upload" && isDraftMode ? el("draftCsvFile").files[0] : null, supplement: isDraftMode ? el("supplementFile").files[0] : null, project: isDraftMode ? null : current?.name };
  }
  function requireSource(src) {
    const now = freezeSource();
    if (src.project !== now.project || src.keys.join() !== now.keys.join() || src.file !== now.file || src.supplement !== now.supplement) throw Error("漏斗中的项目、分子库或文件已变化，请按当前选择重新设计。");
    if (src.key === "upload" && !src.file) throw Error("请先在漏斗草稿中选择 CSV 文件。"); if (!src.keys.length) throw Error("请在漏斗页选择分子库。");
  }
  function aiScope() {
    if (!config) return; const src = freezeSource(); start.disabled = pending || creating || !state || el("labSend").disabled;
    el("aiScopeNote").textContent = src.key === "upload" && !src.file ? "请在漏斗草稿中选择 CSV 文件，或切换分子库。" : "方案沿用漏斗设置，可编辑后再筛选。";
  }
  async function askModel(src, action, scope, question) {
    try {
      const extra = !!src.supplement, marker = uiText("[ZH]", "[EN]");
      if (Array.from(question).length + marker.length <= 2000) question = marker + question;
      if (state.funnelProfiles) {
        const library = src.keys.length === 1 ? src.key : "multi:" + src.keys.map(k => k.slice(5)).join(",");
        if (!src.keys.length || src.keys.length > 8 || src.keys.some(k => !state.funnelProfiles.includes(k))) throw Error("请在漏斗页核对分子库，最多可选 8 个在线库。");
        return await post("copilot", { action, scope, question, library, extra, review: true });
      }
      const native = src.keys.length === 1 && ["full:pubchem", "full:qm9", "full:pcqm", "full:coconut", "full:moses", "upload"].includes(src.key);
      if (!native) {
        const names = src.keys.map(k => candidateLibraryCatalog().find(x => x.key === k)?.title);
        if (!names.length || names.some(x => !x)) throw Error("请在漏斗页确认分子库。");
        question = "【漏斗来源】" + names.join(" + ") + "（通用结构指标" + (extra ? "，已选补充表" : "，未选补充表") + "）\n" + question;
      }
      return await post("copilot", { action, scope, question, library: native ? src.key : "upload", extra, review: true });
    } catch (error) { throw error; }
  }
  const setBusy = v => { creating = v; for (const b of [...el("labExamples").children, ...el("labTools").querySelectorAll("button")]) b.disabled = v; textBox.readOnly = v; el("labMode").disabled = v; if (state) el("labMode").onchange(); };
  const designStatus = t => { start.textContent = t || "AI 设计方案"; el("labAnswer").setAttribute("aria-busy", String(!!t)); };

  const localizedReasons = new WeakMap(), issuePanels = new WeakMap();
  function renderReason(node) {
    const why = localizedReasons.get(node); if (!why) return;
    const en = document.documentElement.lang === "en", parts = why.text.split(/\s*(?:\|\||｜｜)\s*/).map(v => v.replace(/^(?:EN|ZH|English|中文)\s*[:：]\s*/i, "").trim()).filter(Boolean);
    const body = parts.find(v => /[\u3400-\u9fff]/u.test(v) !== en);
    node.firstChild.textContent = why.text ? (why.changed ? uiText("原推荐理由（阈值已修改）　", "Original rationale (limits changed) · ") : uiText("推荐理由　", "Rationale · ")) : "";
    node.lastChild.textContent = body || (!why.text ? uiText("模型未单独说明这项指标的理由，请核对原始建议或向助手追问。", "The model did not explain this metric. Ask the assistant for details.") : uiText("模型未提供中文理由。", "The model did not supply an English rationale."));
    if (!body && why.text) node.lastChild.append(h("details", "", literalText("summary", uiText("查看原文", "Show original")), literalText("span", why.text)));
  }
  const ISSUE_TEXTS = {
    format: ["模型返回的 JSON 不完整或有语法错误。请尝试减少轮次。", "Incomplete or invalid JSON. Try fewer stages."], no_plan: ["未识别到可执行的筛选规则。请展开原文核对模型的建议。", "No machine-readable rules found. Expand the response to check the suggestions."],
    shape: ["模型返回的字段结构不符合方案格式，无法安全读取规则。", "The model used an unsupported plan structure. Rules could not be read safely."], ambiguous: ["回复中有多套方案，请指定一个筛选目标。", "Multiple plans detected. Specify one screening objective."],
    length: ["方案需要 1 至 24 轮。", "A plan must contain 1–24 stages."], field: ["当前库没有这个指标，请核对名称或选择替代指标。", "Metric unavailable in this library. Check its name or choose a substitute."],
    source: ["缺少适用的数据来源，需核对分子库或补充表。", "Check the library or supplementary data required for this metric."], keys: ["规则含不支持的设置，请核对筛选条件。", "Unsupported settings. Check the proposed rule."],
    params: ["参数缺失或超出允许范围。", "Missing or invalid metric parameters."], estimate: ["如需估算，请在漏斗中手动开启。", "Enable estimation manually in the funnel."],
    reference: ["请核对参照分子的 SMILES 和参照指标。", "Check the reference SMILES and comparison metric."], smarts: ["请核对子结构 SMARTS 表达式。", "Check the substructure SMARTS pattern."],
    derived: ["请核对公式、引用的字段及单位。", "Check the formula, fields and units."], integer: ["计数阈值需要符合指标范围的整数。", "Use an integer within the metric range."],
    bounds: ["请核对上下限、数值和允许范围。", "Check the lower and upper bounds and allowed range."], unit: ["请按指标的单位填写数值。", "Use numeric limits in this metric’s units."],
    pick: ["精选设置或引用轮次无效，保留筛选条件，精选需重新设置。", "Invalid selection settings or stage references. Set up selection again after screening."]
  };
  function reviewPanel(issues, canApply, platform, modelText) {
    const panel = literalText("section", null, "aiIssues"), heading = cell("strong"), list = cell("ul"), hint = cell("div"), caption = cell("summary"), check = Object.assign(cell("input"), { type: "checkbox" }), ack = cell("span");
    panel.setAttribute("role", "status"); panel.append(heading, list, hint);
    if (!canApply && modelText) panel.append(h("details", "", caption, literalText("div", modelText, "labText")));
    if (canApply) panel.append(h("label", "", check, ack));
    const paintPanel = () => {
      heading.textContent = canApply ? uiText("以下建议未纳入草稿", "Excluded from the draft") : uiText("没有可用的筛选轮次", "No usable screening stages");
      caption.textContent = uiText("查看模型原文（未应用）", "View original response (not applied)");
      list.replaceChildren(...issues.map(x => {
        const id = x.stage ? uiText("原第 " + x.stage + " 轮", "Original stage " + x.stage) + (x.field ? " · " + x.field : "") + "　" : "", pair = ISSUE_TEXTS[x.code] || ISSUE_TEXTS.params;
        return cell("li", id + (x.code === "dependency" ? uiText("引用的原第 " + (x.dependency || "?") + " 轮不可用。", "Reference to original stage " + (x.dependency || "?") + " is unavailable.") : uiText(pair[0], pair[1])));
      }));
      hint.textContent = canApply ? uiText("请核对保留条件是否覆盖你的要求。缺失条件可在漏斗中手动补充。", "Check that the remaining rules cover your requirements. Add missing conditions in the funnel.")
        : uiText("未创建项目。", "No project was created. ") + (platform ? uiText("本次不扣平台次数。", "No platform credit was used.") : uiText("个人接口按供应商规则计费。", "Provider billing applies."));
      ack.textContent = uiText("我已核对未纳入的建议，同意只放入保留的条件。", "I reviewed the exclusions and agree to use only the retained rules.");
    };
    issuePanels.set(panel, paintPanel); paintPanel(); return { panel, check };
  }
  document.addEventListener("molscreen-language", () => { el("labAnswer").querySelectorAll(".aiReason").forEach(renderReason); el("labAnswer").querySelectorAll(".aiIssues").forEach(n => issuePanels.get(n)?.()); });

  function present(src, valid, chosen, review = {}) {
    if (src.key !== "upload" && !src.supplement && valid.some(r => r.field === "has_url" || specFor(r)?.method?.startsWith("需导入"))) throw Error("建议中有需要导入的指标，请先在漏斗页选择补充表。");
    const { key } = src, out = el("labAnswer"), box = cell("div", null, "aiReview"), top = cell("div", null, "aiReady"), headline = cell("b");
    const summary = note("在这里删改条件，再到漏斗核对。只有点击「开始筛选」才会创建项目。"), actions = cell("div", null, "aiPlanActions"), stack = [], notice = note("");
    notice.setAttribute("role", "status");
    const original = out.querySelector(".labText"), lines = (original?.textContent || "").split(/\r?\n/), reasons = valid.map(r => ({ text: "", min: r.min, max: r.max }));
    const matches = lines.map(l => l.trim().replace(/^\s*[-•]\s*/, "").replace(/\*\*/g, "").match(/^(?:第\s*|(?:Stage|Round|Step)\s+)(\d+)\s*(?:轮|[.:)]?)\s*[\[【]([^\]】]+)[\]】]\s*[：:]?\s*(.+)$/iu));
    const counts = new Map(); for (const m of matches) if (m) counts.set(+m[1], (counts.get(+m[1]) || 0) + 1);
    const rest = lines.filter((_, i) => {
      const m = matches[i]; if (!m || counts.get(+m[1]) !== 1) return true;
      const idx = review.originalStages ? review.originalStages.indexOf(+m[1]) : Number(m[1]) - 1; if (idx < 0) return false; if (!valid[idx]) return true;
      const field = m[2].trim(), alias = ({ mw: "mol_wt", hba: "hba", hbd: "hbd", tpsa: "tpsa" })[field.toLowerCase()], canonical = valid[idx].field;
      if (canonical.toLowerCase() !== field.toLowerCase() && canonical !== alias && !(["HOMO", "LUMO"].includes(field) && canonical === field.toLowerCase() + "_eV")) return true;
      reasons[idx].text = m[3].trim(); return false;
    });
    if (original) original.textContent = rest.join("\n").trim();
    let plan = { rules: copySettings(valid), pick: copySettings(chosen), reasons }, busy = false;
    if (config.materials) { const block = cell("div"); top.append(atlasAction("查方案离线覆盖量", () => { block.replaceChildren(); return showCoverage(block, plan.rules); }), block); }
    const warning = review.issues?.length ? reviewPanel(review.issues, true) : null, canApply = () => plan.rules.length > 0 && (!warning || warning.check.checked);
    const apply = btn("放入漏斗草稿", async () => {
      if (busy || !canApply()) return; if (box.querySelector("input:invalid")) return box.querySelector("input:invalid").reportValidity();
      busy = true; box.inert = true;
      try {
        requireSource(src); const checked = await atlasApi("check", { rules: parseRules(JSON.stringify(plan.rules), key) });
        if (!top.isConnected) return; requireSource(src);
        if (isDraftMode && JSON.stringify(rounds) !== JSON.stringify(defaultRoundsForLibrary(draftLibraryKey)) && !uiConfirm("用调整后的方案替换当前未保存的漏斗草稿？已建项目不受影响。")) return;
        if (!isDraftMode) { multiLibraryMode = src.keys.length > 1; draftLibrarySelection = multiLibraryMode ? [...src.keys] : []; const limit = current?.ingestion?.row_limit; enterDraftMode(key); if (Number.isInteger(limit) && limit >= 0) draftRowLimit = limit; }
        else { closeGateEditor(); switchTab("funnel"); }
        rounds = checked.rules; draftPick = copySettings(plan.pick); renderFunnelStage(); close(); message("已放入漏斗草稿，可继续调整。确认后点击「开始筛选」。");
      } catch (e) { notice.textContent = e.message; } finally { busy = false; box.inert = false; }
    }, true); apply.classList.add("aiApply");
    const undo = btnEl("撤销", "aiUndo", () => { if (stack.length && !busy) { plan = stack.pop(); draw("已撤销上次操作。"); } });
    const save = () => { stack.push(copySettings(plan)); if (stack.length > 60) stack.shift(); };
    const change = (i, delta) => {
      if (busy) return;
      try {
        const next = reviseSteps(plan.rules, plan.pick, i, delta); if (!next) return;
        const lost = (plan.pick?.goals.length || 0) - (next.pick?.goals.length || 0);
        save(); plan = { rules: next.rules, pick: next.pick, reasons: next.order.map(j => plan.reasons[j]) };
        draw(delta ? "已调整顺序。" : "已删除。" + (lost ? "同时移除了 " + lost + " 个关联的精选目标。" : ""));
      } catch (e) { notice.textContent = e.message; }
    };
    function draw(text = "") {
      headline.textContent = sourceName(src) + " · " + plan.rules.length + " 轮待确认"; notice.textContent = text; box.replaceChildren(); undo.disabled = !stack.length; apply.disabled = !canApply();
      if (!plan.rules.length) box.append(note("已移除全部条件。可以撤销删除，也可以重新设计。"));
      plan.rules.forEach((r, i) => {
        const bar = h("div", "aiRuleBar", cell("b", (i + 1) + "　" + r.name));
        for (const [cap, d, lbl, cls] of [["↑", -1, "上移", "aiUp"], ["↓", 1, "下移", "aiDown"], ["删除", 0, "删除", "aiRemove"]]) {
          const b = btn(cap, () => change(i, d)); b.disabled = (d < 0 && i === 0) || (d > 0 && i === plan.rules.length - 1);
          b.setAttribute("aria-label", lbl + "第 " + (i + 1) + " 轮 " + r.name); b.title = lbl; b.classList.add(cls); bar.append(b);
        }
        const why = plan.reasons[i], reason = h("div", "labText aiReason", literalText("strong", ""), literalText("span", ""));
        localizedReasons.set(reason, why); const updReason = () => { why.changed = r.min !== why.min || r.max !== why.max; renderReason(reason); }; updReason();
        const bounds = cell("div", null, "aiBounds");
        for (const [k, lbl] of [["min", "下限 ≥"], ["max", "上限 ≤"]]) {
          const inp = atlasInput(r[k] ?? "", "不限", true), meta = specFor(r); inp.setAttribute("aria-label", "第 " + (i + 1) + " 轮 " + lbl);
          if (meta?.integer) inp.step = "1"; if (meta?.bounds) { inp.min = meta.bounds[0]; inp.max = meta.bounds[1]; }
          let savedFlag = false; inp.onfocus = () => { savedFlag = false; };
          inp.oninput = () => { if (!savedFlag) { save(); savedFlag = true; undo.disabled = false; } if (inp.value === "") delete r[k]; else r[k] = inp.valueAsNumber; updReason(); notice.textContent = ""; };
          bounds.append(atlasLabel(lbl, inp));
        }
        const params = Object.entries(r.params || {}).filter(([k]) => k !== "estimate").map(([k, v]) => k + " = " + v);
        box.append(h("div", "aiRule", bar, note([methodLabel(r, key), prettyUnit(r.unit)].filter(Boolean).join(" · ")), reason, bounds,
          ...(params.length ? [note(params.join(" · "))] : []), h("details", "", cell("summary", "指标说明"), note(fields[r.field] || methodHint(r, key)))));
      });
      if (plan.pick) {
        const p = plan.pick;
        box.append(h("div", "aiRule", cell("b", "可选精选 · " + pickNames[p.mode]),
          note("最多 " + p.count + " 个，筛选完成后可手动运行。" + p.goals.map(g => "第 " + g.stage + " 轮" + (g.direction === "min" ? "越小越好" : g.direction === "max" ? "越大越好" : "接近 " + g.target)).join("，")),
          btn("移除精选", () => { if (!busy) { save(); plan.pick = null; draw("已移除精选设置。"); } })));
      }
    }
    actions.append(apply, undo); top.append(headline, summary);
    if (warning) { top.append(warning.panel); warning.check.onchange = () => { apply.disabled = !canApply(); }; }
    top.append(actions, notice); if (original?.textContent.trim()) original.before(note("AI 原始建议 · 以你调整后的条件为准"));
    out.prepend(top, box); draw();
  }
  function showPlan(out, src, scope, res) {
    if (res.issues?.length && !res.rules?.length) return out.replaceChildren(reviewPanel(res.issues, false, scope.split(":")[0] === "platform", res.modelText).panel);
    out.replaceChildren(cell("div", res.reply, "labText"));
    const valid = parseRules(JSON.stringify(res.rules), src.key);
    present(src, valid, res.pick ? verifyPick(res.pick, valid.length) : null, res);
  }
  start.onclick = async () => {
    if (!config || !state || pending || creating || start.disabled) return;
    msg(""); const question = textBox.value.trim(), scope = el("labMode").value, out = el("labAnswer");
    if (!question) { textBox.focus(); return msg("请描述筛选目标，或点击上方示例。"); }
    const src = freezeSource(); try { requireSource(src); } catch (e) { return msg(e.message); }
    setBusy(true); designStatus("AI 正在设计筛选流程…"); out.replaceChildren(note("正在设计 " + sourceName(src) + " 的筛选指标、阈值与顺序。"));
    try {
      const res = await askModel(src, "design", scope, question); state.left = res.left; modes();
      if (res.clarification) return out.replaceChildren(note("需要补充信息，尚未创建项目。" + (scope.split(":")[0] === "platform" ? "本次不扣平台次数。" : "")), cell("div", res.clarification, "labText"));
      showPlan(out, src, scope, res);
    } catch (e) { out.replaceChildren(note(e.message)); msg(e.message); try { state = await request("/api/copilot"); modes(); } catch {} }
    finally { designStatus(""); setBusy(false); }
    if (tab === "ask" && !lab.hidden) out.scrollIntoView({ block: "start" });
  };
  for (const [name, caption, q, d] of [
    ["高温锂电电解液添加剂", "高温循环与界面稳定性", "请设计高温锂电电解液添加剂的筛选流程，目标是改善高温循环和界面稳定性。请区分热稳定性、挥发性和成膜作用，列出需要实验验证的性能。", "M10 13V5a3 3 0 0 1 6 0v8a5 5 0 1 1-6 0ZM13 9v8m-1 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0ZM5 6h2M5 10h2"],
    ["弱溶剂化添加剂", "减弱 Li⁺ 配位，兼顾传输", "请设计弱溶剂化添加剂的筛选流程，希望减弱与 Li⁺ 的配位并兼顾离子传输。请解释筛选指标、阈值方向和配方验证方法。", "M10 7a3 3 0 1 1 6 0 3 3 0 1 1-6 0ZM2 17a3 3 0 1 1 6 0 3 3 0 1 1-6 0ZM16 17a3 3 0 1 1 6 0 3 3 0 1 1-6 0ZM7 14.5l4-5m4 0 3 5"],
    ["局部高浓度电解液稀释剂", "弱配位与主溶剂相容性", "请为局部高浓度电解液设计稀释剂筛选流程，目标是保持局部溶剂化结构并降低黏度。请考虑弱配位、盐溶解性和与主溶剂的相容性。", "M12 2C9 7 5 10 5 14a7 7 0 0 0 14 0c0-4-4-7-7-12ZM8.5 14c0 2 1.5 3.5 3.5 3.5"]
  ]) {
    const b = btn("", () => { textBox.value = window.screenLabel(q); textBox.dispatchEvent(new Event("input")); textBox.focus(); textBox.setSelectionRange(textBox.value.length, textBox.value.length); });
    b.dataset.prompt = q; b.setAttribute("aria-pressed", "false");
    const icon = svgNode("svg", { viewBox: "0 0 24 24", width: 32, height: 32, "aria-hidden": true });
    icon.append(svgNode("path", { d, stroke: "currentColor", fill: "none", "stroke-width": 1.65, "stroke-linecap": "round", "stroke-linejoin": "round" }));
    b.append(icon, h("span", "", cell("b", name), note(caption)), cell("span", "↗", "labArrow")); el("labExamples").append(b);
  }
  textBox.oninput = () => { for (const b of el("labExamples").children) b.setAttribute("aria-pressed", String(window.screenLabel(b.dataset.prompt) === textBox.value)); };
  for (const [name, q] of Object.entries({
    "参照筛选": "生成参照筛选方案。参照 SMILES 为 CCO，筛选相似度 ≥ 0.4 的分子，再比较分子量差值。", "自定义公式": "请用自定义公式 tpsa / labute_area 设计筛选方案，说明阈值与局限。",
    "多目标精选": "请设计低分子量、高水溶性两轮筛选，然后用 Pareto 前沿和 MaxMin 精选 20 个代表分子。", "物性与采购": "请设计 25 °C 动力黏度和供应商现货筛选，列出需导入的报价字段。",
    "自动计算": "请优先设计不需要上传补充表、可从结构或现有物性自动计算的方案，解释适用域与误差。涉及 DFT 的条件放到最后。", "ESP 表面": "请设计先结构初筛，再计算 MPI 和负静电势面积占比的方案。"
  })) el("labTools").append(btn(name, () => { textBox.value = window.screenLabel(q); textBox.oninput(); textBox.focus(); }));
  const fields = {
    smarts_match: "按给定 SMARTS 表达式匹配子结构。", mol_wt: "按尺寸初筛。分子量不能替代黏度测量。", hbd: "供体数为零可排除常见质子性结构。",
    hba: "受体数反映潜在受氢位点。", rotatable_bonds: "限制构象自由度。", tpsa: "反映极性表面积。", crippen_logp: "用于比较疏水趋势。",
    esol_log_s: "ESOL 结构估算，不能取代实测溶解度。", melting_point_c: "只查实测或导入值，缺失单列。", boiling_point_c: "按常压沸点查表，缺失单列。",
    gap_eV: "同方法下比较前线轨道能隙。", homo_eV: "较低 HOMO 只作抗氧化趋势线索。", lumo_eV: "轨道能量不能直接换算为还原电位。",
    esp_min: "同一表面定义下比较静电势极小值。", esp_max: "比较静电势极大值。", binding_energy: "仅 Li⁺。采用负值代表结合有利的约定，越负结合越强。", mu: "比较分子整体极性。"
  };
  async function preview(q, list, pick, source) {
    if (!Array.isArray(list) || !list.length || list.length > 24) throw Error("建议需包含 1 至 24 层。");
    requireSource(source); const key = source.key, opts = metricOptions(key);
    const plan = list.map(item => {
      const field = item?.field, option = opts.find(o => o.field === field && o.source === "column") || opts.find(o => o.field === field);
      if (key !== "upload" && !source.supplement && specFor(option)?.method?.startsWith("需导入")) throw Error("此项需要导入相应数据，请先选择补充表。");
      if (!option || !field) throw Error("当前分子库不支持建议中的指标，请调整问题。");
      const r = copySettings(option); delete r.min; delete r.max; const params = item.params || {};
      for (const [k, v] of Object.entries(params)) {
        if (k === "estimate" && r.source === "phase" && v === false) continue;
        if (k === "protocol" || !Object.hasOwn(r.params || {}, k) || !["number", "string"].includes(typeof v)) throw Error("参数不在允许范围");
        if (k === "ion" && !["Li+", "Na+", "K+", "Zn2+", "Mg2+"].includes(v)) throw Error("不支持该离子"); r.params[k] = v;
      }
      if (field === "smarts_match" && !params.smarts) throw Error("请指定 SMARTS");
      for (const k of ["min", "max"]) if (item[k] != null) {
        const v = item[k];
        if (!Number.isFinite(v) || (["hbd", "hba", "rotatable_bonds", "smarts_match"].includes(field) && (!Number.isInteger(v) || v < 0)) || (field === "smarts_match" && v > 1) || (r.source === "phase" && v < -273.15)) throw Error("阈值无效，请重新输入。");
        r[k] = v;
      }
      if ((r.max == null && r.min == null) || r.min > r.max) throw Error("请检查阈值和区间。");
      if (r.source === "phase") r.params = { ...r.params, estimate: false }; return { r };
    });
    const checked = await atlasApi("check", { rules: plan.map(x => x.r) }); checked.rules.forEach((r, i) => { plan[i].r = r; });
    present(source, parseRules(JSON.stringify(plan.map(x => x.r)), key), pick ? verifyPick(pick, plan.length) : null);
  }
  el("labSend").onclick = async () => {
    if (!state || pending || creating) return;
    msg(""); const q = textBox.value.trim(), out = el("labAnswer"), scope = el("labMode").value;
    if (!config) return msg("请等待工作台加载完成。"); if (!q) return msg("请先填写筛选需求或问题。");
    out.replaceChildren(); context(); const requestSource = freezeSource(); pending = true; el("labMode").onchange(); out.append(note("等待模型回答…"));
    try {
      const res = await askModel(requestSource, "ask", scope, q); state.left = res.left; modes();
      if (res.rules) return showPlan(out, requestSource, scope, res);
      const lines = res.reply.split(/\r?\n/), line = c => lines.find(s => s.trim().startsWith(c + " "))?.trim().slice(c.length + 1);
      out.replaceChildren(cell("div", lines.filter(l => !/^\s*(PLAN|PICK) /.test(l)).join("\n"), "labText"));
      try {
        const pick = line("PICK") ? JSON.parse(line("PICK")) : null;
        if (line("PLAN")) await preview(q, JSON.parse(line("PLAN")), pick, requestSource);
        else if (pick) { if (isDraftMode || !current) throw Error("请先选择已建项目。"); const options = verifyPick(pick, current.stages.length); out.append(btn("预览精选设置", () => { showPick(options); close(); }, true)); }
      } catch (e) { out.append(note("方案未写入，请核对参数。" + e.message)); }
    } catch (e) { out.replaceChildren(); msg(e.message); } finally { pending = false; el("labMode").onchange(); }
    if (tab === "ask" && !lab.hidden) out.scrollIntoView({ block: "nearest" });
  };
  function inspect() {
    const pane = el("inspect"), data = isDraftMode ? null : current, stages = data?.stages || [], top = [...stages].sort((a, b) => b.rejected - a.rejected)[0];
    pane.replaceChildren(title("项目分析"), btn("重新读取当前页面", () => show("inspect")));
    if (top?.rejected) pane.append(note("已判定的分子中，「" + top.rule.name + "」淘汰最多，共 " + top.rejected.toLocaleString() + " 个。建议优先检查该层阈值及单位。"));
    if (!stages.length) pane.append(note("选择已建项目后可分析各层结果。草稿可手动输入预计待算量。"));
    stages.forEach((s, i) => pane.append(h("div", "labItem", cell("b", (i + 1) + "　" + s.rule.name),
      note(methodLabel(s.rule, data.dataset) + " · 通过 " + s.passed + " · 淘汰 " + s.rejected + " · 缓存 " + s.reused),
      note("待算 " + s.waiting + " · 失败 " + s.failed + " · 缺失 " + s.missing + " · 无效 " + s.invalid),
      ...(s.waiting ? [note("准备好后在漏斗中选择计算，核对算力并手动开始。")] : []), ...(s.failed ? [note("先检查失败原因和计算环境，再决定是否重试。")] : []), ...(s.missing ? [note("缺失数据未用于判定，可补充数据再筛选。")] : []))));
    const st = stages.find(s => s.waiting), box = card(), grid = cell("div", null, "labGrid"), output = cell("div", null, "labNumber"), detail = note("");
    const count = input("分子数", "number", st?.waiting || ""), time = input("每分子分钟数", "number"), cores = input("每任务核数", "number", 24), price = input("元 / 核时（选填）", "number");
    const estimate = () => {
      const [n, m, c, p] = [count, time, cores, price].map(o => Number(o.i.value)), hours = n * m / 60;
      if (!Number.isSafeInteger(n) || !Number.isSafeInteger(c) || Math.min(n, m, c) <= 0 || p < 0 || !Number.isFinite(hours * c * Math.max(p, 1))) { output.textContent = "请填写正数和有效核数"; detail.textContent = ""; return; }
      output.textContent = fmtNum(hours * c, 2) + " 核时"; detail.textContent = "单任务依次计算约 " + fmtNum(hours, 2) + " 小时" + (price.i.value ? " · 预计 ¥" + fmtNum(hours * c * p, 2) : "") + "。未计入排队、复用与重试。";
    };
    for (const o of [count, time, cores, price]) { grid.append(o.box); o.i.min = 0; o.i.oninput = estimate; }
    box.append(title("核时与费用"), note(st ? "预填「" + st.rule.name + "」当前待算数。" : "填写预计待算分子数和实测耗时。"), grid, output, detail, note("核时 = 分子数 × 分钟数 ÷ 60 × 核数。此处仅估算，不提交任务。"));
    pane.append(box);
  }
  async function filePane() {
    const pane = el("files"), name = isDraftMode ? null : current?.name, revision = ticket; pane.replaceChildren(note("读取归档…"));
    const settings = await request("/api/dft_settings"), box = card(); if (revision !== ticket) return;
    const keep = input("保留新任务生成的 .chk 和 .fchk", "checkbox", settings.checkpoints);
    box.append(title("Gaussian 原始文件"), note("按分子下载检查点原件，ZIP 内还包含输入和日志。文件较大，修改偏好从后续任务或批次生效。"), keep.box, btn("保存归档偏好", async () => { await post("dft_settings", { checkpoints: keep.i.checked }); msg("已保存归档偏好。"); }));
    pane.replaceChildren(box);
    if (!name) return pane.append(note("选择项目后可按任务下载归档。"));
    const list = cell("div"), query = "?name=" + encodeURIComponent(name), bytes = n => n < 1024 ? n + " B" : n < 1048576 ? Math.ceil(n / 1024) + " KB" : (n / 1048576).toFixed(1) + " MB";
    pane.append(row(title(name), btn("刷新文件", () => page(0))), note("仅显示已返回的任务。旧任务、缓存命中或自定义脚本可能没有检查点文件。"), list);
    async function page(offset) {
      const res = await request("/api/dft_files" + query + "&offset=" + offset); list.replaceChildren();
      if (!res.items.length) list.append(note("尚无已返回的计算任务。"));
      for (const v of res.items) {
        const url = "/api/dft_zip" + query + "&task=" + encodeURIComponent(v.task), link = v.size ? Object.assign(cell("a", "ZIP · " + bytes(v.size)), { href: url, download: "" }) : note(v.failed ? "归档失败" : "无归档");
        const item = h("div", "labItem", row(cell("b", v.mol + " · 第 " + v.stage + " 轮 " + v.field), link));
        if (v.size && !v.checkpoints?.length) item.append(note("此归档未保存检查点文件。"));
        for (const f of v.checkpoints || []) { const [step, base] = f.name.split("/"); item.append(Object.assign(h("a", "labRaw", cell("span", step + " / " + base), cell("span", bytes(f.size) + "　↓")), { href: url + "&file=" + encodeURIComponent(f.name), download: "" })); }
        list.append(item);
      }
      const pages = row(); if (offset) pages.append(btn("上一页", () => page(offset - 25))); if (res.more) pages.append(btn("下一页", () => page(offset + 25))); list.append(pages);
    }
    await page(0);
  }
  function settingsPane() {
    const pane = el("api"); pane.replaceChildren(title("模型 API 设置"), note("支持 DeepSeek、Kimi、OpenAI 以及任意 OpenAI 兼容自定义接口（含本机 Ollama / vLLM）。也可通过环境变量 DEEPSEEK_API_KEY / OPENAI_API_KEY 直接提供。"));
    const item = state.personal || {}, saved = item.saved || {}, box = Object.assign(h("details", "", cell("summary", "我的 API · " + (item.ready ? "已就绪" : "未配置"))), { open: true });
    const picker = atlasSelect(Object.keys(state.providers).map(n => [n, (n === "Custom" ? uiText("自定义 (OpenAI 兼容)", "Custom (OpenAI-Compatible)") : n) + (saved[n] ? " ✓" : "")]), item.provider); picker.setAttribute("aria-label", "模型厂商");
    const model = input("模型名", "text", item.model), key = input("API Key", "password");
    const base = input("Base URL", "url"), protocol = atlasSelect([["chat", "Chat Completions"], ["responses", "Responses"]]); base.i.placeholder = "https://api.example.com/v1 或 http://127.0.0.1:11434/v1";
    const relay = h("div", "", base.box, atlasLabel(uiText("接口类型", "API format"), protocol), note(uiText("填写任意 OpenAI 兼容 HTTPS 地址，或本机 Ollama / vLLM 地址。", "Enter any OpenAI-compatible HTTPS URL or local Ollama/vLLM endpoint.")));
    const remove = btn("移除密钥", async () => { if (!uiConfirm(picker.value + " · " + uiText("确认移除此配置？", "Remove this configuration?"))) return; state = await post("copilot", { action: "settings", scope: "personal", provider: picker.value, clear: true }); modes(); settingsPane(); msg("配置已移除。"); });
    const saveBtn = btn("保存配置", async () => {
      const data = { action: "settings", scope: "personal", provider: picker.value, model: model.i.value, key: key.i.value };
      if (picker.value === "Custom") { data.base = base.i.value.trim(); data.protocol = protocol.value; }
      key.i.value = ""; state = await post("copilot", data); el("labMode").value = ""; modes(); el("labMode").value = "personal:" + data.provider; el("labMode").onchange(); settingsPane(); msg("已保存。未调用模型，请在问答中选择。");
    }, true);
    const resetProvider = () => {
      const p = picker.value, conf = saved[p], isCustom = p === "Custom";
      model.i.value = conf?.model ?? state.providers[p]; model.i.placeholder = isCustom ? uiText("填写模型 ID，如 qwen2.5:14b", "Model ID, e.g. gpt-4.1-mini") : "";
      key.i.value = ""; key.i.placeholder = conf ? uiText("留空保留此地址的密钥", "Leave blank to keep the key for this URL") : "仅保存在本机 data 目录";
      relay.hidden = !isCustom; base.i.value = conf?.base || ""; protocol.value = conf?.protocol || "chat"; remove.hidden = !conf;
    };
    picker.onchange = resetProvider; base.i.oninput = () => { key.i.value = ""; if (/\/responses\/?$/.test(base.i.value)) protocol.value = "responses"; else if (/\/chat\/completions\/?$/.test(base.i.value)) protocol.value = "chat"; };
    resetProvider();
    box.append(picker, relay, model.box, key.box, note(uiText("不同厂商的密钥分别加密保存在本机 data 目录。更换接口地址时请重新填写密钥。", "Keys are stored locally per provider in your data directory.")), row(saveBtn, remove));
    pane.append(box, note("不要在问答中粘贴密码、密钥或保密分子数据。"));
  }
  document.addEventListener("lab-project", () => { aiScope(); const key = isDraftMode ? "draft/" + freezeSource().keys.join() : "project/" + current?.name; if (key === lastContext) return; lastContext = key; context(); if (!lab.hidden && (tab === "inspect" || tab === "files")) show(tab); });
  document.addEventListener("workspace-ready", () => { if (location.hash === "#assistant") { open("api"); history.replaceState(null, "", "/"); } else if (!window.MSDesign && location.hash !== "#ssh") open("ask"); }, { once: true });
})();

/* ===== Read-only GFN2-xTB Preview of a Waiting DFT Stage ===== */
function showFastForward() {
  const name = current.name, stage = waitingStage(), s = current.stages[stage], rule = s.rule;
  const fields = { homo_eV: "HOMO / eV", lumo_eV: "LUMO / eV", gap_eV: "能隙 / eV", mu: "偶极矩 / D" }, f = ({ homo: "homo_eV", lumo: "lumo_eV", gap: "gap_eV" })[rule.field] || rule.field;
  const d = Object.assign(cell("dialog"), { translate: false });
  d.style.cssText = "width:min(890px,96vw);max-height:86vh;background:var(--bg-surface);color:var(--text-primary);border:1px solid var(--separator);border-radius:18px;padding:22px;box-shadow:var(--shadow-elevated)";
  d.innerHTML = `<div class="card-row-between"><h3>GFN2-xTB　快速预筛</h3><button class="quiet-btn mini-btn" type="button">关闭</button></div>
 <p class="chart-subline">按原项目的待算顺序分批预筛。仅用于气相单构象趋势比较，不应用 DFT 阈值。可勾选候选，为当前指标单独建立终验项目。原任务保持不变。</p><p data-info></p>
 <div style="display:flex;align-items:center;flex-wrap:wrap;gap:9px;margin:14px 0"><select style="width:auto;flex:1" aria-label="预筛排序指标" data-sort></select>
 <select style="width:auto;flex:1" aria-label="预筛方向" data-dir><option value="1">从低到高</option><option value="-1">从高到低</option></select>
 <button class="quiet-btn" data-run>预筛下一批</button><button class="quiet-btn" data-all>连续预筛</button><button class="quiet-btn" data-pick>选前 20%</button><button class="quiet-btn" data-clear>清空选择</button></div>
 <button class="quiet-btn mini-btn" data-charge>QET 电荷 · 已选 1–30 个</button><small role="status"></small><div style="max-height:20vh;overflow:auto" data-out></div>
 <div style="max-height:39vh;overflow:auto;margin:12px 0"><table style="width:100%;font-size:13px;text-align:left"><thead><tr><th>选择</th><th>编号 / 结构</th><th>HOMO</th><th>LUMO</th><th>能隙</th><th>偶极矩</th></tr></thead><tbody></tbody></table></div>
 <div class="card-row-between"><button class="quiet-btn mini-btn" data-prev>上一页</button><small data-page></small><button class="quiet-btn mini-btn" data-next>下一页</button></div>
 <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:16px"><input data-name style="flex:1;min-width:180px" aria-label="终验项目名称" maxlength="80"><button class="accent-btn" data-fork>建立本轮终验项目</button></div>`;
  const get = k => d.querySelector(k), sel = get("[data-sort]"), dir = get("[data-dir]"), msg = get("[role=status]"), call = (action, obj) => postJson("/api/design", { action, name, stage, ...obj });
  for (const [k, v] of Object.entries(fields)) sel.add(new Option(v, k));
  if (fields[f]) sel.value = f; if (rule.min != null && rule.max == null) dir.value = "-1";
  get("[data-info]").textContent = rule.name + " · " + s.waiting + " 个待算" + (fields[f] ? "" : " · 当前指标无直接预筛值，请自行选择辅助指标");
  get("[data-name]").value = name.slice(0, 52) + "-终验-" + Date.now().toString().slice(-6);
  get("button").onclick = () => d.close(); d.onclose = () => d.remove();
  let running = false, continuous = false, offset = 0, page = 0, rows = [], picked = new Set(), notice = "";
  const sorted = () => [...rows].sort((a, b) => { const x = a.values[sel.value], y = b.values[sel.value]; return x == null ? +(y != null) : y == null ? -1 : (x - y) * dir.value; });
  function paint() {
    const busy = running || offset >= s.waiting;
    get("[data-run]").disabled = busy; get("[data-all]").disabled = busy && !continuous; get("[data-all]").textContent = continuous ? "本批后暂停" : "连续预筛";
    get("[data-fork]").disabled = running || !picked.size || picked.size > 2000; get("[data-charge]").disabled = running || !picked.size || picked.size > 30;
    get("[data-page]").textContent = (page + 1) + " / " + Math.max(1, Math.ceil(rows.length / 30));
    msg.textContent = (notice || (running ? "计算中… " : "")) + " 已处理 " + offset + " / " + s.waiting + " · 已选 " + picked.size + " · 能量 eV，偶极矩 D";
    const tbody = get("tbody"); tbody.replaceChildren();
    for (const r of sorted().slice(page * 30, page * 30 + 30)) {
      const tr = tbody.insertRow(), box = Object.assign(cell("input"), { type: "checkbox", checked: picked.has(r.id), onchange: () => { if (box.checked) picked.add(r.id); else picked.delete(r.id); paint(); } });
      box.style.cssText = "width:16px;height:16px;accent-color:var(--accent)"; box.setAttribute("aria-label", r.id); tr.insertCell().append(box);
      const td = tr.insertCell(); td.textContent = r.id + "  " + r.smi; td.style.cssText = "max-width:260px;overflow-wrap:anywhere;padding:6px";
      if (r.error) { const err = tr.insertCell(); err.colSpan = 4; err.textContent = r.error; } else for (const k of Object.keys(fields)) tr.insertCell().textContent = r.values[k]?.toFixed(3) ?? "—";
    }
  }
  async function run(many) {
    if (running) { continuous = false; return paint(); } running = true; continuous = many; notice = ""; paint();
    try { do { const res = await call("fastPage", { offset }); if (!res.rows.length) { notice = "待算列表有变化，请重新打开。"; break; } rows.push(...res.rows); offset += res.rows.length; paint(); } while (continuous && d.open && offset < s.waiting); }
    catch (e) { notice = e.message; } finally { running = continuous = false; paint(); }
  }
  sel.onchange = dir.onchange = () => { page = 0; paint(); };
  for (const [q, fn] of [
    ["[data-run]", () => run(false)], ["[data-all]", () => run(true)], ["[data-prev]", () => { page = Math.max(0, page - 1); paint(); }],
    ["[data-next]", () => { if ((page + 1) * 30 < rows.length) page++; paint(); }], ["[data-clear]", () => { picked.clear(); paint(); }],
    ["[data-pick]", () => { const valid = sorted().filter(x => x.values[sel.value] != null); picked = new Set(valid.slice(0, Math.min(2000, Math.ceil(valid.length * 0.2))).map(x => x.id)); page = 0; paint(); }],
    ["[data-charge]", async () => {
      const ids = [...picked]; running = true; notice = "QET 分析中，首次加载约需一分钟。"; paint(); const target = get("[data-out]"); target.replaceChildren();
      try { const out = await call("qet", { ids }); notice = ""; target.append(cell("p", "QET · MatPES-PBE 原子电荷 / e · 氢已补全，仅供分析，不参与排名。")); for (const id of ids) { const r = out.rows[id]; target.append(cell("p", id + " · " + (r ? r.charges.map((x, i) => r.symbols[i] + (i + 1) + " " + x.toFixed(3)).join("　") : "结构不支持"))); } }
      catch (e) { notice = e.message; } finally { running = false; paint(); }
    }],
    ["[data-fork]", async () => {
      running = true; notice = ""; paint();
      try { location.assign("/?project=" + encodeURIComponent((await call("fastFork", { ids: [...picked], new: get("[data-name]").value.trim() })).name)); }
      catch (e) { running = false; notice = e.message; paint(); }
    }]
  ]) get(q).onclick = fn;
  document.body.append(d); d.showModal(); paint();
}

/* ===== Standalone Direct Molecule Compute Studio (Apple HIG) ===== */
window.MSDirectCompute = (() => {
  let meta = null, jobs = [], expanded = new Set(), details = new Map(), loaded = false, pollTimer = null;
  let selected = new Set(["homo_eV", "lumo_eV", "gap_eV", "esp_min"]);
  let pickerOpen = false, pickerCat = "dft", activeIon = "Li+", protoChoice = "B3LYP/6-31G(d) Opt", customProto = "";
  let autoDispatch = true, submitting = false, feedbackMsg = "";

  const PRESETS = [
    { id: "elec", label: "电子性质", fields: ["homo_eV", "lumo_eV", "gap_eV", "esp_min", "mu"] },
    { id: "ion", label: "离子配位", fields: ["binding_energy", "esp_min", "mu"] },
    { id: "xtb", label: "xTB 秒算", fields: ["xtb_homo_eV", "xtb_lumo_eV", "xtb_gap_eV", "xtb_mu"] },
    { id: "rdkit", label: "理化基础", fields: ["mol_wt", "crippen_logp", "tpsa", "hba", "hbd", "sa_score"] }
  ];
  const PROTOCOLS = [
    ["B3LYP/6-31G(d) Opt", "B3LYP / 6-31G(d) · 常规"],
    ["B3LYP/6-311+G(d,p) Opt EmpiricalDispersion=GD3BJ", "B3LYP-D3BJ / 6-311+G(d,p) · 精确"],
    ["M062X/6-311+G(d,p) Opt", "M06-2X / 6-311+G(d,p) · 弱相互作用"],
    ["__custom__", "自定义协议…"]
  ];
  const CAT_TABS = [["dft", "Gaussian DFT"], ["xtb", "GFN2-xTB"], ["rdkit", "RDKit"]];
  const STATUS_TEXT = { complete: "已完成", waiting_dft: "待确认 DFT", running: "计算中", has_failed: "含失败项" };
  const SHORT_NAME = {
    mol_wt: "MW", crippen_logp: "LogP", tpsa: "TPSA", hba: "HBA", hbd: "HBD", rotatable_bonds: "可旋转键",
    fraction_csp3: "Fsp³", sa_score: "SA", xtb_homo_eV: "xTB HOMO", xtb_lumo_eV: "xTB LUMO",
    xtb_gap_eV: "xTB 能隙", xtb_mu: "xTB 偶极矩", xtb_q_min: "xTB q_min", xtb_q_max: "xTB q_max",
    homo_eV: "HOMO", lumo_eV: "LUMO", gap_eV: "能隙", mu: "偶极矩", esp_min: "ESP_min", esp_max: "ESP_max",
    binding_energy: "离子结合能", mpi: "MPI", esp_neg_fraction: "负 ESP 占比", vip: "VIP", vea: "VEA",
    est_oxidation: "氧化电位", est_reduction: "还原电位"
  };

  function root() { return el("directComputeRoot"); }
  const metricById = f => meta?.metrics?.find(m => m.field === f);
  const hasDft = () => [...selected].some(f => metricById(f)?.group === "dft");
  const hasBinding = () => selected.has("binding_energy");
  const molLines = () => (el("dcMols")?.value || "").split(/\r?\n/).map(s => s.trim()).filter(s => s && !/^(?:id|name|mol_id)[,\t]\s*(?:smiles|query|structure)/i.test(s));
  const activePresetId = () => PRESETS.find(p => p.fields.length === selected.size && p.fields.every(f => selected.has(f)))?.id || "";

  async function load() {
    if (!root()) return;
    try {
      const data = await request("/api/direct_compute");
      meta = { metrics: data.metrics || [], ions: data.ions || ["Li+", "Na+", "K+", "Zn2+", "Mg2+"] };
      jobs = data.jobs || [];
      loaded = true;
      ensureShell();
      syncComposer();
      renderJobList();
      if (jobs.some(j => j.status === "running")) ensurePoll(); else stopPoll();
    } catch (e) {
      if (!loaded) root().replaceChildren(h("div", "surface-card dc-studio", cell("p", e.message || "无法加载独立计算队列", "error-msg")));
    }
  }
  function ensurePoll() {
    if (pollTimer) return;
    pollTimer = setInterval(async () => {
      if (document.hidden || activeTab !== "compute") return;
      await load();
      for (const id of [...expanded]) {
        try { details.set(id, await request("/api/direct_compute?job=" + encodeURIComponent(id))); } catch {}
      }
      renderJobList();
    }, 3000);
  }
  function stopPoll() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }
  async function focus(jobId) {
    expanded.add(jobId);
    await load();
    try { details.set(jobId, await request("/api/direct_compute?job=" + encodeURIComponent(jobId))); } catch {}
    renderJobList();
    el("dcQueueWrap")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  async function toggleDetail(jobId) {
    if (expanded.has(jobId)) { expanded.delete(jobId); renderJobList(); return; }
    expanded.add(jobId); renderJobList();
    try { details.set(jobId, await request("/api/direct_compute?job=" + encodeURIComponent(jobId))); renderJobList(); }
    catch (e) { message(e.message); }
  }

  function ensureShell() {
    const host = root(); if (!host || host.querySelector(".dc-studio")) return;
    const presetBar = h("div", "segmented-bar dc-presets", ...PRESETS.map(p =>
      btnEl(p.label, "seg-item", () => { selected = new Set(p.fields); feedbackMsg = ""; syncComposer(); }, { "data-preset": p.id })
    ));
    const molArea = Object.assign(cell("textarea", null, "dc-textarea"), {
      id: "dcMols",
      placeholder: "每行输入一个分子，支持 SMILES、CAS 号、EC 号或名称，也可拖拽 .csv / .txt 到此\n例如：\nTTE\n16627-68-2\nDME,COCCOC"
    });
    const csvInp = Object.assign(cell("input"), { type: "file", accept: ".csv,.txt", id: "dcCsvFile", hidden: true });
    csvInp.onchange = async () => {
      const f = csvInp.files?.[0]; if (!f) return;
      molArea.value = (await f.text()).trim(); csvInp.value = ""; feedbackMsg = ""; syncComposer();
    };
    const well = h("div", "dc-well",
      h("div", "dc-well-bar",
        Object.assign(cell("span", "0 个分子", "dc-count-pill"), { id: "dcMolCount" }),
        h("div", "dc-well-acts",
          btnEl("绘制分子", "dc-text-btn", () => window.MSMolEditor?.open("", smi => { molArea.value = (molArea.value.trim() ? molArea.value.trim() + "\n" : "") + smi; feedbackMsg = ""; syncComposer(); }, { applyLabel: "添加到分子列表" })),
          btnEl("填入示例", "dc-text-btn", () => { molArea.value = "TTE\nDME\nEC"; feedbackMsg = ""; syncComposer(); molArea.focus(); }),
          btnEl("导入文件", "dc-text-btn", () => csvInp.click()),
          btnEl("清空", "dc-text-btn muted", () => { molArea.value = ""; feedbackMsg = ""; syncComposer(); }),
          csvInp
        )
      ),
      molArea
    );
    molArea.oninput = () => { feedbackMsg = ""; syncComposer(); };
    well.ondragover = e => { e.preventDefault(); well.classList.add("dragover"); };
    well.ondragleave = () => well.classList.remove("dragover");
    well.ondrop = async e => {
      e.preventDefault(); well.classList.remove("dragover");
      const f = e.dataTransfer?.files?.[0]; if (!f) return;
      molArea.value = (await f.text()).trim(); feedbackMsg = ""; syncComposer();
    };

    const tokensBox = Object.assign(h("div", "dc-tokens"), { id: "dcTokens" });
    const pickerToggle = btnEl("自定义 ▾", "dc-text-btn", () => { pickerOpen = !pickerOpen; syncComposer(); });
    pickerToggle.id = "dcPickerToggle";
    const pickerDrawer = Object.assign(h("div", "dc-picker"), { id: "dcPickerDrawer", hidden: true });

    const protoSel = Object.assign(atlasSelect(PROTOCOLS, protoChoice), { className: "dc-inline-select", id: "dcProtoSel" });
    const protoCustomInp = Object.assign(cell("input", null, "dc-inline-input"), { id: "dcProtoCustom", placeholder: "输入 Gaussian 路线，如 B3LYP/6-31G(d) Opt", hidden: true });
    protoSel.onchange = () => { protoChoice = protoSel.value; protoCustomInp.hidden = protoChoice !== "__custom__"; if (!protoCustomInp.hidden) protoCustomInp.focus(); syncComposer(); };
    protoCustomInp.oninput = () => { customProto = protoCustomInp.value; };
    const protoRow = Object.assign(h("div", "dc-row", cell("span", "DFT 协议", "dc-row-lbl"), protoSel), { id: "dcProtoRow" });
    const protoCustomRow = Object.assign(h("div", "dc-row", cell("span", "自定义路线", "dc-row-lbl"), protoCustomInp), { id: "dcProtoCustomRow", hidden: true });

    const ionSeg = h("div", "dc-ion-seg", ...(meta.ions || ["Li+", "Na+", "K+", "Zn2+", "Mg2+"]).map(ion =>
      btnEl(ion.replace("+", "⁺").replace("2", "²"), "", () => { activeIon = ion; syncComposer(); }, { "data-ion": ion })
    ));
    ionSeg.id = "dcIonSeg";
    const ionRow = Object.assign(h("div", "dc-row", cell("span", "配位离子", "dc-row-lbl"), ionSeg), { id: "dcIonRow", hidden: true });

    const titleInp = Object.assign(cell("input", null, "dc-inline-input"), { id: "dcTitle", maxlength: 80, placeholder: "选填，自动按分子数命名" });
    const titleRow = h("div", "dc-row", cell("span", "任务名称", "dc-row-lbl"), titleInp);

    const swInp = Object.assign(cell("input"), { type: "checkbox", id: "dcAutoDispatch", checked: autoDispatch });
    swInp.onchange = () => { autoDispatch = swInp.checked; syncComposer(); };
    const autoRow = Object.assign(h("div", "dc-row",
      h("span", "dc-row-lbl", "立即派发 DFT", cell("small", "关闭则仅暂存任务，稍后手动开始")),
      h("label", "apple-switch", swInp, cell("span", null, "apple-switch-track"))
    ), { id: "dcAutoRow" });

    const group = h("div", "dc-group",
      h("div", "dc-row col", h("div", "card-row-between", cell("span", "计算指标", "dc-row-lbl"), pickerToggle), tokensBox),
      pickerDrawer, protoRow, protoCustomRow, ionRow, titleRow, autoRow
    );

    const footSummary = Object.assign(cell("span", "", "dc-foot-summary"), { id: "dcFootSummary" });
    const submitBtn = btnEl("立即计算", "accent-btn dc-submit-btn", handleSubmit);
    submitBtn.id = "dcSubmitBtn";

    const studio = h("section", "surface-card dc-studio",
      h("div", "dc-head",
        h("div", "", cell("h2", "直接计算分子", "dc-title"), cell("p", "粘贴 SMILES、CAS 号或名称即可批量计算 · 自动复用量化缓存，无需先建漏斗", "dc-sub")),
        presetBar
      ),
      h("div", "dc-split", well, group),
      h("div", "dc-foot", footSummary, submitBtn)
    );

    const queueCount = Object.assign(cell("span", "0", "dc-queue-count"), { id: "dcQueueCount" });
    const queueWrap = Object.assign(h("section", "dc-queue-wrap",
      h("div", "dc-queue-head",
        h("h3", "", "独立计算任务", queueCount),
        btnEl("刷新", "dc-text-btn muted", () => load())
      ),
      Object.assign(h("div", "dc-list"), { id: "dcJobList" })
    ), { id: "dcQueueWrap" });

    host.replaceChildren(studio, queueWrap);
  }

  function syncComposer() {
    if (!meta || !el("dcTokens")) return;
    const preset = activePresetId();
    for (const b of root().querySelectorAll(".dc-presets .seg-item")) b.classList.toggle("active", b.dataset.preset === preset);

    const count = molLines().length;
    const countEl = el("dcMolCount");
    countEl.textContent = count ? `${count} 个分子` : "0 个分子";
    countEl.classList.toggle("has", count > 0);

    const tokens = el("dcTokens");
    if (!selected.size) {
      tokens.replaceChildren(cell("small", "请点击右上角「自定义」选择至少 1 项指标", "muted-note"));
    } else {
      tokens.replaceChildren(...[...selected].map(f => {
        const lbl = SHORT_NAME[f] || metricById(f)?.label || f;
        return btnEl("", "dc-token", () => { selected.delete(f); syncComposer(); }, { title: "点击移除 " + lbl });
      }));
      [...selected].forEach((f, idx) => {
        const lbl = SHORT_NAME[f] || metricById(f)?.label || f;
        tokens.children[idx].append(cell("span", lbl), cell("span", "×", "dc-x"));
      });
    }

    el("dcPickerToggle").textContent = pickerOpen ? `收起指标 (${selected.size}/${meta.metrics.length}) ▴` : `自定义 (${selected.size}/${meta.metrics.length}) ▾`;
    const drawer = el("dcPickerDrawer");
    drawer.hidden = !pickerOpen;
    if (pickerOpen) {
      const catBar = h("div", "segmented-bar", ...CAT_TABS.map(([id, label]) =>
        btnEl(label, "seg-item" + (pickerCat === id ? " active" : ""), () => { pickerCat = id; syncComposer(); })
      ));
      const pills = h("div", "dc-pick-grid", ...meta.metrics.filter(m => m.group === pickerCat).map(m => {
        const on = selected.has(m.field);
        const b = btnEl((on ? "✓ " : "") + (SHORT_NAME[m.field] || m.label), "dc-pick-pill" + (on ? " selected" : ""), () => {
          if (selected.has(m.field)) selected.delete(m.field); else selected.add(m.field);
          syncComposer();
        });
        b.title = m.label + (m.unit && m.unit !== "1" ? ` (${m.unit})` : "");
        return b;
      }));
      drawer.replaceChildren(catBar, pills);
    }

    const dftOn = hasDft();
    el("dcProtoRow").hidden = !dftOn;
    el("dcProtoCustomRow").hidden = !dftOn || protoChoice !== "__custom__";
    el("dcIonRow").hidden = !hasBinding();
    el("dcAutoRow").hidden = !dftOn;
    for (const b of el("dcIonSeg").querySelectorAll("button")) b.classList.toggle("active", b.dataset.ion === activeIon);

    const submitBtn = el("dcSubmitBtn");
    submitBtn.disabled = submitting || count === 0 || selected.size === 0;
    submitBtn.textContent = submitting ? "正在提交…" : (!dftOn ? "立即秒算" : autoDispatch ? "立即提交并计算" : "保存待算任务");

    const chan = resourceName(workerState?.activeTarget || "desktop");
    el("dcFootSummary").textContent = feedbackMsg || (count === 0
      ? "在左侧输入分子（支持 SMILES / CAS / 名称）即可开始"
      : `${count} 个分子 · ${selected.size} 项指标` + (dftOn ? ` · 通道：${chan}` : " · 瞬时完成，不占 DFT 算力"));
  }

  async function handleSubmit() {
    const mols = el("dcMols")?.value || "";
    if (!molLines().length || !selected.size || submitting) return;
    const protocol = protoChoice === "__custom__" ? (customProto.trim() || "B3LYP/6-31G(d) Opt") : protoChoice;
    submitting = true; feedbackMsg = "正在解析分子结构并检查本地量化缓存…"; syncComposer();
    try {
      const res = await postJson("/api/direct_compute", {
        action: "submit", title: el("dcTitle")?.value.trim() || "", molecules: mols,
        fields: [...selected], protocol, ion: activeIon,
        target: workerState?.activeTarget || "desktop", autoDispatch
      });
      details.set(res.id, res); expanded.add(res.id);
      if (el("dcTitle")) el("dcTitle").value = "";
      feedbackMsg = res.status === "complete"
        ? `已完成 ${res.total} 个分子` + (res.reusedTotal ? `（⚡ 缓存命中 ${res.reusedTotal} 项）` : "")
        : res.status === "running"
          ? `已派发计算 · ${res.total} 个分子（缓存命中 ${res.reusedTotal} 项，待算 ${res.waiting} 条）`
          : `已创建待算任务（${res.waiting} 条待确认 DFT，可在下方点击「开始计算」）`;
      await load();
    } catch (e) { feedbackMsg = ""; message(e.message); }
    finally { submitting = false; syncComposer(); }
  }

  function renderJobList() {
    const list = el("dcJobList"); if (!list) return;
    if (el("dcQueueCount")) el("dcQueueCount").textContent = String(jobs.length);
    if (!jobs.length) {
      return list.replaceChildren(h("div", "dc-empty",
        cell("span", "暂无独立计算任务。在上方输入分子或由 MCP AI 提交后，将实时展示进度与结果。"),
        cell("span", "支持 CSV 导出与 DFT 归档")
      ));
    }
    list.replaceChildren(...jobs.map(j => {
      const open = expanded.has(j.id), d = details.get(j.id), isRunning = j.status === "running";
      const metricNames = j.stages.map(s => SHORT_NAME[s.field] || s.name).join(" · ");
      const acts = [
        btnEl(open ? "收起" : "结果", "mini-btn", () => toggleDetail(j.id)),
        ...(j.waitingStage >= 0 && !isRunning ? [btnEl("开始计算", "mini-btn accent-btn", async () => {
          try { details.set(j.id, await postJson("/api/direct_compute", { action: "dispatch", job: j.id, target: workerState?.activeTarget || "desktop" })); await load(); }
          catch (e) { message(e.message); }
        })] : []),
        ...(isRunning ? [btnEl("停止", "mini-btn danger-text", async () => {
          try { details.set(j.id, await postJson("/api/direct_compute", { action: "stop", job: j.id })); await load(); }
          catch (e) { message(e.message); }
        })] : []),
        Object.assign(cell("a", "CSV", "mini-btn"), { href: "/api/direct_compute?job=" + encodeURIComponent(j.id) + "&export=csv", download: "", style: "text-decoration:none" }),
        ...(j.hasArchive ? [Object.assign(cell("a", "DFT .zip", "mini-btn"), { href: "/api/direct_compute?job=" + encodeURIComponent(j.id) + "&export=dft_zip", download: "", style: "text-decoration:none" })] : []),
        ...(!isRunning ? [btnEl("删除", "mini-btn dc-del", async () => {
          if (!uiConfirm(`删除独立计算任务「${j.title}」？`)) return;
          try { await postJson("/api/direct_compute", { action: "delete", job: j.id }); expanded.delete(j.id); details.delete(j.id); await load(); }
          catch (e) { message(e.message); }
        })] : [])
      ];

      const item = h("div", "dc-item",
        h("div", "dc-item-row",
          h("div", "dc-item-main",
            cell("span", "", `dc-dot ${j.status}`),
            h("div", "",
              h("div", "dc-item-title-line",
                cell("span", j.title, "dc-item-title"),
                cell("span", STATUS_TEXT[j.status] || j.status, `status-badge ${j.status === "complete" ? "status-accepted" : j.status === "has_failed" ? "status-rejected" : "status-waiting"}`),
                ...(j.source === "mcp" ? [cell("span", "MCP", "method-tag")] : [])
              ),
              h("div", "dc-item-sub",
                cell("span", `${j.total} 个分子`),
                cell("span", j.waiting ? `已完成 ${j.accepted} · 待算 ${j.waiting}` : `全部完成`),
                ...(j.reusedTotal ? [cell("span", `⚡ 缓存命中 ${j.reusedTotal}`)] : []),
                cell("span", metricNames),
                ...(j.dispatch?.engine && isRunning ? [cell("span", j.dispatch.engine)] : [])
              )
            )
          ),
          h("div", "dc-item-acts", ...acts)
        )
      );

      if (open) {
        const pane = h("div", "dc-detail-pane");
        if (!d?.molecules) pane.append(h("div", "dc-empty", cell("span", "正在加载分子结果…")));
        else {
          const tbl = cell("table", null, "dc-result-table");
          const fields = d.stages.map(s => s.field);
          tbl.append(h("thead", "", h("tr", "",
            cell("th", "分子"), cell("th", "状态"),
            ...d.stages.map(s => cell("th", (SHORT_NAME[s.field] || s.name) + (s.unit && s.unit !== "1" ? ` (${prettyUnit(s.unit)})` : ""), "num"))
          )));
          const tb = cell("tbody");
          for (const m of d.molecules) {
            const thumb = Object.assign(cell("img", null, "dc-thumb"), { src: structureUrl(m.smiles, "sm"), alt: m.id, loading: "lazy" });
            const smiSpan = Object.assign(cell("span", m.smiles, "dc-smi-short"), { title: m.smiles });
            tb.append(h("tr", "",
              h("td", "", h("div", "dc-mol-cell", thumb, h("div", "", cell("strong", m.id), smiSpan))),
              h("td", "", cell("span", labels[m.state] || m.state, `status-badge status-${m.state}`)),
              ...fields.map(f => {
                const v = m.values?.[f], td = cell("td", null, "num");
                if (v?.value != null) { td.append(document.createTextNode(String(v.value))); if (v.cached) td.append(cell("span", "⚡", "dc-cache-tag")); }
                else td.textContent = "—";
                return td;
              })
            ));
          }
          tbl.append(tb); pane.append(tbl);
        }
        item.append(pane);
      }
      return item;
    }));
  }
  return { load, focus, sync: syncComposer };
})();
openWorkspace();
