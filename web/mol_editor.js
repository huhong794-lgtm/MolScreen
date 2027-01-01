/* MolScreen ACS 2D Chemical Structure Editor (Zero-Dependency Native SVG + RDKit Backend) */
"use strict";
window.MSMolEditor = (() => {
  const NS = "http://www.w3.org/2000/svg";
  const BL = 42; // Standard ACS bond length in canvas units
  const SNAP_R = 16;
  const VALENCE = { H: [1], B: [3], C: [4], N: [3, 5], O: [2], F: [1], Si: [4], P: [3, 5], S: [2, 4, 6], Cl: [1], Br: [1], I: [1], Li: [1], Na: [1], K: [1], Mg: [2], Zn: [2] };
  const STD_VAL = { H: 1, B: 3, C: 4, N: 3, O: 2, F: 1, Si: 4, P: 3, S: 2, Cl: 1, Br: 1, I: 1 };
  const CPK_LIGHT = { C: "#18181b", N: "#1d4ed8", O: "#dc2626", F: "#059669", Cl: "#15803d", Br: "#991b1b", I: "#6b21a8", S: "#b45309", P: "#ea580c", B: "#be185d", Si: "#0369a1", H: "#475569" };
  const CPK_DARK  = { C: "#f1f5f9", N: "#60a5fa", O: "#f87171", F: "#34d399", Cl: "#4ade80", Br: "#fb923c", I: "#c084fc", S: "#fbbf24", P: "#fb923c", B: "#f472b6", Si: "#38bdf8", H: "#94a3b8" };
  const SUBS = "₀₁₂₃₄₅₆₇₈₉";
  const subNum = n => String(n).replace(/\d/g, d => SUBS[+d]);
  const formatFormula = f => String(f || "").replace(/(\d+)/g, (_, d) => subNum(d));

  // Superatom functional group definitions (expanded cleanly into real atoms + bonds around anchor atom idx)
  const GROUPS = {
    OH:   { label: "OH",   root: "O", children: [] },
    NH2:  { label: "NH₂",  root: "N", children: [] },
    SH:   { label: "SH",   root: "S", children: [] },
    OMe:  { label: "OMe",  root: "O", children: [["C", 1, 60]] },
    OEt:  { label: "OEt",  root: "O", children: [["C", 1, 60, [["C", 1, -60]]]] },
    CN:   { label: "CN",   root: "C", children: [["N", 3, 0]] },
    CF3:  { label: "CF₃",  root: "C", children: [["F", 1, -65], ["F", 1, 0], ["F", 1, 65]] },
    NO2:  { label: "NO₂",  root: "N", charge: 1, children: [["O", 2, -60], ["O", 1, 60, [], -1]] },
    COOH: { label: "COOH", root: "C", children: [["O", 2, -60], ["O", 1, 60]] },
    CO2Me:{ label: "CO₂Me",root: "C", children: [["O", 2, -60], ["O", 1, 60, [["C", 1, -60]]]] },
    SO2F: { label: "SO₂F", root: "S", children: [["O", 2, -70], ["O", 2, 70], ["F", 1, 0]] },
    NMe2: { label: "NMe₂", root: "N", children: [["C", 1, -60], ["C", 1, 60]] },
    Ac:   { label: "Ac",   root: "C", children: [["O", 2, -60], ["C", 1, 60]] },
    iPr:  { label: "iPr",  root: "C", children: [["C", 1, -60], ["C", 1, 60]] },
    tBu:  { label: "tBu",  root: "C", children: [["C", 1, -70], ["C", 1, 0], ["C", 1, 70]] },
  };
  const GROUP_ALIAS = {
    oh: "OH", nh2: "NH2", sh: "SH", ome: "OMe", och3: "OMe", oet: "OEt", cn: "CN", cf3: "CF3",
    no2: "NO2", cooh: "COOH", co2h: "COOH", co2me: "CO2Me", coome: "CO2Me", so2f: "SO2F",
    nme2: "NMe2", ac: "Ac", ipr: "iPr", tbu: "tBu"
  };

  const TOOLS = [
    { id: "select", title: "选择 / 框选移动 (V)", icon: '<path d="M5 4l5.5 14 2.2-5 5-2.2L5 4Z" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round"/>' },
    { id: "eraser", title: "橡皮擦 (E)", icon: '<path d="M16.5 9.5 11 4 4.5 10.5a2 2 0 0 0 0 2.8L7.2 16h5.3l4-4a1.8 1.8 0 0 0 0-2.5Z" stroke="currentColor" stroke-width="1.5" fill="none"/><path d="M7.5 7.5 13 13M4 18h14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' },
    { id: "bond1", title: "单键 (1) · 点空白画键 / 点原子延伸 / 点单键变双键", icon: '<line x1="4" y1="16" x2="18" y2="6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' },
    { id: "bond2", title: "双键 (2)", icon: '<line x1="4" y1="14" x2="17" y2="5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><line x1="6.5" y1="17.5" x2="19.5" y2="8.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' },
    { id: "bond3", title: "三键 (3)", icon: '<line x1="3.5" y1="12.5" x2="15.5" y2="4.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><line x1="5.5" y1="15.5" x2="17.5" y2="7.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><line x1="7.5" y1="18.5" x2="19.5" y2="10.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' },
    { id: "wedge", title: "实楔形立体键 (4) · 指向纸面外", icon: '<polygon points="4,16 18,5 19.5,8.5" fill="currentColor"/>' },
    { id: "hash", title: "虚楔形立体键 (5) · 指向纸面内", icon: '<path d="M5 15.5l.8 1M7.5 13.5l1.3 1.7M10 11.4l1.8 2.4M12.6 9.3l2.3 3M15.2 7.2l2.8 3.7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' },
    { id: "chain", title: "碳链工具 (C) · 拖拽绘制锯齿烷链", icon: '<polyline points="3,15 7.5,9 12,15 16.5,9 21,15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>' },
    { id: "text", title: "原子/基团文本标注 (T) · 支持 CF3/OMe/NO2/COOH 等", icon: '<path d="M5 6h14M12 6v13M9.5 19h5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>' },
    { id: "charge_plus", title: "正电荷 (+)", icon: '<circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M12 8.5v7M8.5 12h7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>' },
    { id: "charge_minus", title: "负电荷 (-)", icon: '<circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8.5 12h7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>' },
    { sep: true, label: "环模板" },
    { id: "ring_benz", title: "苯环 (B) · 点键可自动并环（萘/蒽）", icon: '<polygon points="12,3.5 19,7.5 19,16.5 12,20.5 5,16.5 5,7.5" fill="none" stroke="currentColor" stroke-width="1.55"/><line x1="12" y1="6.3" x2="16.5" y2="8.9" stroke="currentColor" stroke-width="1.4"/><line x1="16.5" y1="15.1" x2="12" y2="17.7" stroke="currentColor" stroke-width="1.4"/><line x1="7.5" y1="8.9" x2="7.5" y2="15.1" stroke="currentColor" stroke-width="1.4"/>' },
    { id: "ring_6", title: "环己烷 (6) · 点键可自动并环", icon: '<polygon points="12,3.5 19,7.5 19,16.5 12,20.5 5,16.5 5,7.5" fill="none" stroke="currentColor" stroke-width="1.6"/>' },
    { id: "ring_5", title: "环戊烷 · 点键可自动并环", icon: '<polygon points="12,4 19.5,9.5 16.6,18.5 7.4,18.5 4.5,9.5" fill="none" stroke="currentColor" stroke-width="1.6"/>' },
    { id: "ring_4", title: "环丁烷", icon: '<rect x="5.5" y="5.5" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6"/>' },
    { id: "ring_3", title: "环丙烷", icon: '<polygon points="12,5 19,17.5 5,17.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>' },
    { id: "ring_7", title: "环庚烷", icon: '<polygon points="12,3.5 18.2,6.5 19.8,13.2 15.5,18.8 8.5,18.8 4.2,13.2 5.8,6.5" fill="none" stroke="currentColor" stroke-width="1.5"/>' },
  ];

  const ELEMENTS = ["C", "N", "O", "F", "Cl", "Br", "S", "P", "I", "B", "Si", "H"];
  const QUICK_GROUPS = ["CF3", "OMe", "CN", "NO2", "OH", "NH2", "COOH", "SO2F"];

  const svgEl = (tag, attrs = {}) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, String(v)); return n; };
  const api = (action, body) => request("/api/catalog", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...body }) });

  let dlg, svg, wrap, inlineEd, toastEl;
  let atoms = [], bonds = [];
  let undoStack = [], redoStack = [];
  let tool = "bond1", activeElem = "C", activeGroup = null, colorMode = true;
  let hoverAtom = -1, hoverBond = -1, selectedAtoms = new Set();
  let vb = { x: 0, y: 0, w: 720, h: 460 }, zoom = 1;
  let drag = null, onApplyCb = null, syncTimer = null, lastMeta = null, toastTimer = null;

  const isDark = () => document.documentElement.dataset.theme === "dark";
  const cpkColor = el => colorMode ? ((isDark() ? CPK_DARK : CPK_LIGHT)[el] || (isDark() ? "#f1f5f9" : "#18181b")) : (isDark() ? "#f1f5f9" : "#18181b");
  const paperColor = () => isDark() ? "#11151b" : "#ffffff";

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg; toastEl.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.hidden = true; }, 1900);
  }

  function snapshot() {
    undoStack.push(JSON.stringify({ atoms, bonds }));
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
    syncTopButtons();
  }
  function undo() {
    if (!undoStack.length) return;
    redoStack.push(JSON.stringify({ atoms, bonds }));
    ({ atoms, bonds } = JSON.parse(undoStack.pop()));
    selectedAtoms.clear(); hoverAtom = hoverBond = -1;
    render(); scheduleSync(); syncTopButtons();
  }
  function redo() {
    if (!redoStack.length) return;
    undoStack.push(JSON.stringify({ atoms, bonds }));
    ({ atoms, bonds } = JSON.parse(redoStack.pop()));
    selectedAtoms.clear(); hoverAtom = hoverBond = -1;
    render(); scheduleSync(); syncTopButtons();
  }

  function screenToCanvas(clientX, clientY) {
    const pt = new DOMPoint(clientX, clientY).matrixTransform(svg.getScreenCTM().inverse());
    return { x: pt.x, y: pt.y };
  }
  function canvasToWrap(cx, cy) {
    const pt = new DOMPoint(cx, cy).matrixTransform(svg.getScreenCTM());
    const r = wrap.getBoundingClientRect();
    return { x: pt.x - r.left, y: pt.y - r.top };
  }

  function findAtom(pt, rad = 14) {
    let best = -1, bd = rad;
    atoms.forEach((a, i) => { const d = Math.hypot(a.x - pt.x, a.y - pt.y); if (d < bd) { bd = d; best = i; } });
    return best;
  }
  function findBond(pt, tol = 8) {
    let best = -1, bd = tol;
    bonds.forEach((b, i) => {
      const p1 = atoms[b.a], p2 = atoms[b.b], vx = p2.x - p1.x, vy = p2.y - p1.y, l2 = vx * vx + vy * vy || 1;
      const t = Math.max(0.14, Math.min(0.86, ((pt.x - p1.x) * vx + (pt.y - p1.y) * vy) / l2));
      const d = Math.hypot(pt.x - (p1.x + t * vx), pt.y - (p1.y + t * vy));
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  function atomBonds(idx) { return bonds.filter(b => b.a === idx || b.b === idx); }
  function bondOrderSum(idx) { return atomBonds(idx).reduce((s, b) => s + b.order, 0); }
  function implicitH(idx) {
    const a = atoms[idx], bo = bondOrderSum(idx), chg = a.chg || 0;
    const base = STD_VAL[a.el];
    if (base == null) return 0;
    let target = base;
    if (a.el === "C") target = Math.max(0, 4 - Math.abs(chg));
    else if (a.el === "N") target = chg > 0 ? 4 : chg < 0 ? 2 : (bo > 3 ? 5 : 3);
    else if (a.el === "O") target = chg > 0 ? 3 : chg < 0 ? 1 : 2;
    else if (a.el === "S") target = bo <= 2 ? 2 : bo <= 4 ? 4 : 6;
    else if (a.el === "P") target = bo <= 3 ? 3 : 5;
    else if (a.el === "B") target = chg < 0 ? 4 : 3;
    return Math.max(0, target - bo);
  }
  function hasValenceError(idx) {
    const a = atoms[idx], bo = bondOrderSum(idx), chg = a.chg || 0;
    if (a.el === "C") return bo > 4;
    if (a.el === "N") return bo > (chg > 0 ? 4 : 5);
    if (a.el === "O") return bo > (chg > 0 ? 3 : 2);
    if (["F", "Cl", "Br", "I", "H"].includes(a.el)) return bo > 1;
    if (a.el === "B") return bo > (chg < 0 ? 4 : 3);
    if (a.el === "Si") return bo > 4;
    return false;
  }

  // Optimal sprout angle from atom idx (120° zig-zag / bisector logic)
  function bestSproutAngle(idx) {
    const a = atoms[idx], nb = atomBonds(idx).map(b => atoms[b.a === idx ? b.b : b.a]);
    if (!nb.length) return -Math.PI / 6;
    if (nb.length === 1) {
      const ang = Math.atan2(nb[0].y - a.y, nb[0].x - a.x);
      if (atomBonds(idx)[0].order === 3) return ang + Math.PI;
      const c1 = ang + (2 * Math.PI) / 3, c2 = ang - (2 * Math.PI) / 3;
      return Math.abs(Math.sin(c1)) <= Math.abs(Math.sin(c2)) ? c1 : c2;
    }
    const angs = nb.map(p => Math.atan2(p.y - a.y, p.x - a.x)).sort((u, v) => u - v);
    let maxGap = -1, bestAng = 0;
    for (let i = 0; i < angs.length; i++) {
      const cur = angs[i], nxt = i + 1 < angs.length ? angs[i + 1] : angs[0] + Math.PI * 2;
      if (nxt - cur > maxGap) { maxGap = nxt - cur; bestAng = cur + (nxt - cur) / 2; }
    }
    return bestAng;
  }

  function snapEndpoint(p0, rawPt, ignoreIdx = -1) {
    const hit = findAtom(rawPt, SNAP_R);
    if (hit >= 0 && hit !== ignoreIdx) return { x: atoms[hit].x, y: atoms[hit].y, snapAtom: hit };
    const dx = rawPt.x - p0.x, dy = rawPt.y - p0.y, rawD = Math.hypot(dx, dy);
    if (rawD < 8) return { x: p0.x + BL * Math.cos(-Math.PI / 6), y: p0.y + BL * Math.sin(-Math.PI / 6), snapAtom: -1 };
    const step = Math.PI / 12;
    const ang = Math.round(Math.atan2(dy, dx) / step) * step;
    const len = rawD < BL * 1.45 ? BL : Math.round(rawD / (BL / 2)) * (BL / 2);
    return { x: p0.x + len * Math.cos(ang), y: p0.y + len * Math.sin(ang), snapAtom: -1 };
  }

  function addOrMergeAtom(x, y, el = "C", chg = 0) {
    const hit = findAtom({ x, y }, 10);
    if (hit >= 0) return hit;
    atoms.push({ x, y, el, chg });
    return atoms.length - 1;
  }
  function setOrAddBond(a, b, order = 1, stereo = 0) {
    if (a === b) return;
    const ex = bonds.find(x => (x.a === a && x.b === b) || (x.a === b && x.b === a));
    if (ex) {
      if (stereo && ex.order === 1 && ex.stereo === stereo) { [ex.a, ex.b] = [ex.b, ex.a]; }
      else { ex.a = a; ex.b = b; ex.order = order; ex.stereo = order === 1 ? stereo : 0; }
    } else bonds.push({ a, b, order, stereo: order === 1 ? stereo : 0 });
  }
  function deleteAtom(idx) {
    atoms.splice(idx, 1);
    bonds = bonds.filter(b => b.a !== idx && b.b !== idx).map(b => ({ ...b, a: b.a > idx ? b.a - 1 : b.a, b: b.b > idx ? b.b - 1 : b.b }));
    selectedAtoms.clear(); hoverAtom = -1;
  }

  // Expand a functional group abbreviation onto atom `anchorIdx`
  function expandGroupOnAtom(anchorIdx, groupKey) {
    const g = GROUPS[groupKey]; if (!g) return;
    const a = atoms[anchorIdx];
    const baseAng = atomBonds(anchorIdx).length ? bestSproutAngle(anchorIdx) : 0;
    a.el = g.root; a.chg = g.charge || 0;
    const placeKids = (parentIdx, dirAng, kids) => {
      for (const [el, order, degOff, subKids, chg] of kids) {
        const ang = dirAng + (degOff * Math.PI) / 180;
        const p = atoms[parentIdx];
        const ni = addOrMergeAtom(p.x + BL * 0.92 * Math.cos(ang), p.y + BL * 0.92 * Math.sin(ang), el, chg || 0);
        setOrAddBond(parentIdx, ni, order, 0);
        if (subKids?.length) placeKids(ni, ang, subKids);
      }
    };
    placeKids(anchorIdx, baseAng, g.children);
  }

  // Smart Ring Placement (Free, Atom-attached, or Bond-fused)
  function ringSpec(t) {
    return { ring_benz: [6, true], ring_6: [6, false], ring_5: [5, false], ring_4: [4, false], ring_3: [3, false], ring_7: [7, false] }[t];
  }
  function placeRingAtCanvas(pt, n, aromatic) {
    const R = BL / (2 * Math.sin(Math.PI / n));
    const idxs = [];
    for (let i = 0; i < n; i++) {
      const ang = -Math.PI / 2 + (2 * Math.PI * i) / n;
      idxs.push(addOrMergeAtom(pt.x + R * Math.cos(ang), pt.y + R * Math.sin(ang), "C"));
    }
    for (let i = 0; i < n; i++) setOrAddBond(idxs[i], idxs[(i + 1) % n], aromatic && i % 2 === 0 ? 2 : 1, 0);
  }
  function placeRingOnAtom(anchorIdx, n, aromatic) {
    const a = atoms[anchorIdx], ang0 = bestSproutAngle(anchorIdx), R = BL / (2 * Math.sin(Math.PI / n));
    const cx = a.x + R * Math.cos(ang0), cy = a.y + R * Math.sin(ang0);
    const startAng = Math.atan2(a.y - cy, a.x - cx);
    const idxs = [anchorIdx];
    for (let i = 1; i < n; i++) {
      const ang = startAng + (2 * Math.PI * i) / n;
      idxs.push(addOrMergeAtom(cx + R * Math.cos(ang), cy + R * Math.sin(ang), "C"));
    }
    for (let i = 0; i < n; i++) setOrAddBond(idxs[i], idxs[(i + 1) % n], aromatic && i % 2 === 1 ? 2 : 1, 0);
  }
  function fuseRingOnBond(bondIdx, n, aromatic) {
    const b = bonds[bondIdx], p1 = atoms[b.a], p2 = atoms[b.b];
    const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
    const dx = p2.x - p1.x, dy = p2.y - p1.y, L = Math.hypot(dx, dy) || BL;
    const nx = -dy / L, ny = dx / L;
    const others = atoms.filter((_, i) => i !== b.a && i !== b.b);
    let side = 1;
    if (others.length) {
      const avgX = others.reduce((s, p) => s + p.x, 0) / others.length;
      const avgY = others.reduce((s, p) => s + p.y, 0) / others.length;
      if ((avgX - mx) * nx + (avgY - my) * ny > 0) side = -1;
    }
    const apothem = L / (2 * Math.tan(Math.PI / n));
    const cx = mx + side * nx * apothem, cy = my + side * ny * apothem;
    const R = L / (2 * Math.sin(Math.PI / n));
    const ang1 = Math.atan2(p1.y - cy, p1.x - cx), ang2 = Math.atan2(p2.y - cy, p2.x - cx);
    let step = ang2 - ang1;
    while (step > Math.PI) step -= Math.PI * 2;
    while (step < -Math.PI) step += Math.PI * 2;
    const dir = step >= 0 ? -1 : 1;
    const idxs = [b.a];
    for (let k = 1; k <= n - 2; k++) {
      const ang = ang1 + dir * ((2 * Math.PI * k) / n);
      idxs.push(addOrMergeAtom(cx + R * Math.cos(ang), cy + R * Math.sin(ang), "C"));
    }
    idxs.push(b.b);
    const sharedIsDouble = b.order === 2;
    for (let i = 0; i < idxs.length - 1; i++) {
      const ord = aromatic ? ((sharedIsDouble ? i % 2 === 1 : i % 2 === 0) ? 2 : 1) : 1;
      setOrAddBond(idxs[i], idxs[i + 1], ord, 0);
    }
  }

  // Ring centroid detection for inward double-bond rendering
  function computeBondRingSide() {
    const adj = atoms.map(() => []);
    bonds.forEach((b, bi) => { adj[b.a].push([b.b, bi]); adj[b.b].push([b.a, bi]); });
    const sideMap = new Map();
    bonds.forEach((b, bi) => {
      if (b.order !== 2) return;
      const q = [[b.a, [b.a]]], vis = new Set([b.a]);
      let ringNodes = null;
      while (q.length && !ringNodes) {
        const [u, path] = q.shift();
        if (path.length >= 8) continue;
        for (const [v, e] of adj[u]) {
          if (e === bi) continue;
          if (v === b.b) { ringNodes = [...path, v]; break; }
          if (!vis.has(v)) { vis.add(v); q.push([v, [...path, v]]); }
        }
      }
      if (ringNodes) {
        const cx = ringNodes.reduce((s, i) => s + atoms[i].x, 0) / ringNodes.length;
        const cy = ringNodes.reduce((s, i) => s + atoms[i].y, 0) / ringNodes.length;
        const p1 = atoms[b.a], p2 = atoms[b.b], dx = p2.x - p1.x, dy = p2.y - p1.y;
        const cross = dx * (cy - p1.y) - dy * (cx - p1.x);
        sideMap.set(bi, cross >= 0 ? 1 : -1);
      }
    });
    return sideMap;
  }

  // Render ACS 1996 SVG
  function render() {
    svg.setAttribute("viewBox", `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    svg.replaceChildren();
    const ringSide = computeBondRingSide(), strokeCol = isDark() ? "#e5e7eb" : "#18181b";

    bonds.forEach((b, bi) => {
      const p1 = atoms[b.a], p2 = atoms[b.b];
      const dx = p2.x - p1.x, dy = p2.y - p1.y, L = Math.hypot(dx, dy) || 1;
      const ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
      const isHov = bi === hoverBond;
      if (isHov) svg.append(svgEl("line", { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, stroke: "var(--accent-glow, rgba(13,148,136,0.28))", "stroke-width": 11, "stroke-linecap": "round" }));

      if (b.order === 1 && b.stereo === 1) {
        const w = 4.2;
        const pts = `${p1.x},${p1.y} ${p2.x + nx * w},${p2.y + ny * w} ${p2.x - nx * w},${p2.y - ny * w}`;
        svg.append(svgEl("polygon", { points: pts, fill: strokeCol }));
      } else if (b.order === 1 && b.stereo === 2) {
        for (let k = 1; k <= 6; k++) {
          const t = k / 6.6, w = 4.4 * t, mx = p1.x + dx * t, my = p1.y + dy * t;
          svg.append(svgEl("line", { x1: mx + nx * w, y1: my + ny * w, x2: mx - nx * w, y2: my - ny * w, stroke: strokeCol, "stroke-width": 1.65, "stroke-linecap": "round" }));
        }
      } else if (b.order === 1) {
        svg.append(svgEl("line", { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, stroke: strokeCol, "stroke-width": 1.9, "stroke-linecap": "round" }));
      } else if (b.order === 2) {
        const rs = ringSide.get(bi);
        if (rs) {
          svg.append(svgEl("line", { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, stroke: strokeCol, "stroke-width": 1.9, "stroke-linecap": "round" }));
          const off = 5.4 * rs, trim = Math.min(7.5, L * 0.19);
          svg.append(svgEl("line", {
            x1: p1.x + ux * trim + nx * off, y1: p1.y + uy * trim + ny * off,
            x2: p2.x - ux * trim + nx * off, y2: p2.y - uy * trim + ny * off,
            stroke: strokeCol, "stroke-width": 1.75, "stroke-linecap": "round"
          }));
        } else {
          const off = 2.7;
          for (const s of [-1, 1]) svg.append(svgEl("line", { x1: p1.x + nx * off * s, y1: p1.y + ny * off * s, x2: p2.x + nx * off * s, y2: p2.y + ny * off * s, stroke: strokeCol, "stroke-width": 1.75, "stroke-linecap": "round" }));
        }
      } else if (b.order === 3) {
        const off = 4.4;
        for (const s of [-1, 0, 1]) svg.append(svgEl("line", { x1: p1.x + nx * off * s, y1: p1.y + ny * off * s, x2: p2.x + nx * off * s, y2: p2.y + ny * off * s, stroke: strokeCol, "stroke-width": 1.6, "stroke-linecap": "round" }));
      }
    });

    atoms.forEach((a, i) => {
      const deg = atomBonds(i).length;
      const showLabel = a.el !== "C" || deg === 0 || (a.chg || 0) !== 0;
      const isSel = selectedAtoms.has(i), isHov = i === hoverAtom;

      if (hasValenceError(i)) {
        svg.append(svgEl("rect", { x: a.x - 11, y: a.y - 11, width: 22, height: 22, rx: 4, fill: "rgba(225,29,72,0.12)", stroke: "#e11d48", "stroke-width": 1.3, "stroke-dasharray": "3 2" }));
      }
      if (isSel) {
        svg.append(svgEl("circle", { cx: a.x, cy: a.y, r: 12, fill: "rgba(13,148,136,0.18)", stroke: "var(--accent,#0b7d6e)", "stroke-width": 1.3 }));
      } else if (isHov) {
        svg.append(svgEl("circle", { cx: a.x, cy: a.y, r: 10.5, fill: tool === "eraser" ? "rgba(225,29,72,0.22)" : "rgba(13,148,136,0.20)" }));
      }

      if (showLabel) {
        const hCount = implicitH(i);
        const hStr = hCount === 1 ? "H" : hCount > 1 ? "H" + subNum(hCount) : "";
        const nbs = atomBonds(i).map(b => atoms[b.a === i ? b.b : b.a]);
        const bondsOnRight = nbs.length > 0 && nbs.every(p => p.x > a.x + 4);
        const textStr = bondsOnRight && hStr ? (hStr + a.el) : (a.el + hStr);
        const w = Math.max(15, textStr.length * 8.4 + 4);
        svg.append(svgEl("rect", { x: a.x - w / 2, y: a.y - 8.5, width: w, height: 17, rx: 4, fill: paperColor() }));
        const t = svgEl("text", { x: a.x, y: a.y + 5.2, "text-anchor": "middle", fill: cpkColor(a.el), "font-family": "Arial, Helvetica, sans-serif", "font-size": 14.5, "font-weight": 600 });
        t.textContent = textStr;
        svg.append(t);
        if (a.chg) {
          const cs = (Math.abs(a.chg) > 1 ? String(Math.abs(a.chg)) : "") + (a.chg > 0 ? "+" : "−");
          const ct = svgEl("text", { x: a.x + w / 2 + 2, y: a.y - 3.5, "text-anchor": "start", fill: a.chg > 0 ? "#dc2626" : "#2563eb", "font-family": "Arial, sans-serif", "font-size": 10.5, "font-weight": 700 });
          ct.textContent = cs;
          svg.append(ct);
        }
      }
    });

    if (drag) {
      if (drag.kind === "bond" && drag.end) {
        const p0 = drag.p0, p1 = drag.end;
        svg.append(svgEl("line", { x1: p0.x, y1: p0.y, x2: p1.x, y2: p1.y, stroke: "var(--accent-beam,#0d9488)", "stroke-width": 2, "stroke-dasharray": "5 3" }));
        if (p1.snapAtom >= 0) svg.append(svgEl("circle", { cx: p1.x, cy: p1.y, r: 12, fill: "none", stroke: "var(--accent-beam,#0d9488)", "stroke-width": 2 }));
      } else if (drag.kind === "chain" && drag.pts?.length > 1) {
        svg.append(svgEl("polyline", { points: drag.pts.map(p => `${p.x},${p.y}`).join(" "), fill: "none", stroke: "var(--accent-beam,#0d9488)", "stroke-width": 2, "stroke-dasharray": "5 3" }));
        const last = drag.pts[drag.pts.length - 1];
        svg.append(svgEl("rect", { x: last.x + 8, y: last.y - 22, width: 32, height: 18, rx: 5, fill: "var(--accent,#0b7d6e)" }));
        const lbl = svgEl("text", { x: last.x + 24, y: last.y - 9, "text-anchor": "middle", fill: "#fff", "font-size": 11, "font-weight": 700 });
        lbl.textContent = "C" + drag.pts.length;
        svg.append(lbl);
      } else if (drag.kind === "marquee" && drag.cur) {
        const x = Math.min(drag.start.x, drag.cur.x), y = Math.min(drag.start.y, drag.cur.y);
        const w = Math.abs(drag.cur.x - drag.start.x), h = Math.abs(drag.cur.y - drag.start.y);
        svg.append(svgEl("rect", { x, y, width: w, height: h, fill: "rgba(13,148,136,0.10)", stroke: "var(--accent-beam,#0d9488)", "stroke-width": 1.2, "stroke-dasharray": "4 3" }));
      }
    }
  }

  function chainPoints(p0, cur) {
    const dx = cur.x - p0.x, dy = cur.y - p0.y, dist = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.min(24, Math.round(dist / (BL * 0.866))));
    const baseAng = Math.atan2(dy, dx);
    const pts = [{ x: p0.x, y: p0.y }];
    let cx = p0.x, cy = p0.y;
    for (let k = 0; k < steps; k++) {
      const ang = baseAng + (k % 2 === 0 ? -Math.PI / 6 : Math.PI / 6);
      cx += BL * Math.cos(ang); cy += BL * Math.sin(ang);
      pts.push({ x: cx, y: cy });
    }
    return pts;
  }

  function openInlineLabel(atomIdx) {
    const a = atoms[atomIdx], pos = canvasToWrap(a.x, a.y);
    inlineEd.hidden = false;
    inlineEd.style.left = Math.max(8, Math.min(wrap.clientWidth - 96, pos.x - 44)) + "px";
    inlineEd.style.top = Math.max(8, Math.min(wrap.clientHeight - 36, pos.y - 16)) + "px";
    inlineEd.value = a.el;
    inlineEd.dataset.idx = String(atomIdx);
    inlineEd.focus(); inlineEd.select();
  }
  function commitInlineLabel() {
    if (inlineEd.hidden) return;
    const idx = Number(inlineEd.dataset.idx), val = inlineEd.value.trim();
    inlineEd.hidden = true;
    if (!val || idx < 0 || idx >= atoms.length) return;
    const low = val.toLowerCase();
    if (GROUP_ALIAS[low]) {
      snapshot(); expandGroupOnAtom(idx, GROUP_ALIAS[low]); render(); scheduleSync();
      showToast(`已展开基团 ${GROUPS[GROUP_ALIAS[low]].label}`);
      return;
    }
    const sym = val.length === 1 ? val.toUpperCase() : val[0].toUpperCase() + val.slice(1).toLowerCase();
    if (VALENCE[sym]) {
      if (atoms[idx].el !== sym) { snapshot(); atoms[idx].el = sym; atoms[idx].chg = 0; render(); scheduleSync(); }
    } else showToast(`未识别元素或基团「${val}」（支持常见元素及 CF3/OMe/NO2/CN/COOH/SO2F 等）`);
  }

  function buildPayload() {
    return {
      atoms: atoms.map(a => a.el),
      charges: atoms.map(a => a.chg || 0),
      coords: atoms.map(a => [Math.round(a.x * 10) / 10, Math.round(a.y * 10) / 10]),
      bonds: bonds.map(b => [b.a, b.b, b.order, b.stereo || 0])
    };
  }

  function scheduleSync() {
    clearTimeout(syncTimer);
    if (!atoms.length) {
      lastMeta = null; updateFooter(); return;
    }
    syncTimer = setTimeout(async () => {
      try {
        lastMeta = await api("draw", buildPayload());
        updateFooter();
      } catch (e) {
        lastMeta = { error: e.message }; updateFooter();
      }
    }, 220);
  }
  function updateFooter() {
    const fEl = dlg.querySelector("#cdFormula"), mwEl = dlg.querySelector("#cdMw"), smiEl = dlg.querySelector("#cdSmi"), applyBtn = dlg.querySelector("#cdApply");
    if (!atoms.length) {
      fEl.textContent = "空白画布"; mwEl.textContent = ""; smiEl.textContent = "—"; smiEl.title = "";
      applyBtn.disabled = true; return;
    }
    if (lastMeta?.error) {
      fEl.textContent = "结构待完善"; mwEl.textContent = lastMeta.error; smiEl.textContent = "—";
      applyBtn.disabled = true; return;
    }
    if (lastMeta?.smiles) {
      fEl.textContent = formatFormula(lastMeta.formula);
      mwEl.textContent = `MW ${lastMeta.mw}`;
      smiEl.textContent = lastMeta.smiles; smiEl.title = "点击复制 SMILES: " + lastMeta.smiles;
      applyBtn.disabled = false;
    }
  }

  function load2DResult(res, pushUndo = true) {
    if (pushUndo && atoms.length) snapshot();
    atoms = res.atoms.map((el, i) => ({ x: res.coords[i][0], y: res.coords[i][1], el, chg: res.charges?.[i] || 0 }));
    bonds = res.bonds.map(([a, b, order, stereo]) => ({ a, b, order, stereo: stereo || 0 }));
    selectedAtoms.clear(); hoverAtom = hoverBond = -1;
    lastMeta = { smiles: res.smiles, formula: res.formula, mw: res.mw };
    fitView(); render(); updateFooter(); syncTopButtons();
  }

  function fitView() {
    if (!atoms.length) { zoom = 1; vb = { x: 0, y: 0, w: 720, h: 460 }; syncZoomLabel(); return; }
    const xs = atoms.map(a => a.x), ys = atoms.map(a => a.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const spanX = Math.max(260, Math.max(...xs) - Math.min(...xs) + 140);
    const spanY = Math.max(190, Math.max(...ys) - Math.min(...ys) + 120);
    const scale = Math.min(1.15, Math.min(720 / spanX, 460 / spanY));
    zoom = Math.max(0.45, Math.min(2.2, scale));
    vb = { x: cx - 360 / zoom, y: cy - 230 / zoom, w: 720 / zoom, h: 460 / zoom };
    syncZoomLabel();
  }
  function setZoom(next) {
    const cx = vb.x + vb.w / 2, cy = vb.y + vb.h / 2;
    zoom = Math.max(0.4, Math.min(3.0, next));
    vb = { x: cx - 360 / zoom, y: cy - 230 / zoom, w: 720 / zoom, h: 460 / zoom };
    syncZoomLabel(); render();
  }
  function syncZoomLabel() { const z = dlg?.querySelector("#cdZoomLbl"); if (z) z.textContent = Math.round(zoom * 100) + "%"; }
  function syncTopButtons() {
    if (!dlg) return;
    dlg.querySelector("#cdUndo").disabled = !undoStack.length;
    dlg.querySelector("#cdRedo").disabled = !redoStack.length;
    dlg.querySelector("#cdColorBtn").classList.toggle("active", colorMode);
    for (const b of dlg.querySelectorAll(".cd-tool")) b.classList.toggle("active", b.dataset.tool === tool);
    for (const b of dlg.querySelectorAll(".cd-atom-btn")) b.classList.toggle("active", !activeGroup && tool === "atom" && b.dataset.el === activeElem);
    for (const b of dlg.querySelectorAll(".cd-group-btn")) b.classList.toggle("active", tool === "group" && b.dataset.grp === activeGroup);
  }
  function selectTool(t) { tool = t; if (t !== "group") activeGroup = null; syncTopButtons(); }

  async function cleanUpStructure() {
    if (!atoms.length) return;
    try {
      const res = await api("clean2d", buildPayload());
      load2DResult(res, true);
      showToast("已按标准键长键角规整结构 (Clean Up)");
    } catch (e) { showToast(e.message || "规整失败，请检查价态和连接"); }
  }
  async function importIntoCanvas(q) {
    const term = (q || "").trim(); if (!term) return;
    try {
      const res = await api("parse2d", { query: term });
      load2DResult(res, true);
      showToast("已载入：" + (res.title || res.smiles));
    } catch (e) { showToast(e.message || "无法解析该 SMILES / CAS / 名称"); }
  }

  function bindCanvasEvents() {
    svg.addEventListener("pointerdown", e => {
      commitInlineLabel();
      const pt = screenToCanvas(e.clientX, e.clientY);
      if (e.button === 1 || (e.button === 0 && e.shiftKey && tool !== "select")) {
        drag = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: vb.x, vy: vb.y };
        svg.setPointerCapture(e.pointerId); return;
      }
      if (e.button !== 0) return;
      const ai = findAtom(pt), bi = ai >= 0 ? -1 : findBond(pt);

      if (tool === "eraser") {
        if (ai >= 0) { snapshot(); deleteAtom(ai); render(); scheduleSync(); }
        else if (bi >= 0) { snapshot(); bonds.splice(bi, 1); hoverBond = -1; render(); scheduleSync(); }
        drag = { kind: "erase" }; svg.setPointerCapture(e.pointerId); return;
      }
      if (tool === "text") {
        if (ai >= 0) openInlineLabel(ai);
        else { snapshot(); const ni = addOrMergeAtom(pt.x, pt.y, "C"); render(); openInlineLabel(ni); }
        return;
      }
      if (tool === "charge_plus" || tool === "charge_minus") {
        if (ai >= 0) { snapshot(); atoms[ai].chg = Math.max(-4, Math.min(4, (atoms[ai].chg || 0) + (tool === "charge_plus" ? 1 : -1))); render(); scheduleSync(); }
        return;
      }
      if (tool === "atom") {
        if (ai >= 0) {
          if (atoms[ai].el !== activeElem) { snapshot(); atoms[ai].el = activeElem; atoms[ai].chg = 0; render(); scheduleSync(); }
          drag = { kind: "bond", order: 1, stereo: 0, startAtom: ai, p0: { x: atoms[ai].x, y: atoms[ai].y }, moved: false, newEl: activeElem };
          svg.setPointerCapture(e.pointerId);
        } else {
          snapshot(); addOrMergeAtom(pt.x, pt.y, activeElem); render(); scheduleSync();
        }
        return;
      }
      if (tool === "group" && activeGroup) {
        snapshot();
        if (ai >= 0) {
          const ang = bestSproutAngle(ai), a = atoms[ai];
          const ni = addOrMergeAtom(a.x + BL * Math.cos(ang), a.y + BL * Math.sin(ang), "C");
          setOrAddBond(ai, ni, 1, 0);
          expandGroupOnAtom(ni, activeGroup);
        } else {
          const ni = addOrMergeAtom(pt.x, pt.y, "C");
          expandGroupOnAtom(ni, activeGroup);
        }
        render(); scheduleSync(); return;
      }
      const rs = ringSpec(tool);
      if (rs) {
        snapshot();
        const [n, arom] = rs;
        if (bi >= 0) fuseRingOnBond(bi, n, arom);
        else if (ai >= 0) placeRingOnAtom(ai, n, arom);
        else placeRingAtCanvas(pt, n, arom);
        render(); scheduleSync(); return;
      }
      if (tool === "chain") {
        const p0 = ai >= 0 ? { x: atoms[ai].x, y: atoms[ai].y } : pt;
        drag = { kind: "chain", startAtom: ai, p0, pts: [p0] };
        svg.setPointerCapture(e.pointerId); return;
      }
      if (tool === "select") {
        if (ai >= 0) {
          if (!selectedAtoms.has(ai)) { if (!e.shiftKey) selectedAtoms.clear(); selectedAtoms.add(ai); }
          drag = { kind: "move", start: pt, orig: new Map([...selectedAtoms].map(i => [i, { x: atoms[i].x, y: atoms[i].y }])), snapped: false };
        } else {
          if (!e.shiftKey) selectedAtoms.clear();
          drag = { kind: "marquee", start: pt, cur: pt };
        }
        svg.setPointerCapture(e.pointerId); render(); return;
      }
      const order = tool === "bond2" ? 2 : tool === "bond3" ? 3 : 1;
      const stereo = tool === "wedge" ? 1 : tool === "hash" ? 2 : 0;
      if (bi >= 0) {
        snapshot();
        const b = bonds[bi];
        if (tool === "bond1") { b.order = b.order === 1 ? 2 : 1; b.stereo = 0; }
        else if (stereo) { if (b.order === 1 && b.stereo === stereo) [b.a, b.b] = [b.b, b.a]; else { b.order = 1; b.stereo = stereo; } }
        else { b.order = order; b.stereo = 0; }
        render(); scheduleSync(); return;
      }
      const p0 = ai >= 0 ? { x: atoms[ai].x, y: atoms[ai].y } : pt;
      drag = { kind: "bond", order, stereo, startAtom: ai, p0, moved: false, end: null };
      svg.setPointerCapture(e.pointerId);
    });

    svg.addEventListener("pointermove", e => {
      const pt = screenToCanvas(e.clientX, e.clientY);
      if (!drag) {
        const na = findAtom(pt), nb = na >= 0 ? -1 : findBond(pt);
        if (na !== hoverAtom || nb !== hoverBond) { hoverAtom = na; hoverBond = nb; render(); }
        return;
      }
      if (drag.kind === "pan") {
        const r = svg.getBoundingClientRect();
        vb.x = drag.vx - ((e.clientX - drag.sx) / r.width) * vb.w;
        vb.y = drag.vy - ((e.clientY - drag.sy) / r.height) * vb.h;
        render(); return;
      }
      if (drag.kind === "erase") {
        const ai = findAtom(pt), bi = ai >= 0 ? -1 : findBond(pt);
        if (ai >= 0) { snapshot(); deleteAtom(ai); render(); scheduleSync(); }
        else if (bi >= 0) { snapshot(); bonds.splice(bi, 1); render(); scheduleSync(); }
        return;
      }
      if (drag.kind === "bond") {
        if (Math.hypot(pt.x - drag.p0.x, pt.y - drag.p0.y) > 8) drag.moved = true;
        if (drag.moved) { drag.end = snapEndpoint(drag.p0, pt, drag.startAtom); render(); }
        return;
      }
      if (drag.kind === "chain") {
        drag.pts = chainPoints(drag.p0, pt); render(); return;
      }
      if (drag.kind === "move") {
        const dx = pt.x - drag.start.x, dy = pt.y - drag.start.y;
        if (!drag.snapped && Math.hypot(dx, dy) > 3) { snapshot(); drag.snapped = true; }
        if (drag.snapped) {
          for (const [i, o] of drag.orig) { atoms[i].x = o.x + dx; atoms[i].y = o.y + dy; }
          render();
        }
        return;
      }
      if (drag.kind === "marquee") { drag.cur = pt; render(); }
    });

    svg.addEventListener("pointerup", e => {
      if (!drag) return;
      const d = drag; drag = null;
      if (d.kind === "bond") {
        if (d.moved && d.end) {
          snapshot();
          const a = d.startAtom >= 0 ? d.startAtom : addOrMergeAtom(d.p0.x, d.p0.y, "C");
          const b = d.end.snapAtom >= 0 ? d.end.snapAtom : addOrMergeAtom(d.end.x, d.end.y, d.newEl || "C");
          setOrAddBond(a, b, d.order, d.stereo);
          render(); scheduleSync();
        } else if (!d.moved && tool !== "atom") {
          snapshot();
          const a = d.startAtom >= 0 ? d.startAtom : addOrMergeAtom(d.p0.x, d.p0.y, "C");
          const ang = bestSproutAngle(a);
          const b = addOrMergeAtom(atoms[a].x + BL * Math.cos(ang), atoms[a].y + BL * Math.sin(ang), "C");
          setOrAddBond(a, b, d.order, d.stereo);
          render(); scheduleSync();
        }
      } else if (d.kind === "chain" && d.pts.length > 1) {
        snapshot();
        let prev = d.startAtom >= 0 ? d.startAtom : addOrMergeAtom(d.pts[0].x, d.pts[0].y, "C");
        for (let k = 1; k < d.pts.length; k++) {
          const cur = addOrMergeAtom(d.pts[k].x, d.pts[k].y, "C");
          setOrAddBond(prev, cur, 1, 0); prev = cur;
        }
        render(); scheduleSync();
      } else if (d.kind === "move" && d.snapped) {
        scheduleSync();
      } else if (d.kind === "marquee" && d.cur) {
        const x1 = Math.min(d.start.x, d.cur.x), x2 = Math.max(d.start.x, d.cur.x);
        const y1 = Math.min(d.start.y, d.cur.y), y2 = Math.max(d.start.y, d.cur.y);
        atoms.forEach((a, i) => { if (a.x >= x1 && a.x <= x2 && a.y >= y1 && a.y <= y2) selectedAtoms.add(i); });
        render();
      }
    });

    svg.addEventListener("dblclick", e => {
      const ai = findAtom(screenToCanvas(e.clientX, e.clientY));
      if (ai >= 0) openInlineLabel(ai);
    });

    svg.addEventListener("wheel", e => {
      e.preventDefault();
      setZoom(zoom * (e.deltaY < 0 ? 1.12 : 0.89));
    }, { passive: false });
  }

  function handleKeydown(e) {
    if (!dlg?.open) return;
    if (document.activeElement?.tagName === "INPUT") return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === "y") { e.preventDefault(); redo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && k === "k") { e.preventDefault(); cleanUpStructure(); return; }
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      if (selectedAtoms.size) {
        snapshot();
        for (const idx of [...selectedAtoms].sort((a, b) => b - a)) deleteAtom(idx);
        render(); scheduleSync();
      } else if (hoverAtom >= 0) { snapshot(); deleteAtom(hoverAtom); render(); scheduleSync(); }
      else if (hoverBond >= 0) { snapshot(); bonds.splice(hoverBond, 1); hoverBond = -1; render(); scheduleSync(); }
      return;
    }
    const hoverElemMap = { c: "C", n: "N", o: "O", f: "F", s: "S", p: "P", b: "B", i: "I", l: "Cl", r: "Br", h: "H" };
    if (hoverAtom >= 0 && hoverElemMap[k] && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const el = hoverElemMap[k];
      if (atoms[hoverAtom].el !== el) { snapshot(); atoms[hoverAtom].el = el; atoms[hoverAtom].chg = 0; render(); scheduleSync(); }
      return;
    }
    if (hoverBond >= 0 && ["1", "2", "3"].includes(k)) {
      e.preventDefault(); snapshot(); bonds[hoverBond].order = +k; bonds[hoverBond].stereo = 0; render(); scheduleSync(); return;
    }
    const toolMap = { v: "select", e: "eraser", "1": "bond1", "2": "bond2", "3": "bond3", "4": "wedge", "5": "hash", c: "chain", t: "text", b: "ring_benz", "6": "ring_6", "+": "charge_plus", "-": "charge_minus" };
    if (toolMap[k] && !e.ctrlKey && !e.metaKey) { e.preventDefault(); selectTool(toolMap[k]); }
  }

  function ensureDialog() {
    if (dlg) return;
    dlg = document.createElement("dialog");
    dlg.id = "molEditorModal"; dlg.className = "cd-dialog";
    dlg.innerHTML = `
      <div class="cd-topbar">
        <div class="cd-top-group">
          <span class="cd-brand"><span class="cd-brand-badge">ACS 2D</span><span>2D 结构绘制</span></span>
          <button type="button" class="cd-tbtn icon-only" id="cdUndo" title="撤销 (Ctrl+Z)" disabled><svg viewBox="0 0 20 20" fill="none"><path d="M7.5 6 3.5 10l4 4M4 10h8.5a4 4 0 1 1 0 8H10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
          <button type="button" class="cd-tbtn icon-only" id="cdRedo" title="重做 (Ctrl+Y)" disabled><svg viewBox="0 0 20 20" fill="none"><path d="M12.5 6l4 4-4 4M16 10H7.5a4 4 0 1 0 0 8H10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
          <button type="button" class="cd-tbtn" id="cdClean" title="按标准键长键角自动规整 (Ctrl+Shift+K)">✨ 规整结构</button>
          <button type="button" class="cd-tbtn" id="cdFlip" title="水平翻转">⇄ 翻转</button>
          <button type="button" class="cd-tbtn" id="cdClear" title="清空画布">清空</button>
        </div>
        <div class="cd-top-group">
          <form class="cd-import-box" id="cdImportForm">
            <input id="cdImportInp" type="text" placeholder="SMILES / CAS / 名称导入画布…" autocomplete="off">
            <button type="submit">导入</button>
          </form>
        </div>
        <div class="cd-top-group">
          <button type="button" class="cd-tbtn active" id="cdColorBtn" title="切换元素着色 / 经典黑白 ACS 风格">元素着色</button>
          <button type="button" class="cd-tbtn icon-only" id="cdZoomOut" title="缩小">−</button>
          <button type="button" class="cd-tbtn" id="cdZoomLbl" title="适应画布居中">100%</button>
          <button type="button" class="cd-tbtn icon-only" id="cdZoomIn" title="放大">+</button>
          <button type="button" class="cd-tbtn icon-only" id="cdClose" title="关闭">✕</button>
        </div>
      </div>
      <div class="cd-workspace">
        <aside class="cd-palette" id="cdPalette" aria-label="2D 绘图工具栏"></aside>
        <div class="cd-canvas-wrap" id="cdCanvasWrap">
          <svg class="cd-svg" id="cdSvg" aria-label="化学结构绘制画布"></svg>
          <input class="cd-inline-editor" id="cdInlineEd" hidden autocomplete="off" spellcheck="false">
          <div class="cd-toast" id="cdToast" hidden></div>
        </div>
        <aside class="cd-atoms" id="cdAtoms" aria-label="元素与常用官能团"></aside>
      </div>
      <div class="cd-footer">
        <div class="cd-meta">
          <span class="cd-formula" id="cdFormula">空白画布</span>
          <span class="cd-mw" id="cdMw"></span>
          <code class="cd-smiles-pill" id="cdSmi" title="点击复制 SMILES">—</code>
          <span class="cd-hint">悬停原子按 C/N/O/F/S/P/L(Cl)/R(Br) 改元素 · 1/2/3 改键 · 点键并环 · Ctrl+Z 撤销</span>
        </div>
        <div class="cd-foot-acts">
          <button type="button" class="cd-tbtn" id="cdCopySmi">复制 SMILES</button>
          <button type="button" class="accent-btn cd-apply-btn" id="cdApply" disabled>应用并填入 SMILES</button>
        </div>
      </div>`;
    document.body.append(dlg);

    svg = dlg.querySelector("#cdSvg"); wrap = dlg.querySelector("#cdCanvasWrap");
    inlineEd = dlg.querySelector("#cdInlineEd"); toastEl = dlg.querySelector("#cdToast");

    const pal = dlg.querySelector("#cdPalette");
    for (const item of TOOLS) {
      if (item.sep) {
        pal.append(Object.assign(document.createElement("div"), { className: "cd-sep" }));
        if (item.label) pal.append(Object.assign(document.createElement("div"), { className: "cd-sec-lbl", textContent: item.label }));
        continue;
      }
      const b = document.createElement("button");
      b.type = "button"; b.className = "cd-tool"; b.dataset.tool = item.id; b.title = item.title; b.setAttribute("aria-label", item.title);
      b.innerHTML = `<svg viewBox="0 0 24 24">${item.icon}</svg>`;
      b.onclick = () => selectTool(item.id);
      pal.append(b);
    }

    const atomsBox = dlg.querySelector("#cdAtoms");
    atomsBox.append(Object.assign(document.createElement("div"), { className: "cd-sec-lbl", textContent: "元素" }));
    for (const sym of ELEMENTS) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "cd-atom-btn"; b.dataset.el = sym; b.textContent = sym; b.title = `选择元素 ${sym}（也可直接悬停原子按快捷键）`;
      b.style.color = CPK_LIGHT[sym] || "";
      b.onclick = () => { activeElem = sym; activeGroup = null; tool = "atom"; syncTopButtons(); };
      atomsBox.append(b);
    }
    atomsBox.append(Object.assign(document.createElement("div"), { className: "cd-sep" }), Object.assign(document.createElement("div"), { className: "cd-sec-lbl", textContent: "基团" }));
    for (const gk of QUICK_GROUPS) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "cd-group-btn"; b.dataset.grp = gk; b.textContent = GROUPS[gk].label; b.title = `点击原子或空白处直接连接 ${GROUPS[gk].label}`;
      b.onclick = () => { activeGroup = gk; tool = "group"; syncTopButtons(); };
      atomsBox.append(b);
    }

    dlg.querySelector("#cdUndo").onclick = undo;
    dlg.querySelector("#cdRedo").onclick = redo;
    dlg.querySelector("#cdClean").onclick = cleanUpStructure;
    dlg.querySelector("#cdFlip").onclick = () => {
      if (!atoms.length) return;
      snapshot();
      const cx = (Math.min(...atoms.map(a => a.x)) + Math.max(...atoms.map(a => a.x))) / 2;
      for (const a of atoms) a.x = 2 * cx - a.x;
      for (const b of bonds) if (b.stereo) b.stereo = b.stereo === 1 ? 2 : 1;
      render(); scheduleSync();
    };
    dlg.querySelector("#cdClear").onclick = () => {
      if (!atoms.length) return;
      snapshot(); atoms = []; bonds = []; selectedAtoms.clear(); lastMeta = null; render(); updateFooter();
    };
    dlg.querySelector("#cdColorBtn").onclick = () => { colorMode = !colorMode; syncTopButtons(); render(); };
    dlg.querySelector("#cdZoomOut").onclick = () => setZoom(zoom * 0.85);
    dlg.querySelector("#cdZoomIn").onclick = () => setZoom(zoom * 1.18);
    dlg.querySelector("#cdZoomLbl").onclick = () => { fitView(); render(); };
    dlg.querySelector("#cdClose").onclick = () => dlg.close();
    dlg.querySelector("#cdImportForm").onsubmit = e => { e.preventDefault(); importIntoCanvas(dlg.querySelector("#cdImportInp").value); };

    const copySmi = async () => {
      if (!lastMeta?.smiles) return;
      try { await navigator.clipboard.writeText(lastMeta.smiles); showToast("已复制 SMILES"); } catch {}
    };
    dlg.querySelector("#cdSmi").onclick = copySmi;
    dlg.querySelector("#cdCopySmi").onclick = copySmi;
    dlg.querySelector("#cdApply").onclick = async () => {
      if (!atoms.length) return;
      try {
        const res = await api("draw", buildPayload());
        lastMeta = res; updateFooter();
        dlg.close();
        if (typeof onApplyCb === "function") onApplyCb(res.smiles, res);
      } catch (e) { showToast(e.message || "结构无效，请检查价态和连通性"); }
    };

    inlineEd.onkeydown = e => {
      if (e.key === "Enter") { e.preventDefault(); commitInlineLabel(); }
      else if (e.key === "Escape") { inlineEd.hidden = true; }
    };
    inlineEd.onblur = commitInlineLabel;

    bindCanvasEvents();
    document.addEventListener("keydown", handleKeydown);
  }

  async function open(initialQuery = "", onApply = null, opts = {}) {
    ensureDialog();
    onApplyCb = onApply;
    dlg.querySelector("#cdApply").textContent = opts.applyLabel || "应用并填入 SMILES";
    dlg.querySelector("#cdImportInp").value = "";
    atoms = []; bonds = []; undoStack = []; redoStack = []; selectedAtoms.clear(); hoverAtom = hoverBond = -1; lastMeta = null;
    tool = "bond1"; activeGroup = null; zoom = 1; vb = { x: 0, y: 0, w: 720, h: 460 };
    syncTopButtons(); render(); updateFooter();
    dlg.showModal();
    if (initialQuery && String(initialQuery).trim()) {
      await importIntoCanvas(String(initialQuery).trim());
    }
  }

  return { open };
})();
