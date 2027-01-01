"use strict";
/* MolScreen Publication Figure Studio (Native SVG · Forward Screening + Inverse Design) */
window.MSFigureStudio = (() => {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const L = s => (typeof window.screenLabel === "function" ? window.screenLabel(s) : s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, t => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[t]);
  const fmtNum = (x, d = 3) => (Number.isFinite(x) ? Number(x.toFixed(d)).toString() : "—");
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const extent = arr => [Math.min(...arr), Math.max(...arr)];
  const linScale = (d0, d1, r0, r1) => v => r0 + ((v - d0) / (d1 - d0 || 1)) * (r1 - r0);
  const polyD = (pts, fx, fy) => pts.map((p, i) => `${i ? "L" : "M"}${fx(p).toFixed(1)},${fy(p).toFixed(1)}`).join(" ");
  const $ = id => document.getElementById(id);

  // Nature publication style (single default, aligned with Nature physical widths & restrained palette)
  const NATURE = {
    name: "Nature", bg: "#FFFFFF", fg: "#272727", sub: "#4D4D4D", axis: "#272727", grid: "#E5E7EB",
    boxed: false, inward: false, font: "Arial, Helvetica, 'PingFang SC', 'Microsoft YaHei', sans-serif",
    titleSize: 15.5, axisSize: 13, tickSize: 11,
    hit: "#2E9E44", parent: "#9A4D8E", pareto: "#B64342", muted: "#A8A8A8",
    palette: ["#0F4D92", "#42949E", "#8BCF8B", "#B64342", "#9A4D8E", "#3775BA", "#767676"],
    ramp: ["#0F4D92", "#42949E", "#8BCF8B", "#FFD700"],
  };
  const SIZES = {
    wide: { w: 860, h: 520, mmW: 183, mmH: 110.7, tag: "183 mm" },
    square: { w: 560, h: 450, mmW: 89, mmH: 71.5, tag: "89 mm" },
  };
  const st = { mounted: false, mode: "forward", project: "", data: null, chart: "scatter", xKey: "", yKey: "", colorKey: "__status__", scope: "accepted", sizeKey: "wide", dpi: 600, pareto: true, xDir: "max", yDir: "max", bins: 16, showGrid: true, customTitle: "", loading: false, annotations: new Map(), molSvgCache: new Map(), lastExportRows: [], lastExportCols: [], lastParetoSet: new Set() };
  let tipEl = null;
  function showTip(evt, html) {
    if (!tipEl) { tipEl = Object.assign(document.createElement("div"), { className: "figTooltip", hidden: true }); document.body.appendChild(tipEl); }
    tipEl.innerHTML = html; tipEl.hidden = false;
    const pad = 14, r = tipEl.getBoundingClientRect();
    let x = evt.clientX + pad, y = evt.clientY + pad;
    if (x + r.width > window.innerWidth - 10) x = evt.clientX - r.width - pad;
    if (y + r.height > window.innerHeight - 10) y = evt.clientY - r.height - pad;
    Object.assign(tipEl.style, { left: Math.max(8, x) + "px", top: Math.max(8, y) + "px" });
  }
  const hideTip = () => { if (tipEl) tipEl.hidden = true; };
  const withTip = (el, html) => { el.addEventListener("pointerenter", e => showTip(e, html)); el.addEventListener("pointerleave", hideTip); return el; };
  function svgEl(tag, attrs = {}, text = null) {
    const n = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) n.setAttribute(k, String(v));
    if (text !== null) n.textContent = String(text);
    return n;
  }
  const txt = (x, y, s, a = {}) => svgEl("text", { x, y, ...a }, s);
  const tx = (P, x, y, s, size, fill = P.fg, a = {}) => txt(x, y, s, { fill, "font-family": P.font, "font-size": size, ...a });
  const rect = (x, y, width, height, a = {}) => svgEl("rect", { x, y, width, height, ...a });
  const ln = (x1, y1, x2, y2, a = {}) => svgEl("line", { x1, y1, x2, y2, ...a });
  const setExport = (cols, rows, n = 0) => { st.lastExportCols = cols; st.lastExportRows = rows; return n; };
  function niceTicks(lo, hi, count = 5) {
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1];
    if (lo === hi) { const d = Math.abs(lo) > 0 ? Math.abs(lo) * 0.2 : 1; lo -= d; hi += d; }
    const rough = (hi - lo) / Math.max(2, count), pow = 10 ** Math.floor(Math.log10(rough)), norm = rough / pow;
    const step = (norm <= 1.5 ? 1 : norm <= 3 ? 2 : norm <= 7 ? 5 : 10) * pow, ticks = [];
    for (let v = Math.floor(lo / step) * step, end = Math.ceil(hi / step) * step; v <= end + step * 0.001 && ticks.length < 16; v += step) ticks.push(Math.abs(v) < step * 1e-9 ? 0 : +v.toPrecision(8));
    return ticks;
  }
  function rampColor(ramp, t) {
    const seg = clamp(t, 0, 1) * (ramp.length - 1), i = Math.min(ramp.length - 2, Math.floor(seg)), f = seg - i;
    const rgb = h => [0, 2, 4].map(o => parseInt(h.slice(1 + o, 3 + o), 16)), a = rgb(ramp[i]), b = rgb(ramp[i + 1]);
    return `rgb(${a.map((c, k) => Math.round(c + (b[k] - c) * f)).join(",")})`;
  }
  function computePareto(pts, xDir, yDir) {
    const sorted = [...pts].sort((a, b) => (xDir === "max" ? b.x - a.x : a.x - b.x) || (yDir === "max" ? b.y - a.y : a.y - b.y)), front = [];
    let bestY = yDir === "max" ? -Infinity : Infinity;
    for (const p of sorted) if (yDir === "max" ? p.y >= bestY - 1e-12 : p.y <= bestY + 1e-12) { front.push(p); bestY = p.y; }
    return front;
  }
  async function fetchMolSvg(smi) {
    if (!smi) return null;
    if (st.molSvgCache.has(smi)) return st.molSvgCache.get(smi);
    try {
      const r = await fetch(typeof window.structureUrl === "function" ? window.structureUrl(smi) : "/api/structure?smiles=" + encodeURIComponent(smi), { credentials: "same-origin" });
      const rootSvg = r.ok && new DOMParser().parseFromString(await r.text(), "image/svg+xml").querySelector("svg");
      if (!rootSvg) return null;
      const r0 = rootSvg.querySelector("rect");
      if (r0 && /fill\s*:\s*#?(fff|ffffff|rgb\(255)/i.test((r0.getAttribute("style") || "") + " " + (r0.getAttribute("fill") || ""))) r0.remove();
      rootSvg.querySelectorAll("metadata").forEach(m => m.remove());
      const ser = new XMLSerializer(), viewBox = rootSvg.getAttribute("viewBox") || `0 0 ${rootSvg.getAttribute("width") || 240} ${rootSvg.getAttribute("height") || 160}`;
      const entry = { viewBox, inner: [...rootSvg.childNodes].filter(n => n.nodeType === 1 && n.localName !== "metadata").map(n => ser.serializeToString(n)).join("") };
      st.molSvgCache.set(smi, entry);
      return entry;
    } catch { return null; }
  }

  const metricInfo = key => (st.data?.metrics || []).find(x => x.key === key) || (key === "score" ? { key, label: L("综合评分"), unit: "" } : key === "gen" ? { key, label: L("代数"), unit: "" } : { key, label: key, unit: "" });
  const metricAxisLabel = key => { const m = metricInfo(key), u = m.unit === "A^2" ? "Å²" : m.unit; return u && u !== "1" ? `${L(m.label || key)} (${u})` : L(m.label || key); };
  const valOf = (it, k) => { const v = k === "score" ? it.score : k === "gen" ? it.gen : it.values?.[k]; return Number.isFinite(v) ? v : null; };
  const chartTitle = suffix => st.customTitle.trim() || `${st.data.project || "MolScreen"} · ${suffix}`;
  function filteredItems() {
    const items = st.data?.items || [];
    if (st.mode !== "inverse") return st.scope === "accepted" ? items.filter(it => it.state === "accepted") : items;
    if (st.scope === "hits") return items.filter(it => it.id === "M0" || it.hit);
    return st.scope === "accepted" ? items.filter(it => it.id === "M0" || it.status === "accepted" || it.score != null) : items;
  }
  function pickDefaultKeys(data) {
    const keys = (data.metrics || []).map(m => m.key), isInv = st.mode === "inverse", pool = isInv ? keys.filter(k => k !== "score") : keys;
    if (!(isInv ? ["scatter", "evolution", "compare", "hist"] : ["scatter", "funnel", "hist"]).includes(st.chart)) st.chart = isInv || keys.length >= 2 ? "scatter" : "funnel";
    if (!st.xKey || !keys.includes(st.xKey)) st.xKey = pool[0] || keys[0] || (isInv ? "score" : "");
    if (!st.yKey || !keys.includes(st.yKey)) st.yKey = pool[1] || (isInv && keys.includes("score") ? "score" : keys[0] || "");
    if (isInv && st.xKey === st.yKey && keys.length > 1) st.yKey = keys.find(k => k !== st.xKey) || st.yKey;
    if (!st.colorKey) st.colorKey = isInv ? "__gen__" : "__status__";
  }

  const TOP_BTNS = [
    ["figExportSvg", () => "导出矢量 SVG", "figPrimary", exportSvg],
    ["figExportPng", () => `导出 ${st.dpi} DPI PNG`, "figSoft", exportPng],
    ["figExportCsv", () => "导出原始数据 (.csv)", "", exportCsv],
    ["figExportPy", () => "导出 Python 脚本 (.py)", "", exportPython],
    ["figReloadBtn", () => "刷新数据", "", () => reloadData(true)],
  ];
  function mountShell() {
    const root = $("figureStudioRoot");
    if (!root || st.mounted) return root;
    const btns = TOP_BTNS.map(([id, fn, cls]) => `<button type="button" id="${id}"${cls ? ` class="${cls}"` : ""}>${esc(L(fn()))}</button>`).join("");
    root.innerHTML = `<div class="figShell"><div class="figTopbar"><div class="figIdentity"><h1 id="figHeading">${esc(L("科研出图工作台"))}</h1><span id="figSub"></span></div><div class="figExportBar">${btns}</div></div>`
      + `<div class="figGrid"><aside class="figSidebar" id="figSidebar"></aside><section class="figStageCard"><div class="figPaperWrap" id="figPaperWrap"><svg id="figMasterSvg" xmlns="http://www.w3.org/2000/svg"></svg></div>`
      + `<div class="figStageFoot"><span id="figStatsNote"></span><span id="figInteractHint">${esc(L("点击散点可贴出/移除 2D 分子结构卡片，拖动卡片可调整位置防遮挡"))}</span></div></section></div></div>`;
    st.mounted = true;
    for (const [id, , , fn] of TOP_BTNS) $(id).onclick = fn;
    return root;
  }

  const optsHtml = (pairs, sel) => pairs.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(sel) ? "selected" : ""}>${esc(t)}</option>`).join("");
  const fieldHtml = (lbl, ctrl) => `<div class="figField"><label>${esc(lbl)}</label>${ctrl}</div>`;
  const selField = (id, lbl, pairs, sel) => fieldHtml(lbl, `<select id="${id}">${optsHtml(pairs, sel)}</select>`);
  const groupHtml = (title, body, right = "") => `<div class="figGroup"><div class="figGroupTitle"><span>${esc(title)}</span>${right}</div>${body}</div>`;
  const pillBtns = (attr, pairs, cur) => pairs.map(([k, t]) => `<button type="button" data-${attr}="${k}" class="${cur === k ? "active" : ""}">${esc(t)}</button>`).join("");

  function renderSidebar() {
    const sb = $("figSidebar");
    if (!sb || !st.data) return;
    const isInv = st.mode === "inverse", ms = st.data.metrics || [];
    const charts = isInv ? [["scatter", L("性质散点 / 帕累托")], ["evolution", L("代际演化跃迁")], ["compare", L("母体 vs Top 对比")], ["hist", L("单指标分布")]]
      : [["scatter", L("性质散点 / 帕累托")], ["funnel", L("多级漏斗收敛")], ["hist", L("单指标分布")]];
    const mPairs = ms.map(m => [m.key, `${L(m.label)}${m.unit && m.unit !== "1" ? ` (${m.unit})` : ""}`]);
    const cPairs = [...(isInv ? [["__gen__", L("按进化代数着色")], ["__status__", L("按达标状态着色")]] : [["__status__", L("按筛选状态着色")]]), ...ms.map(m => [m.key, `${L("热力")}: ${L(m.label)}`])];
    const sPairs = isInv ? [["accepted", L("仅已计算")], ["hits", L("仅已达标 + 母体")], ["all", L("全部含预测")]] : [["accepted", L("仅已入选")], ["all", L("全部含待算与淘汰")]];
    const dirOpts = (ax, sel) => optsHtml([["max", `${ax} ↑ ${L("越大越好")}`], ["min", `${ax} ↓ ${L("越小越好")}`]], sel);
    const szPairs = [["wide", L("Nature 双栏 (183 mm)")], ["square", L("Nature 单栏 (89 mm)")]];
    const axisMap = {
      scatter: selField("figXSel", L("X 轴指标"), mPairs, st.xKey) + selField("figYSel", L("Y 轴指标"), mPairs, st.yKey)
        + selField("figColorSel", L("着色依据"), cPairs, st.colorKey) + selField("figScopeSel", L("数据子集"), sPairs, st.scope)
        + `<label class="figCheck"><input type="checkbox" id="figParetoChk" ${st.pareto ? "checked" : ""}>${esc(L("绘制帕累托前沿"))}</label>`
        + `<div class="figRow" ${st.pareto ? "" : "hidden"}><select id="figXDir" aria-label="X direction">${dirOpts("X", st.xDir)}</select><select id="figYDir" aria-label="Y direction">${dirOpts("Y", st.yDir)}</select></div>`,
      hist: selField("figXSel", L("分布指标"), mPairs, st.xKey) + selField("figScopeSel", L("数据子集"), sPairs, st.scope)
        + fieldHtml(`${L("分箱数")} (${st.bins})`, `<input type="range" id="figBins" min="8" max="32" value="${st.bins}">`),
      evolution: selField("figYSel", L("纵轴演化指标"), mPairs, st.yKey) + selField("figScopeSel", L("数据子集"), sPairs, st.scope),
      compare: `<p class="figHint">${esc(L("自动对比母体 M0 与 Top-6 候选（或你加入对比栏的分子）在各目标上的相对变化 Δ。"))}</p>`,
      funnel: `<p class="figHint">${esc(L("展示各筛选层级的通过数、留存率与核心阈值，导出纯白矢量图可直接用于论文方法图。"))}</p>`,
    };
    const calloutHtml = st.chart !== "scatter" ? "" : groupHtml(L("2D 分子结构标注"),
      `<div class="figMiniBtns"><button type="button" id="figAutoTop">${esc(L("标注 Top-4"))}</button><button type="button" id="figAutoPareto">${esc(L("标注前沿"))}</button><button type="button" id="figClearAnn">${esc(L("清空标注"))}</button></div>`
      + `<p class="figHint">${esc(L("点击散点添加/移除 RDKit 矢量结构式，按住结构卡片可自由拖动。"))}</p>`, `<span>${st.annotations.size}</span>`);

    sb.innerHTML = groupHtml(L("图表类型"), `<div class="figTypePills">${pillBtns("chart", charts, st.chart)}</div>`)
      + groupHtml(L("数据与坐标轴"), axisMap[st.chart] || "") + calloutHtml
      + groupHtml(L("Nature 期刊版式"),
        `<div class="figRow"><select id="figSizeSel" aria-label="Canvas ratio" style="flex:1.5">${optsHtml(szPairs, st.sizeKey)}</select><select id="figDpiSel" aria-label="PNG DPI">${optsHtml([[600, "600 DPI"], [300, "300 DPI"]], st.dpi)}</select></div>`
        + `<label class="figCheck"><input type="checkbox" id="figGridChk" ${st.showGrid ? "checked" : ""}>${esc(L("显示淡色辅助网格线"))}</label>`
        + fieldHtml(L("自定义图标题（留空自动）"), `<input type="text" id="figTitleInp" value="${esc(st.customTitle)}" placeholder="${esc(L("自动使用项目与指标名称"))}">`));

    sb.querySelectorAll("[data-chart]").forEach(b => { b.onclick = () => { st.chart = b.dataset.chart; renderSidebar(); renderFigure(); }; });
    const on = (id, ev, fn) => { const el = $(id); if (el) el[ev] = fn; };
    const simple = { figXSel: ["xKey", 1], figYSel: ["yKey", 1], figColorSel: ["colorKey"], figParetoChk: ["pareto", 0, 1], figXDir: ["xDir"], figYDir: ["yDir"], figSizeSel: ["sizeKey"], figGridChk: ["showGrid"] };
    for (const [id, [k, clr, side]] of Object.entries(simple)) on(id, "onchange", e => { st[k] = e.target.type === "checkbox" ? e.target.checked : e.target.value; if (clr) st.annotations.clear(); if (side) renderSidebar(); renderFigure(); });
    on("figBins", "oninput", e => { st.bins = Number(e.target.value) || 16; renderSidebar(); renderFigure(); });
    on("figTitleInp", "oninput", e => { st.customTitle = e.target.value; renderFigure(); });
    on("figScopeSel", "onchange", async e => { st.scope = e.target.value; st.mode === "forward" ? await reloadData(false) : renderFigure(); });
    on("figDpiSel", "onchange", e => { st.dpi = Number(e.target.value) || 600; if ($("figExportPng")) $("figExportPng").textContent = L(`导出 ${st.dpi} DPI PNG`); });
    on("figAutoTop", "onclick", () => autoAnnotate("top")); on("figAutoPareto", "onclick", () => autoAnnotate("pareto"));
    on("figClearAnn", "onclick", () => { st.annotations.clear(); renderSidebar(); renderFigure(); });
  }
  const buildScatterPoints = () => filteredItems().reduce((out, it) => {
    const x = valOf(it, st.xKey), y = valOf(it, st.yKey);
    if (x !== null && y !== null) out.push({ id: it.id, smi: it.smi, x, y, gen: it.gen ?? 0, hit: !!it.hit, cVal: st.colorKey.startsWith("__") ? null : valOf(it, st.colorKey), state: it.state || it.status || "", score: it.score ?? null, raw: it });
    return out;
  }, []);
  async function autoAnnotate(mode) {
    const pts = st.data ? buildScatterPoints() : [];
    if (!pts.length) return;
    st.annotations.clear();
    let picks = mode === "pareto" && st.lastParetoSet.size
      ? pts.filter(p => st.lastParetoSet.has(p.id)).slice(0, 5)
      : [...pts].sort((a, b) => (+!!b.hit - +!!a.hit) || ((b.score ?? -1e9) - (a.score ?? -1e9)) || (st.yDir === "max" ? b.y - a.y : a.y - b.y)).slice(0, 4);
    if (mode !== "pareto") { const root = pts.find(p => p.id === "M0"); if (root && !picks.some(p => p.id === "M0")) picks.unshift(root); picks = picks.slice(0, 4); }
    await Promise.all(picks.map(p => fetchMolSvg(p.smi)));
    const [xLo, xHi] = extent(pts.map(q => q.x)), xMid = pts.length > 1 ? (xLo + xHi) / 2 : 0;
    picks.forEach((p, i) => st.annotations.set(p.id, { dx: pts.length > 1 && p.x > xMid ? -148 : 28, dy: (i % 2 === 0 ? -84 : 26) + (i >= 2 ? (i % 2 === 0 ? -16 : 16) : 0) }));
    renderSidebar(); renderFigure();
  }

  function initCanvas(svg, P, { w, h }, title, cx = w / 2, ty = 30) {
    svg.appendChild(rect(0, 0, w, h, { fill: P.bg }));
    if (title) svg.appendChild(tx(P, cx, ty, title, P.titleSize, P.fg, { "text-anchor": "middle", "font-weight": 700 }));
  }
  const emptyMsg = (svg, P, { w, h }, msg) => { svg.appendChild(tx(P, w / 2, h / 2, msg, 14, P.sub, { "text-anchor": "middle" })); return setExport([], []); };

  function drawAxesFrame(svg, P, { x0, y0, x1, y1, w, h }, xTicks, yTicks, xScale, yScale, xLabel, yLabel, titleText, catX = false) {
    initCanvas(svg, P, { w, h }, titleText, (x0 + x1) / 2);
    if (st.showGrid) {
      const gg = svgEl("g", { stroke: P.grid, "stroke-width": 1, "stroke-dasharray": "3,3" });
      if (!catX) xTicks.forEach(t => { const px = xScale(t); if (px >= x0 - 1 && px <= x1 + 1) gg.appendChild(ln(px, y0, px, y1)); });
      yTicks.forEach(t => { const py = yScale(t); if (py >= y0 - 1 && py <= y1 + 1) gg.appendChild(ln(x0, py, x1, py)); });
      svg.appendChild(gg);
    }
    const sp = svgEl("g", { stroke: P.axis, "stroke-width": 1.35, fill: "none" });
    if (P.boxed) sp.appendChild(rect(x0, y0, x1 - x0, y1 - y0)); else sp.append(ln(x0, y1, x1, y1), ln(x0, y0, x0, y1));
    const tkLen = P.inward ? -5 : 5, tg = svgEl("g", { "font-family": P.font, "font-size": P.tickSize, fill: P.sub });
    if (catX) xTicks.forEach(t => { tg.appendChild(txt(t.x, y1 + 19, t.label, { "text-anchor": "middle", fill: P.fg, "font-weight": 600 })); if (t.sub) tg.appendChild(txt(t.x, y1 + 33, t.sub, { "text-anchor": "middle", "font-size": 10 })); });
    else xTicks.forEach(t => { const px = xScale(t); if (px >= x0 - 2 && px <= x1 + 2) tg.append(ln(px, y1, px, y1 + tkLen, { stroke: P.axis, "stroke-width": 1.2 }), txt(px, y1 + 18, fmtNum(t, 3), { "text-anchor": "middle" })); });
    yTicks.forEach(t => { const py = yScale(t); if (py >= y0 - 2 && py <= y1 + 2) tg.append(ln(x0, py, x0 - (catX ? 5 : tkLen), py, { stroke: P.axis, "stroke-width": 1.2 }), txt(x0 - 10, py + 4, fmtNum(t, 3), { "text-anchor": "end" })); });
    const axA = { "text-anchor": "middle", "font-weight": 600 };
    svg.append(sp, tg, tx(P, (x0 + x1) / 2, h - 18, xLabel, P.axisSize, P.fg, axA), tx(P, 20, (y0 + y1) / 2, yLabel, P.axisSize, P.fg, { ...axA, transform: `rotate(-90 20 ${(y0 + y1) / 2})` }));
  }

  function renderScatter(svg, P, size) {
    const pts = buildScatterPoints(), { w, h } = size, x0 = 78, y0 = 54, x1 = w - 122, y1 = h - 62;
    if (!pts.length) { initCanvas(svg, P, size, ""); return emptyMsg(svg, P, size, L("当前坐标轴下暂无可绘制的数值点，请切换指标或扩大数据子集。")); }
    const [xMin, xMax] = extent(pts.map(p => p.x)), [yMin, yMax] = extent(pts.map(p => p.y));
    const xPad = (xMax - xMin || Math.abs(xMax) * 0.1 || 1) * 0.08, yPad = (yMax - yMin || Math.abs(yMax) * 0.1 || 1) * 0.08;
    const xTicks = niceTicks(xMin - xPad, xMax + xPad, 6), yTicks = niceTicks(yMin - yPad, yMax + yPad, 5);
    const xScale = linScale(xTicks[0], xTicks[xTicks.length - 1], x0, x1), yScale = linScale(yTicks[0], yTicks[yTicks.length - 1], y1, y0);
    drawAxesFrame(svg, P, { x0, y0, x1, y1, w, h }, xTicks, yTicks, xScale, yScale, metricAxisLabel(st.xKey), metricAxisLabel(st.yKey), chartTitle(`${L(metricInfo(st.xKey).label)} vs ${L(metricInfo(st.yKey).label)}`));
    const paretoPts = st.pareto ? computePareto(pts.filter(p => p.id !== "M0"), st.xDir, st.yDir) : [];
    st.lastParetoSet = new Set(paretoPts.map(p => p.id));
    if (st.pareto && paretoPts.length >= 2) svg.appendChild(svgEl("path", { d: polyD(paretoPts, p => xScale(p.x), p => yScale(p.y)), fill: "none", stroke: P.pareto, "stroke-width": 2, "stroke-dasharray": "6,4", opacity: 0.9 }));
    const continuous = !st.colorKey.startsWith("__"), cVals = continuous ? pts.map(p => p.cVal).filter(v => v !== null) : [], [cMin, cMax] = cVals.length ? extent(cVals) : [0, 1];
    const pointColor = p => p.id === "M0" ? P.parent : continuous ? (p.cVal === null ? P.muted : rampColor(P.ramp, (p.cVal - cMin) / (cMax - cMin || 1)))
      : st.colorKey === "__gen__" ? P.palette[(p.gen || 0) % P.palette.length] : (p.hit || p.state === "accepted") ? P.hit : p.state === "waiting" ? P.palette[1] : P.muted;
    const ordered = [...pts].sort((a, b) => (+!!a.hit - +!!b.hit) || (+st.lastParetoSet.has(a.id) - +st.lastParetoSet.has(b.id)) || (+(a.id === "M0") - +(b.id === "M0")));
    const pg = svgEl("g"), posMap = new Map();
    for (const p of ordered) {
      const cx = xScale(p.x), cy = yScale(p.y), isPar = st.lastParetoSet.has(p.id), isAnn = st.annotations.has(p.id);
      posMap.set(p.id, { cx, cy, p });
      const el = p.id === "M0"
        ? svgEl("polygon", { class: "fig-pt", points: `${cx},${cy - 8} ${cx + 8},${cy} ${cx},${cy + 8} ${cx - 8},${cy}`, fill: P.parent, stroke: "#FFFFFF", "stroke-width": 1.8 })
        : svgEl("circle", { class: "fig-pt", cx, cy, r: isAnn ? 6.5 : isPar ? 5.6 : p.hit ? 5 : 4.2, fill: pointColor(p), "fill-opacity": isPar || p.hit || isAnn ? 0.94 : 0.72, stroke: isAnn ? P.fg : isPar ? P.pareto : "#FFFFFF", "stroke-width": isAnn ? 2 : isPar ? 1.6 : 0.9 });
      withTip(el, `<b>${esc(p.id)}</b>${p.id === "M0" ? " · " + esc(L("母体")) : (st.mode === "inverse" ? ` · G${p.gen}` : "")}${isPar ? " · ★ Pareto" : ""}<div>${esc(L(metricInfo(st.xKey).label))}: <b>${fmtNum(p.x)}</b></div><div>${esc(L(metricInfo(st.yKey).label))}: <b>${fmtNum(p.y)}</b></div>${p.smi ? `<code>${esc(p.smi)}</code>` : ""}`);
      el.addEventListener("click", async () => {
        if (st.annotations.has(p.id)) st.annotations.delete(p.id);
        else { await fetchMolSvg(p.smi); st.annotations.set(p.id, { dx: cx > (x0 + x1) / 2 ? -156 : 34, dy: cy < (y0 + y1) / 2 ? 26 : -86 }); }
        renderSidebar(); renderFigure();
      });
      pg.appendChild(el);
    }
    svg.appendChild(pg);
    const lx = x1 + 18;
    if (continuous) {
      const defs = svgEl("defs"), lg = svgEl("linearGradient", { id: "figColorRamp", x1: "0%", y1: "100%", x2: "0%", y2: "0%" }), barH = Math.min(200, (y1 - y0) * 0.6), barY = y0 + 20;
      P.ramp.forEach((c, i) => lg.appendChild(svgEl("stop", { offset: `${(i / (P.ramp.length - 1)) * 100}%`, "stop-color": c })));
      defs.appendChild(lg);
      svg.append(defs, tx(P, lx, barY - 8, L(metricInfo(st.colorKey).label).slice(0, 14), 11, P.fg, { "font-weight": 600 }), rect(lx, barY, 14, barH, { rx: 3, fill: "url(#figColorRamp)", stroke: P.grid }), tx(P, lx + 20, barY + 9, fmtNum(cMax, 2), 10.5, P.sub), tx(P, lx + 20, barY + barH, fmtNum(cMin, 2), 10.5, P.sub));
    } else {
      const leg = svgEl("g", { "font-family": P.font, "font-size": 11, fill: P.fg }), itemsLeg = st.mode === "inverse" ? [[P.parent, L("母体 M0"), "diamond"]] : [];
      if (st.colorKey === "__gen__") [...new Set(pts.map(p => p.gen))].filter(g => g > 0).sort((a, b) => a - b).forEach(g => itemsLeg.push([P.palette[g % P.palette.length], `G${g}`, "circle"]));
      else itemsLeg.push([P.hit, st.mode === "inverse" ? L("已达标") : L("已入选"), "circle"], [P.muted, st.mode === "inverse" ? L("其他候选") : L("其他分子"), "circle"]);
      if (st.pareto && paretoPts.length >= 2) itemsLeg.push([P.pareto, L("帕累托前沿"), "line"]);
      itemsLeg.forEach(([col, label, shape], i) => {
        const ry = y0 + 18 + i * 22;
        leg.append(shape === "diamond" ? svgEl("polygon", { points: `${lx + 5},${ry - 5} ${lx + 10},${ry} ${lx + 5},${ry + 5} ${lx},${ry}`, fill: col })
          : shape === "line" ? ln(lx - 1, ry, lx + 13, ry, { stroke: col, "stroke-width": 2, "stroke-dasharray": "4,3" })
          : svgEl("circle", { cx: lx + 5, cy: ry, r: 4.5, fill: col }), txt(lx + 17, ry + 4, label));
      });
      svg.appendChild(leg);
    }
    const cg = svgEl("g"), cw = 128, ch = 92;
    const minBx = Math.max(8, x0 + 4), maxBx = Math.max(minBx, x1 - cw - 6), minBy = Math.max(8, y0 + 4), maxBy = Math.max(minBy, y1 - ch - 4);
    for (const [id, off] of st.annotations.entries()) {
      const entry = posMap.get(id);
      if (!entry) continue;
      const { cx, cy, p } = entry, bx = clamp(cx + off.dx, minBx, maxBx), by = clamp(cy + off.dy, minBy, maxBy);
      const line = ln(cx, cy, bx + cw / 2 < cx ? bx + cw : bx, by + ch / 2, { stroke: P.fg, "stroke-width": 1.15, "stroke-dasharray": "3,2", opacity: 0.75 });
      const card = svgEl("g", { class: "fig-callout", transform: `translate(${bx.toFixed(1)},${by.toFixed(1)})` });
      card.append(rect(0, 0, cw, ch, { rx: 8, fill: "#FFFFFF", stroke: p.id === "M0" ? P.parent : st.lastParetoSet.has(id) ? P.pareto : P.axis, "stroke-width": 1.2 }),
        tx(P, 7, 14, p.id === "M0" ? `M0 (${L("母体")})` : p.id, 10.5, P.fg, { "font-weight": 700 }),
        tx(P, cw - 7, 14, `(${fmtNum(p.x, 2)}, ${fmtNum(p.y, 2)})`, 9.5, P.sub, { "text-anchor": "end" }));
      const molVec = st.molSvgCache.get(p.smi);
      if (molVec) { const s = svgEl("svg", { x: 4, y: 18, width: cw - 8, height: ch - 22, viewBox: molVec.viewBox, preserveAspectRatio: "xMidYMid meet" }); s.innerHTML = molVec.inner; card.appendChild(s); }
      else { card.appendChild(tx(P, cw / 2, ch / 2 + 8, L("加载结构…"), 10, P.sub, { "text-anchor": "middle" })); fetchMolSvg(p.smi).then(v => { if (v) renderFigure(); }); }
      card.addEventListener("pointerdown", evt => {
        evt.stopPropagation();
        const ctm = svg.getScreenCTM();
        if (!ctm) return;
        const inv = ctm.inverse(), pt0 = svg.createSVGPoint(), toSvg = e => { pt0.x = e.clientX; pt0.y = e.clientY; return pt0.matrixTransform(inv); };
        const start = toSvg(evt), origDx = off.dx, origDy = off.dy;
        card.classList.add("dragging"); card.setPointerCapture(evt.pointerId);
        const onMove = me => {
          const cur = toSvg(me); off.dx = origDx + cur.x - start.x; off.dy = origDy + cur.y - start.y;
          const nx = clamp(cx + off.dx, minBx, maxBx), ny = clamp(cy + off.dy, minBy, maxBy);
          card.setAttribute("transform", `translate(${nx.toFixed(1)},${ny.toFixed(1)})`);
          line.setAttribute("x2", (nx + cw / 2 < cx ? nx + cw : nx).toFixed(1)); line.setAttribute("y2", (ny + ch / 2).toFixed(1));
        };
        const onUp = () => { card.classList.remove("dragging"); evs.forEach(([e, f]) => card.removeEventListener(e, f)); };
        const evs = [["pointermove", onMove], ["pointerup", onUp], ["pointercancel", onUp]];
        evs.forEach(([e, f]) => card.addEventListener(e, f));
      });
      cg.append(line, card);
    }
    svg.appendChild(cg);
    const allKeys = (st.data.metrics || []).map(m => m.key), gk = st.mode === "inverse" ? "gen" : "state";
    const cols = ["id", "smiles", gk, "is_hit", "is_pareto", "is_annotated", st.xKey, st.yKey, ...allKeys.filter(k => k !== st.xKey && k !== st.yKey)];
    const rows = pts.map(p => ({ ...Object.fromEntries(allKeys.map(k => [k, valOf(p.raw, k) ?? ""])), id: p.id, smiles: p.smi, [gk]: st.mode === "inverse" ? p.gen : p.state, is_hit: p.hit ? 1 : 0, is_pareto: st.lastParetoSet.has(p.id) ? 1 : 0, is_annotated: st.annotations.has(p.id) ? 1 : 0, [st.xKey]: p.x, [st.yKey]: p.y }));
    return setExport(cols, rows, pts.length);
  }

  function renderHist(svg, P, size) {
    const vals = filteredItems().map(it => ({ id: it.id, smi: it.smi, v: valOf(it, st.xKey), state: it.state || it.status || "", gen: it.gen ?? 0 })).filter(r => r.v !== null);
    const { w, h } = size, x0 = 76, y0 = 54, x1 = w - 40, y1 = h - 62;
    if (!vals.length) { initCanvas(svg, P, size, ""); return emptyMsg(svg, P, size, L("当前指标下暂无有效数值。")); }
    const nums = vals.map(r => r.v), [vMin, vMax] = extent(nums), span = vMax - vMin || Math.abs(vMax) * 0.2 || 1;
    const nBins = clamp(st.bins || 16, 6, 36), bw = span / nBins, counts = new Array(nBins).fill(0);
    for (const v of nums) counts[clamp(Math.floor((v - vMin) / bw), 0, nBins - 1)]++;
    const xTicks = niceTicks(vMin, vMax, 6), yTicks = niceTicks(0, Math.max(...counts, 1) * 1.15, 5);
    const dX0 = Math.min(xTicks[0], vMin), dX1 = Math.max(xTicks[xTicks.length - 1], vMax), dY1 = yTicks[yTicks.length - 1];
    const xScale = linScale(dX0, dX1, x0, x1), yScale = linScale(0, dY1, y1, y0), mi = metricInfo(st.xKey);
    drawAxesFrame(svg, P, { x0, y0, x1, y1, w, h }, xTicks, yTicks, xScale, yScale, metricAxisLabel(st.xKey), L("分子数量 (Count)"), chartTitle(`${L(mi.label)} ${L("分布")}`));
    if (mi.min != null || mi.max != null) {
      const bx0 = xScale(mi.min != null ? Math.max(dX0, mi.min) : dX0), bx1 = xScale(mi.max != null ? Math.min(dX1, mi.max) : dX1);
      if (bx1 > bx0) svg.appendChild(rect(bx0, y0, bx1 - bx0, y1 - y0, { fill: P.hit, opacity: 0.08 }));
    }
    const bg = svgEl("g");
    for (let i = 0; i < nBins; i++) {
      const b0 = vMin + i * bw, b1 = b0 + bw, rx = xScale(b0), ry = yScale(counts[i]);
      bg.appendChild(withTip(rect(rx, ry, Math.max(2, xScale(b1) - rx - 1.5), y1 - ry, { rx: 2, fill: P.palette[0], "fill-opacity": 0.72, stroke: "#FFFFFF", "stroke-width": 0.8 }),
        `<b>${fmtNum(b0, 3)} ~ ${fmtNum(b1, 3)}</b><div>${esc(L("数量"))}: <b>${counts[i]}</b> (${((counts[i] / nums.length) * 100).toFixed(1)}%)</div>`));
    }
    const mean = nums.reduce((a, b) => a + b, 0) / nums.length, sd = Math.sqrt(nums.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, nums.length)) || span * 0.1;
    const hBw = Math.max(bw * 0.6, 1.06 * sd * (nums.length ** -0.2)), mx = xScale(mean), m0 = vals.find(r => r.id === "M0");
    const kdePts = Array.from({ length: 73 }, (_, i) => {
      const xv = dX0 + (i / 72) * (dX1 - dX0), s = nums.reduce((acc, v) => acc + Math.exp(-0.5 * ((xv - v) / hBw) ** 2), 0);
      return [xScale(xv), yScale(Math.min(dY1, (s / (hBw * Math.sqrt(2 * Math.PI))) * bw))];
    });
    svg.append(bg, svgEl("path", { d: polyD(kdePts, p => p[0], p => p[1]), fill: "none", stroke: P.palette[3], "stroke-width": 2.2 }),
      ln(mx, y0, mx, y1, { stroke: P.fg, "stroke-width": 1.3, "stroke-dasharray": "4,3" }), tx(P, mx + 5, y0 + 14, `${L("均值")} ${fmtNum(mean, 2)}`, 10.5, P.fg, { "font-weight": 600 }));
    if (m0) { const px = xScale(m0.v); svg.append(ln(px, y0, px, y1, { stroke: P.parent, "stroke-width": 1.8 }), tx(P, px + 5, y0 + 30, `M0 ${fmtNum(m0.v, 2)}`, 10.5, P.parent, { "font-weight": 700 })); }
    const gk = st.mode === "inverse" ? "gen" : "state";
    return setExport(["id", "smiles", gk, st.xKey], vals.map(r => ({ id: r.id, smiles: r.smi, [gk]: st.mode === "inverse" ? r.gen : r.state, [st.xKey]: r.v })), vals.length);
  }

  function renderFunnel(svg, P, size) {
    const stages = st.data.stages || [], { w, h } = size;
    initCanvas(svg, P, size, chartTitle(L("多级筛选漏斗收敛")), w / 2, 32);
    if (!stages.length) return emptyMsg(svg, P, size, L("暂无正向筛选层级数据。"));
    const total = Math.max(st.data.total_mols || 0, ...stages.map(s => s.entered || 0), 1);
    const rows = [
      { label: L("初始分子库"), rule: `n = ${total.toLocaleString()}`, count: total, pct: 100, isRoot: true },
      ...stages.map((s, i) => ({
        label: `S${i + 1} · ${L(s.name || s.field)}`, count: s.passed, rejected: s.rejected, pct: total ? (s.passed / total) * 100 : 0,
        rule: `${s.min != null && s.max != null ? `[${s.min}, ${s.max}]` : s.min != null ? `≥ ${s.min}` : s.max != null ? `≤ ${s.max}` : ""} ${s.unit && s.unit !== "1" ? s.unit : ""}`.trim(),
      })),
    ];
    const leftX = 240, maxW = w - 135 - leftX, topY = 66, rowH = Math.min(54, (h - 92) / rows.length), barH = Math.max(18, rowH * 0.56);
    rows.forEach((r, idx) => {
      const cy = topY + idx * rowH + rowH / 2, bw = Math.max(6, (r.count / total) * maxW), col = r.isRoot ? P.palette[5] : P.palette[idx % P.palette.length];
      svg.append(tx(P, leftX - 14, cy - 2, r.label, 12.5, P.fg, { "text-anchor": "end", "font-weight": 650 }),
        ...(r.rule ? [tx(P, leftX - 14, cy + 13, r.rule, 10.5, P.sub, { "text-anchor": "end" })] : []),
        rect(leftX, cy - barH / 2, maxW, barH, { rx: 5, fill: P.grid, opacity: 0.45 }),
        withTip(rect(leftX, cy - barH / 2, bw, barH, { rx: 5, fill: col, "fill-opacity": 0.88 }), `<b>${esc(r.label)}</b><div>${esc(L("通过"))}: <b>${r.count.toLocaleString()}</b> (${r.pct.toFixed(1)}%)</div>${r.rejected != null ? `<div>${esc(L("淘汰"))}: ${r.rejected.toLocaleString()}</div>` : ""}`),
        tx(P, leftX + maxW + 10, cy + 4, `${r.count.toLocaleString()} (${r.pct.toFixed(1)}%)`, 12, P.fg, { "font-weight": 650 }));
    });
    return setExport(["stage", "field", "name", "unit", "min", "max", "entered", "passed", "rejected", "waiting", "missing", "retention_pct"],
      stages.map((s, i) => ({ stage: i + 1, field: s.field, name: s.name, unit: s.unit || "", min: s.min ?? "", max: s.max ?? "", entered: s.entered, passed: s.passed, rejected: s.rejected, waiting: s.waiting, missing: s.missing, retention_pct: total ? +((s.passed / total) * 100).toFixed(2) : 0 })), stages.length);
  }

  function renderEvolution(svg, P, size) {
    const byGen = new Map(), rowsOut = [];
    for (const it of filteredItems()) {
      const v = valOf(it, st.yKey);
      if (v === null) continue;
      const g = it.gen ?? 0;
      (byGen.get(g) || byGen.set(g, []).get(g)).push({ ...it, v });
      rowsOut.push({ id: it.id, smiles: it.smi, gen: g, is_hit: it.hit ? 1 : 0, op: it.op || "", [st.yKey]: v });
    }
    const { w, h } = size, x0 = 78, y0 = 54, x1 = w - 42, y1 = h - 62, gens = [...byGen.keys()].sort((a, b) => a - b);
    if (!gens.length) { initCanvas(svg, P, size, ""); return emptyMsg(svg, P, size, L("当前指标下暂无代际数值。")); }
    const [vLo, vHi] = extent(rowsOut.map(r => r[st.yKey])), yTicks = niceTicks(vLo, vHi, 5);
    const yScale = linScale(yTicks[0], yTicks[yTicks.length - 1], y1, y0), xScale = idx => x0 + ((idx + 0.5) / gens.length) * (x1 - x0);
    drawAxesFrame(svg, P, { x0, y0, x1, y1, w, h }, gens.map((g, idx) => ({ x: xScale(idx), label: g === 0 ? "G0 (M0)" : `G${g}`, sub: `n=${byGen.get(g).length}` })),
      yTicks, xScale, yScale, L("进化代数 (Generation)"), metricAxisLabel(st.yKey), chartTitle(`${L("代际演化跃迁")} (${L(metricInfo(st.yKey).label)})`), true);
    const m0Val = byGen.get(0)?.[0]?.v;
    if (m0Val != null) svg.appendChild(ln(x0, yScale(m0Val), x1, yScale(m0Val), { stroke: P.parent, "stroke-width": 1.3, "stroke-dasharray": "5,4", opacity: 0.75 }));
    const bestPts = [], boxW = Math.min(54, ((x1 - x0) / gens.length) * 0.38);
    gens.forEach((g, idx) => {
      const cx = xScale(idx), list = byGen.get(g).sort((a, b) => a.v - b.v), vs = list.map(r => r.v), col = g === 0 ? P.parent : P.palette[g % P.palette.length];
      if (vs.length >= 3) {
        const q1 = vs[Math.floor(vs.length * 0.25)], med = vs[Math.floor(vs.length * 0.5)], q3 = vs[Math.floor(vs.length * 0.75)];
        svg.append(ln(cx, yScale(vs[vs.length - 1]), cx, yScale(vs[0]), { stroke: col, "stroke-width": 1.3 }),
          rect(cx - boxW / 2, yScale(q3), boxW, Math.max(2, yScale(q1) - yScale(q3)), { rx: 3, fill: col, "fill-opacity": 0.16, stroke: col, "stroke-width": 1.5 }),
          ln(cx - boxW / 2, yScale(med), cx + boxW / 2, yScale(med), { stroke: col, "stroke-width": 2.3 }));
      }
      list.forEach((item, k) => {
        const jitter = list.length === 1 ? 0 : (((k * 2654435761) % 1000) / 1000 - 0.5) * boxW * 0.85;
        svg.appendChild(withTip(svgEl("circle", { cx: cx + jitter, cy: yScale(item.v), r: item.id === "M0" ? 6 : item.hit ? 4.8 : 3.6, fill: item.hit ? P.hit : col, "fill-opacity": 0.82, stroke: "#FFFFFF", "stroke-width": 0.8, class: "fig-pt" }),
          `<b>${esc(item.id)}</b> · G${g}<div>${esc(L(metricInfo(st.yKey).label))}: <b>${fmtNum(item.v)}</b></div><code>${esc(item.smi)}</code>`));
      });
      bestPts.push([cx, yScale(vs[vs.length - 1])]);
    });
    if (bestPts.length >= 2) svg.appendChild(svgEl("path", { d: polyD(bestPts, p => p[0], p => p[1]), fill: "none", stroke: P.pareto, "stroke-width": 2, "stroke-dasharray": "5,3" }));
    return setExport(["id", "smiles", "gen", "is_hit", "op", st.yKey], rowsOut, rowsOut.length);
  }

  function renderCompare(svg, P, size) {
    const items = st.data.items || [], m0 = items.find(it => it.id === "M0"), picked = new Set(st.data.picked || []);
    const cands = items.filter(it => it.id !== "M0" && (picked.size ? picked.has(it.id) : (it.status === "accepted" || it.score != null)))
      .sort((a, b) => (+!!b.hit - +!!a.hit) || ((b.score ?? -1e9) - (a.score ?? -1e9))).slice(0, 6);
    const { w, h } = size, goalMetrics = (st.data.metrics || []).filter(m => m.key !== "score" && m.key !== "gen").slice(0, 4);
    initCanvas(svg, P, size, chartTitle(L("母体 M0 vs Top 候选指标对比")));
    if (!m0 || !cands.length || !goalMetrics.length) return emptyMsg(svg, P, size, L("暂无足够的已计算候选用于母体对比。"));
    const x0 = 136, y0 = 64, x1 = w - 36, y1 = h - 54, rows = [m0, ...cands], rowH = (y1 - y0) / rows.length, colW = (x1 - x0) / goalMetrics.length;
    const ranges = goalMetrics.map(m => { const vs = rows.map(r => valOf(r, m.key)).filter(v => v !== null), [lo, hi] = vs.length ? extent(vs) : [0, 1]; return { lo, hi: hi === lo ? lo + 1 : hi }; });
    goalMetrics.forEach((m, ci) => {
      svg.appendChild(tx(P, x0 + ci * colW + colW / 2, y0 - 10, metricAxisLabel(m.key), 12, P.fg, { "text-anchor": "middle", "font-weight": 650 }));
      if (ci > 0) svg.appendChild(ln(x0 + ci * colW, y0, x0 + ci * colW, y1, { stroke: P.grid, "stroke-width": 1 }));
    });
    const expRows = rows.map((r, ri) => {
      const ry = y0 + ri * rowH, cy = ry + rowH / 2, isM0 = r.id === "M0";
      if (ri > 0) svg.appendChild(ln(18, ry, x1, ry, { stroke: P.grid, "stroke-width": 1 }));
      svg.append(tx(P, 24, cy - 2, isM0 ? `M0 (${L("母体")})` : r.id, 12.5, isM0 ? P.parent : P.fg, { "font-weight": 700 }), tx(P, 24, cy + 13, isM0 ? L("初始母体") : `G${r.gen} · ${L("评分")} ${fmtNum(r.score, 1)}`, 10.5, P.sub));
      const er = { id: r.id, smiles: r.smi, gen: r.gen ?? 0, score: r.score ?? "" };
      goalMetrics.forEach((m, ci) => {
        const v = valOf(r, m.key), v0 = valOf(m0, m.key), delta = v !== null && v0 !== null ? v - v0 : null, cellX = x0 + ci * colW + 14, maxBarW = colW - 84;
        er[m.key] = v ?? ""; er[m.key + "_delta_vs_M0"] = delta !== null ? +delta.toFixed(4) : "";
        if (v === null) { svg.appendChild(tx(P, cellX + 4, cy + 4, "—", 11, P.sub)); return; }
        const frac = Math.max(0.10, (v - ranges[ci].lo) / (ranges[ci].hi - ranges[ci].lo));
        svg.append(rect(cellX, cy - 8, maxBarW, 16, { rx: 4, fill: P.grid, opacity: 0.45 }),
          rect(cellX, cy - 8, maxBarW * frac, 16, { rx: 4, fill: isM0 ? P.parent : P.palette[ci % P.palette.length], "fill-opacity": isM0 ? 0.65 : 0.86 }),
          tx(P, cellX + maxBarW + 8, isM0 || delta === null ? cy + 4 : cy - 1, fmtNum(v, 2), 11.5, P.fg, { "font-weight": 600 }));
        if (!isM0 && delta !== null) svg.appendChild(tx(P, cellX + maxBarW + 8, cy + 12, `Δ ${delta > 0 ? "+" : ""}${fmtNum(delta, 2)}`, 9.8, P.sub));
      });
      return er;
    });
    return setExport(["id", "smiles", "gen", "score", ...goalMetrics.flatMap(m => [m.key, m.key + "_delta_vs_M0"])], expRows, rows.length);
  }

  const RENDERERS = { scatter: renderScatter, hist: renderHist, funnel: renderFunnel, evolution: renderEvolution, compare: renderCompare };
  function renderFigure() {
    const svg = $("figMasterSvg");
    if (!svg || !st.data) return;
    const P = NATURE, size = SIZES[st.sizeKey] || SIZES.wide;
    svg.setAttribute("viewBox", `0 0 ${size.w} ${size.h}`); svg.setAttribute("width", String(size.w)); svg.setAttribute("height", String(size.h));
    svg.replaceChildren();
    const count = RENDERERS[st.chart] ? RENDERERS[st.chart](svg, P, size) : 0;
    const note = $("figStatsNote"), hint = $("figInteractHint");
    if (note) note.textContent = `Nature · ${size.mmW}×${size.mmH} mm · n = ${count}`;
    if (hint) hint.hidden = st.chart !== "scatter";
  }

  function downloadBlob(blob, filename) {
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: filename });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }
  const filePrefix = () => `${(st.data?.project || "molscreen").replace(/[\\/:*?"<>|]+/g, "_")}-${st.chart}-nature`;
  function svgBlob(withPhysicalMm) {
    const svg = $("figMasterSvg");
    if (!svg) return null;
    const size = SIZES[st.sizeKey] || SIZES.wide, clone = svg.cloneNode(true);
    clone.setAttribute("xmlns", SVG_NS);
    if (withPhysicalMm) {
      clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
      clone.setAttribute("width", `${size.mmW}mm`);
      clone.setAttribute("height", `${size.mmH}mm`);
    }
    return new Blob([(withPhysicalMm ? '<?xml version="1.0" encoding="UTF-8"?>\n' : "") + new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml;charset=utf-8" });
  }
  function exportSvg() { const b = svgBlob(true); if (b) downloadBlob(b, filePrefix() + ".svg"); }
  function exportPng() {
    const b = svgBlob(false);
    if (!b) return;
    const size = SIZES[st.sizeKey] || SIZES.wide, scale = st.dpi === 600 ? 6 : 3, url = URL.createObjectURL(b), img = new Image();
    img.onload = () => {
      const c = Object.assign(document.createElement("canvas"), { width: size.w * scale, height: size.h * scale }), ctx = c.getContext("2d");
      ctx.fillStyle = NATURE.bg; ctx.fillRect(0, 0, c.width, c.height);
      ctx.scale(scale, scale); ctx.drawImage(img, 0, 0, size.w, size.h); URL.revokeObjectURL(url);
      c.toBlob(pb => { if (pb) downloadBlob(pb, `${filePrefix()}-${st.dpi}dpi.png`); }, "image/png");
    };
    img.src = url;
  }
  function exportCsv() {
    if (!st.lastExportRows.length || !st.lastExportCols.length) return;
    const enc = v => { const s = String(v ?? ""); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const lines = [st.lastExportCols.map(enc).join(","), ...st.lastExportRows.map(r => st.lastExportCols.map(c => enc(r[c])).join(","))];
    downloadBlob(new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }), filePrefix() + "-data.csv");
  }
  function exportPython() {
    const pre = filePrefix(), csv = pre + "-data.csv", P = NATURE, c0 = P.palette[0], sz = SIZES[st.sizeKey] || SIZES.wide;
    const xL = metricAxisLabel(st.xKey).replace(/"/g, '\\"'), yL = metricAxisLabel(st.yKey).replace(/"/g, '\\"');
    const body = {
      scatter: `ax.scatter(df["${st.xKey}"], df["${st.yKey}"], c="${c0}", s=24, alpha=0.80, edgecolors="white", linewidths=0.4, label="Candidates")\nif "is_pareto" in df.columns and df["is_pareto"].any():\n    pf = df[df["is_pareto"] == 1].sort_values("${st.xKey}")\n    ax.plot(pf["${st.xKey}"], pf["${st.yKey}"], "--", color="${P.pareto}", lw=1.2, label="Pareto frontier")\n    ax.scatter(pf["${st.xKey}"], pf["${st.yKey}"], c="${P.pareto}", s=34, edgecolors="white", zorder=4)\nax.set_xlabel("${xL}")\nax.set_ylabel("${yL}")\nax.legend(frameon=False)`,
      hist: `ax.hist(df["${st.xKey}"].dropna(), bins=${st.bins}, color="${c0}", alpha=0.78, edgecolor="white", linewidth=0.5)\nax.set_xlabel("${xL}")\nax.set_ylabel("Count")`,
      funnel: `ax.barh(df["name"], df["passed"], color="${c0}", alpha=0.85)\nax.invert_yaxis()\nax.set_xlabel("Passed molecules")`,
      compare: `metric_cols = [c for c in df.columns if c not in ("id", "smiles", "gen", "score") and not c.endswith("_delta_vs_M0")]\nax.barh(df["id"], df[metric_cols[0]] if metric_cols else df["score"], color="${c0}", alpha=0.85)\nax.invert_yaxis()\nax.set_xlabel(metric_cols[0] if metric_cols else "Score")`,
    }[st.chart] || `for g, sub in df.groupby("gen"):\n    ax.scatter([g] * len(sub), sub["${st.yKey}"], s=22, alpha=0.78)\nax.set_xlabel("Generation")\nax.set_ylabel("${yL}")`;
    const script = `"""Nature-standard Matplotlib script generated by MolScreen Figure Studio.\nPlace '${csv}' in the same directory and run with Python + matplotlib + pandas."""\nimport matplotlib as mpl\nimport matplotlib.pyplot as plt\nimport pandas as pd\n\ndf = pd.read_csv("${csv}")\nmpl.rcParams.update({\n    "font.family": "sans-serif",\n    "font.sans-serif": ["Arial", "Helvetica", "DejaVu Sans"],\n    "svg.fonttype": "none",\n    "pdf.fonttype": 42,\n    "font.size": 7,\n    "axes.spines.right": False,\n    "axes.spines.top": False,\n    "axes.linewidth": 0.8,\n    "legend.frameon": False,\n    "savefig.dpi": ${st.dpi},\n})\n\nMM = 1.0 / 25.4\nfig, ax = plt.subplots(figsize=(${sz.mmW} * MM, ${sz.mmH} * MM))\n${body}\n${st.showGrid ? 'ax.grid(alpha=0.25, linestyle="--", linewidth=0.5)\n' : ""}fig.tight_layout()\nfig.savefig("${pre}.svg", bbox_inches="tight")\nfig.savefig("${pre}.pdf", bbox_inches="tight")\nfig.savefig("${pre}-${st.dpi}dpi.png", dpi=${st.dpi}, bbox_inches="tight")\nprint("Saved ${pre}.svg / .pdf / .png")\n`;
    downloadBlob(new Blob([script], { type: "text/x-python;charset=utf-8" }), pre + ".py");
  }

  function renderEmpty(title, desc) {
    if ($("figSidebar")) $("figSidebar").innerHTML = `<p class="figHint">${esc(desc)}</p>`;
    if ($("figPaperWrap")) $("figPaperWrap").innerHTML = `<div class="figEmptyState"><h3>${esc(title)}</h3><p>${esc(desc)}</p></div>`;
    if ($("figSub")) $("figSub").textContent = "";
    setExport([], []);
  }
  async function reloadData() {
    mountShell();
    if ($("figPaperWrap") && !$("figMasterSvg")) $("figPaperWrap").innerHTML = '<svg id="figMasterSvg" xmlns="http://www.w3.org/2000/svg"></svg>';
    if (st.mode === "inverse") {
      const snap = window.MSDesign?.figureData?.();
      if (!snap || !snap.project) return renderEmpty(L("暂无可绘制的逆向设计项目"), L("请先在分子设计台导入母体并生成候选分子，或打开一个已保存的逆向设计项目。"));
      if (snap.project !== st.project) st.annotations.clear();
      st.project = snap.project; st.data = snap;
    } else {
      if (!st.project) return renderEmpty(L("暂无可绘制的正向筛选项目"), L("请先打开一个已保存的筛选项目，或完成一轮分子筛选后再进入科研出图。"));
      try {
        const res = await fetch(`/api/figure_data?name=${encodeURIComponent(st.project)}&scope=${encodeURIComponent(st.scope)}&limit=1500`, { credentials: "same-origin" });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const data = await res.json();
        if (data.error) throw new Error(data.error);
        if (data.fallback_all) st.scope = "all";
        st.data = data;
      } catch (e) { return renderEmpty(L("读取项目绘图数据失败"), e.message || String(e)); }
    }
    pickDefaultKeys(st.data);
    if ($("figSub")) $("figSub").textContent = `${st.data.project} · ${st.mode === "inverse" ? L("逆向设计") : L("正向筛选")} · n = ${(st.data.items || []).length}`;
    renderSidebar(); renderFigure();
  }
  function refreshStaticLabels() {
    if (!st.mounted) return;
    for (const [id, s] of [["figHeading", "科研出图工作台"], ...TOP_BTNS.map(([id, fn]) => [id, fn()]), ["figInteractHint", "点击散点可贴出/移除 2D 分子结构卡片，拖动卡片可调整位置防遮挡"]]) if ($(id)) $(id).textContent = L(s);
    if (st.data) { renderSidebar(); renderFigure(); }
  }
  document.addEventListener("molscreen-language", refreshStaticLabels);
  return {
    async activate(opts = {}) {
      st.mode = opts.mode || (window.MSDesign ? "inverse" : "forward");
      if (opts.project !== undefined && opts.project !== st.project) { st.project = opts.project || ""; st.annotations.clear(); st.xKey = ""; st.yKey = ""; st.colorKey = ""; }
      await reloadData();
    },
  };
})();
