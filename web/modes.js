(() => {
  "use strict";

  if (/^#(mcp-|ssh|assistant)/.test(location.hash)) return location.replace("/" + location.hash);

  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const read = k => { try { return localStorage.getItem("molscreen-" + k); } catch { return null; } };
  const save = (k, v) => { try { localStorage.setItem("molscreen-" + k, v); } catch {} };
  const isDark = () => document.documentElement.dataset.theme === "dark";
  let isEn = read("language") === "en";

  function updateThemeA11y() {
    const mt = $("#mt"), dark = isDark();
    if (!mt) return;
    const label = isEn ? (dark ? "Switch to light appearance" : "Switch to dark appearance") : (dark ? "切换浅色外观" : "切换深色外观");
    mt.setAttribute("aria-pressed", String(dark)); mt.setAttribute("aria-label", label); mt.title = label;
  }

  function theme(t) {
    document.documentElement.dataset.theme = t;
    const mt = $("#mt");
    if (mt && !mt.querySelector("svg")) mt.textContent = t === "dark" ? "☀" : "☾";
    updateThemeA11y();
  }
  theme(read("theme") || (matchMedia("(prefers-color-scheme:dark)").matches ? "dark" : "light"));
  $("#mt")?.addEventListener("click", () => { theme(isDark() ? "light" : "dark"); save("theme", document.documentElement.dataset.theme); });

  // Backwards-compatible guard for older cached HTML templates & ZH string cache for zero-reload i18n
  $$(".mChoice").forEach((card, idx) => {
    if (card.querySelector(".mStage")) return;
    const isInverse = (card.getAttribute("href") || "").includes("/design") || idx === 1;
    const stage = Object.assign(document.createElement("div"), { className: "mStage mStage--luminous" });
    stage.setAttribute("aria-hidden", "true");
    stage.append(Object.assign(document.createElement("canvas"), { id: isInverse ? "canvas-b-inverse" : "canvas-b-forward" }));
    const svg = card.querySelector("svg");
    svg ? svg.replaceWith(stage) : card.prepend(stage);
  });
  $$("[data-en]").forEach(el => { if (!el.dataset.zh) el.dataset.zh = el.textContent; });

  const list = $$(".mProjItem, .mSaved a"), getSearch = () => $("#mSearchInput") || $(".mSaved input");
  let activeKind = "all";

  function setSegActive(kind) {
    activeKind = kind;
    $$(".mSeg button").forEach(b => { const on = (b.dataset.kind || "all") === kind; b.classList.toggle("active", on); b.setAttribute("aria-selected", String(on)); });
  }

  function applyFilters() {
    const q = (getSearch()?.value || "").trim().toLowerCase(), clearBtn = $("#mClearSearch");
    if (clearBtn) clearBtn.hidden = !q;
    let visible = 0, totalDesign = 0, totalScreen = 0;
    list.forEach(a => {
      const kind = a.dataset.kind || ((a.getAttribute("href") || "").includes("/design") ? "design" : "screen");
      kind === "design" ? totalDesign++ : totalScreen++;
      const show = (activeKind === "all" || kind === activeKind) && (!q || (a.querySelector(".mProjName")?.textContent || a.textContent || "").toLowerCase().includes(q));
      a.hidden = !show; if (show) visible++;
    });
    for (const [sel, v] of [["#mcount", (q || activeKind !== "all") ? `${visible} / ${list.length}` : list.length], ['[data-count="all"]', list.length], ['[data-count="design"]', totalDesign], ['[data-count="screen"]', totalScreen]]) {
      const el = $(sel); if (el) el.textContent = String(v);
    }
    const empty = $("#mEmpty"), emptyText = $("#mEmptyText"), resetBtn = $("#mResetFilter");
    if (!empty || !emptyText) return;
    empty.hidden = list.length > 0 && visible > 0;
    if (!empty.hidden) {
      emptyText.textContent = list.length === 0
        ? (isEn ? "No saved projects yet. Choose a mode above to begin." : "暂无已保存项目，请从上方任选一种模式开始。")
        : (isEn ? "No projects match the current filter." : "没有找到符合当前筛选条件的项目。");
      if (resetBtn) resetBtn.hidden = list.length === 0;
    }
  }

  function applyLanguage(useEn) {
    isEn = !!useEn;
    document.documentElement.lang = isEn ? "en" : "zh-CN";
    document.title = isEn ? "Choose a Research Mode · MolScreen" : "选择研究模式 · MolScreen";
    $$("[data-en]").forEach(el => { el.textContent = isEn ? el.dataset.en : (el.dataset.zh || el.textContent); });
    const mlang = $("#mlang"), lbl = $("#mlangLabel") || mlang, search = getSearch();
    if (lbl) lbl.textContent = isEn ? "中文" : "English";
    if (mlang) { const tip = isEn ? "切换到中文" : "Switch to English"; mlang.setAttribute("aria-label", tip); mlang.title = tip; }
    if (search) { search.placeholder = isEn ? "Search projects…" : "搜索已保存项目…"; search.setAttribute("aria-label", isEn ? "Search saved projects" : "搜索已保存项目"); }
    $("#mClearSearch")?.setAttribute("aria-label", isEn ? "Clear search" : "清除搜索");
    $(".mSeg")?.setAttribute("aria-label", isEn ? "Filter projects by mode" : "按模式筛选项目");
    $(".mChoices")?.setAttribute("aria-label", isEn ? "Research modes" : "研究模式选择");
    updateThemeA11y();
    applyFilters();
  }

  const savedBox = $(".mSaved"), savedToggle = $("#mSavedToggle"), savedBody = $("#mSavedBody"), savedControls = $("#mSavedControls");
  function setSavedOpen(open) {
    if (!savedBox || !savedToggle || !savedBody) return;
    savedBox.dataset.open = open ? "1" : "0"; savedToggle.setAttribute("aria-expanded", String(open));
    savedBody.hidden = !open; if (savedControls) savedControls.hidden = !open || list.length === 0;
  }
  if (savedBox && savedToggle) { setSavedOpen(savedBox.dataset.open === "1"); savedToggle.addEventListener("click", () => setSavedOpen(savedBox.dataset.open !== "1")); }
  $$(".mSeg button").forEach(btn => btn.addEventListener("click", () => { setSegActive(btn.dataset.kind || "all"); applyFilters(); }));
  const searchInput = getSearch();
  searchInput?.addEventListener("input", applyFilters);
  $("#mClearSearch")?.addEventListener("click", () => { if (searchInput) { searchInput.value = ""; searchInput.focus(); } applyFilters(); });
  $("#mResetFilter")?.addEventListener("click", () => { setSegActive("all"); if (searchInput) searchInput.value = ""; applyFilters(); });
  $("#mlang")?.addEventListener("click", () => { save("language", isEn ? "zh" : "en"); applyLanguage(!isEn); });
  const mcpEp = $("#mMcpEndpoint"), mcpBtn = $("#mMcpCopyBtn"), mcpPill = $("#mMcpCopyPill");
  const mcpUrl = (location.origin || "http://127.0.0.1:8768") + "/mcp";
  if (mcpEp) mcpEp.textContent = mcpUrl;
  mcpBtn?.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(mcpUrl); } catch {
      const ta = Object.assign(document.createElement("textarea"), { value: mcpUrl }); document.body.append(ta); ta.select(); document.execCommand?.("copy"); ta.remove();
    }
    if (mcpPill) {
      const prev = isEn ? "Copy URL" : "复制地址";
      mcpPill.textContent = isEn ? "Copied" : "已复制";
      clearTimeout(mcpBtn._t); mcpBtn._t = setTimeout(() => { mcpPill.textContent = isEn ? "Copy URL" : "复制地址"; }, 1600);
    }
  });
  applyLanguage(isEn);

  /* ============================================================================
   * Scheme B · High-Impact Luminous Photonic Flow (60fps High-DPI Canvas)
   * ============================================================================ */
  const TAU = Math.PI * 2;
  const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const easeOutCubic = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const easeInOutCubic = t => { const x = clamp(t, 0, 1); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
  const cubicPoint = (p0, p1, p2, p3, t) => {
    const u = 1 - t, uu = u * u, tt = t * t;
    return { x: uu * u * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + tt * t * p3.x, y: uu * u * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + tt * t * p3.y };
  };

  function fitCanvas(canvas) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5), w = Math.round(rect.width * dpr), h = Math.round(rect.height * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: rect.width, h: rect.height };
  }

  // Shared Canvas primitives
  const paint = (ctx, fill, stroke, lw, alpha) => { if (alpha != null) ctx.globalAlpha = alpha; if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; if (lw != null) ctx.lineWidth = lw; ctx.stroke(); } };
  const grad = (ctx, x0, y0, x1, y1, stops) => { const g = ctx.createLinearGradient(x0, y0, x1, y1); for (const [o, c] of stops) g.addColorStop(o, c); return g; };
  const circ = (ctx, x, y, r, f, s, lw, a) => { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); paint(ctx, f, s, lw, a); };
  const ring = (ctx, x, y, rx, ry, s, lw, a, f, a0 = 0, a1 = TAU) => { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, a0, a1); paint(ctx, f, s, lw, a); };
  const line = (ctx, x0, y0, x1, y1, s, lw, a) => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); paint(ctx, null, s, lw, a); };
  const glow = (ctx, x, y, r, stops, a, r0 = 0) => { const g = ctx.createRadialGradient(x, y, r0, x, y, r); for (const [o, c] of stops) g.addColorStop(o, c); circ(ctx, x, y, r, g, null, null, a); };
  const path = (ctx, n, fn, close = false) => { ctx.beginPath(); for (let i = 0; i <= n; i++) { const [x, y] = fn(i); i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } if (close) ctx.closePath(); };
  const bez = (ctx, e, tEnd, s, lw, a) => {
    if (tEnd >= 1) { ctx.beginPath(); ctx.moveTo(e.p0.x, e.p0.y); ctx.bezierCurveTo(e.p1.x, e.p1.y, e.p2.x, e.p2.y, e.p3.x, e.p3.y); }
    else path(ctx, Math.max(1, Math.round(22 * clamp(tEnd, 0, 1))), i => { const pt = cubicPoint(e.p0, e.p1, e.p2, e.p3, i / 22); return [pt.x, pt.y]; });
    paint(ctx, null, s, lw, a);
  };
  function drawHexMolecule(ctx, x, y, r, rot, mainCol, accentCol, alpha) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    circ(ctx, 0, 0, r * 1.95, mainCol, null, null, alpha * 0.28);
    path(ctx, 5, k => [Math.cos((k * TAU) / 6) * r, Math.sin((k * TAU) / 6) * r], true);
    paint(ctx, null, mainCol, Math.max(1.2, r * 0.27), alpha * 0.96);
    circ(ctx, 0, 0, r * 0.48, null, mainCol, 0.95, alpha * 0.62);
    circ(ctx, r, 0, Math.max(1.4, r * 0.30), accentCol, null, null, alpha);
    ctx.restore();
  }

  function initPhotonicFunnel(canvas) {
    if (!canvas) return null;
    const particles = [], effects = [];
    let hovered = false, boost = 0, t = 0, ptrX = 0.5, initialized = false;

    const getGeo = (w, h) => {
      const sx = Math.min(1, w / 340);
      return {
        w, h, cx: w * 0.5 + (ptrX - 0.5) * 5 * boost, yMouth: h * 0.19, ySpout: h * 0.81, mouthHW: 114 * sx, mouthRY: 13.5, spoutHW: 9.5 * sx,
        gates: [{ y: h * 0.40, hw: 80 * sx, ry: 9.2, passProb: 0.52 }, { y: h * 0.57, hw: 48 * sx, ry: 6.8, passProb: 0.56 }, { y: h * 0.72, hw: 23 * sx, ry: 4.5, passProb: 0.62 }]
      };
    };
    const halfWidth = (geo, y) => {
      if (y <= geo.yMouth) return geo.mouthHW;
      if (y >= geo.ySpout) return geo.spoutHW;
      const knots = [{ y: geo.yMouth, hw: geo.mouthHW }, ...geo.gates, { y: geo.ySpout, hw: geo.spoutHW }];
      for (let i = 0; i < knots.length - 1; i++) {
        const a = knots[i], b = knots[i + 1];
        if (y >= a.y && y <= b.y) { const f = (y - a.y) / Math.max(1, b.y - a.y); return a.hw + (b.hw - a.hw) * f * f * (3 - 2 * f); }
      }
      return geo.spoutHW;
    };
    const pushEffect = (kind, x, y, p1, p2, col) => {
      if (effects.length < 90) effects.push({ kind, x, y, p1, p2, col, age: 0, dur: kind === "bolt" ? 0.42 : kind === "spark" ? 0.48 : 0.66 });
    };
    const recordTrail = (p, x, y) => { p.trailX[p.trailPtr] = x; p.trailY[p.trailPtr] = y; p.trailPtr = (p.trailPtr + 1) % 9; if (p.trailLen < 9) p.trailLen++; };

    function spawnParticle(geo, prefill = false) {
      const cachedHit = Math.random() < (0.09 + boost * 0.08);
      let dropGate = -1;
      if (!cachedHit) for (let i = 0; i < geo.gates.length; i++) if (Math.random() > geo.gates[i].passProb) { dropGate = i; break; }
      const isHero = !cachedHit && dropGate === -1 && Math.random() < 0.42;
      const maxY = dropGate === -1 ? geo.ySpout : geo.gates[dropGate].y - 4;
      const y = prefill ? (6 + Math.random() * Math.max(20, maxY - 6)) : (2 + Math.random() * 10), lane = (Math.random() * 2 - 1) * 0.84;
      const hw = cachedHit ? Math.min(12, halfWidth(geo, Math.max(y, geo.yMouth)) * 0.24) : (y < geo.yMouth ? geo.mouthHW * 0.82 : halfWidth(geo, y) - 6);
      return {
        x: geo.cx + lane * hw, y, lane, phase: Math.random() * TAU, rot: Math.random() * TAU,
        spin: (Math.random() < 0.5 ? -1 : 1) * (1.4 + Math.random() * 2.4), speedMul: 0.78 + Math.random() * 0.52,
        size: isHero ? (4.4 + Math.random() * 1.1) : cachedHit ? 2.6 : (1.55 + Math.random() * 1.25),
        hero: isHero, cachedHit, dropGate, rejected: false, rejAge: 0, vx: 0, vyRej: 0,
        trailX: new Float32Array(9), trailY: new Float32Array(9), trailLen: 0, trailPtr: 0
      };
    }

    function step(dt) {
      const fit = fitCanvas(canvas);
      if (!fit) return;
      const { ctx, w, h } = fit, geo = getGeo(w, h), dark = isDark(), reduced = reducedMotion();
      boost += ((hovered ? 1 : 0) - boost) * Math.min(1, dt * 6);
      if (!reduced) t += dt * (1 + boost * 0.72);
      const cPrimary = dark ? "#2DD4BF" : "#0D9488", cBright = dark ? "#38BDF8" : "#0284C7";
      const cCyan = dark ? "#22D3EE" : "#0891B2", cGold = dark ? "#FBBF24" : "#D97706", cDrop = dark ? "#FB7185" : "#E11D48";

      if (!initialized) {
        for (let i = 0; i < 86; i++) { const p = spawnParticle(geo, true); recordTrail(p, p.x, p.y - 6); recordTrail(p, p.x, p.y); particles.push(p); }
        initialized = true;
      }
      const targetCount = Math.round(92 + boost * 62);
      if (!reduced) {
        while (particles.length < targetCount) particles.push(spawnParticle(geo));
        if (particles.length > targetCount + 12) particles.length = targetCount + 12;
        const baseSpeed = 86 + boost * 66;
        for (let i = particles.length - 1; i >= 0; i--) {
          const p = particles[i], prevY = p.y;
          if (!p.rejected) {
            p.y += baseSpeed * p.speedMul * (p.cachedHit ? 2.35 : 1.0) * dt; p.rot += p.spin * dt;
            if (p.y < geo.yMouth) {
              const u = clamp((p.y - 2) / Math.max(1, geo.yMouth - 2), 0, 1);
              p.x = geo.cx + p.lane * (p.cachedHit ? Math.min(12, geo.mouthHW * 0.24) * (1.2 - 0.2 * u) : geo.mouthHW * (0.94 - 0.08 * u));
            } else {
              const hw = halfWidth(geo, p.y), swirl = Math.sin(t * 2.6 + p.phase) * Math.min(4.5, hw * 0.08);
              p.x = p.cachedHit ? geo.cx + p.lane * Math.min(12, hw * 0.24) : geo.cx + p.lane * Math.max(3, hw - 6) + swirl;
              for (let gIdx = 0; gIdx < geo.gates.length; gIdx++) {
                const gate = geo.gates[gIdx];
                if (prevY < gate.y && p.y >= gate.y) {
                  if (p.cachedHit) pushEffect("bolt", p.x, gate.y, 18, 0, cGold);
                  else if (p.dropGate === gIdx) {
                    p.rejected = true; const side = p.x >= geo.cx ? 1 : -1;
                    p.vx = side * (78 + Math.random() * 72); p.vyRej = 12 + Math.random() * 24;
                    if (Math.random() < 0.45 + boost * 0.25) pushEffect("spark", p.x, gate.y, side, 0, cDrop);
                    break;
                  } else if (Math.random() < 0.14 + boost * 0.12) pushEffect("scan", geo.cx, gate.y, gate.hw, 0, cCyan);
                }
              }
            }
            if (!p.rejected && p.y >= geo.ySpout + 6) {
              if (p.hero || p.cachedHit || Math.random() < 0.18) pushEffect("spout", geo.cx, geo.ySpout + 8, 34, 0, p.cachedHit ? cGold : cCyan);
              particles[i] = spawnParticle(geo); continue;
            }
          } else {
            p.rejAge += dt; p.x += p.vx * dt; p.vyRej += 135 * dt; p.y += p.vyRej * dt;
            if (p.rejAge >= 0.54) { particles[i] = spawnParticle(geo); continue; }
          }
          recordTrail(p, p.x, p.y);
        }
      }

      ctx.clearRect(0, 0, w, h); ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
      const steps = 32, spanY = geo.ySpout - geo.yMouth;
      const bodyGrad = grad(ctx, 0, geo.yMouth, 0, geo.ySpout, dark
        ? [[0, "rgba(34, 211, 238, 0.08)"], [0.55, "rgba(20, 184, 166, 0.14)"], [1, "rgba(56, 189, 248, 0.28)"]]
        : [[0, "rgba(8, 145, 178, 0.07)"], [0.55, "rgba(13, 148, 136, 0.12)"], [1, "rgba(2, 132, 199, 0.22)"]]);
      ctx.beginPath();
      for (let s = 0; s <= steps; s++) { const y = geo.yMouth + (s / steps) * spanY, hw = halfWidth(geo, y); s === 0 ? ctx.moveTo(geo.cx - hw, y) : ctx.lineTo(geo.cx - hw, y); }
      for (let s = steps; s >= 0; s--) { const y = geo.yMouth + (s / steps) * spanY; ctx.lineTo(geo.cx + halfWidth(geo, y), y); }
      ctx.closePath(); ctx.fillStyle = bodyGrad; ctx.fill();

      for (let lane = -0.66; lane <= 0.67; lane += 0.33) {
        path(ctx, 22, s => { const f = s / 22, y = geo.yMouth + f * spanY; return [geo.cx + lane * halfWidth(geo, y) * 0.80 + Math.sin(f * 5.2 - t * 2.6 + lane * 3) * 2.2, y]; });
        paint(ctx, null, dark ? "rgba(103, 232, 249, 0.13)" : "rgba(13, 148, 136, 0.12)", 1.0);
      }
      for (const side of [-1, 1]) for (const inset of [0, 3]) {
        path(ctx, steps, s => { const y = geo.yMouth + (s / steps) * spanY; return [geo.cx + side * Math.max(2, halfWidth(geo, y) - inset), y]; });
        paint(ctx, null, dark ? `rgba(103, 232, 249, ${inset ? 0.22 : (0.50 + boost * 0.26)})` : `rgba(13, 148, 136, ${inset ? 0.18 : (0.42 + boost * 0.25)})`, inset ? 0.8 : 1.85);
      }

      [{ y: geo.yMouth, hw: geo.mouthHW, ry: geo.mouthRY, isMouth: true }, ...geo.gates].forEach((rg, idx) => {
        ctx.save();
        ring(ctx, geo.cx, rg.y, rg.hw, rg.ry, dark ? "rgba(103, 232, 249, 0.45)" : "rgba(13, 148, 136, 0.42)", rg.isMouth ? 1.55 : 1.3, 1, dark ? `rgba(45, 212, 191, ${rg.isMouth ? 0.04 : 0.075})` : `rgba(13, 148, 136, ${rg.isMouth ? 0.04 : 0.065})`);
        if (!rg.isMouth) { const a0 = t * (1.3 + idx * 0.35) + idx * 2.1; ring(ctx, geo.cx, rg.y, rg.hw, rg.ry, cCyan, 2.0, 0.65 + boost * 0.3, null, a0, a0 + 1.15); }
        ctx.restore();
      });
      const scanY = geo.yMouth + ((t * (0.34 + boost * 0.22)) % 1) * spanY, scanHW = halfWidth(geo, scanY);
      line(ctx, geo.cx - scanHW, scanY, geo.cx + scanHW, scanY, grad(ctx, geo.cx - scanHW, scanY, geo.cx + scanHW, scanY, [[0, "transparent"], [0.5, dark ? "rgba(103, 232, 249, 0.55)" : "rgba(8, 145, 178, 0.38)"], [1, "transparent"]]), 2.1, 1);

      for (const p of particles) {
        const fade = p.rejected ? clamp(1 - p.rejAge / 0.54, 0, 1) : p.y < geo.yMouth * 0.85 ? clamp((p.y - 3) / Math.max(1, geo.yMouth * 0.85 - 3), 0, 1) : 1;
        if (fade <= 0.02) continue;
        const baseAlpha = fade * (0.86 + boost * 0.12), col = p.cachedHit ? cGold : p.rejected ? cDrop : p.hero ? cCyan : (p.phase > 3.2 ? cBright : cPrimary);
        if (p.trailLen >= 2) {
          ctx.beginPath();
          for (let k = 0, px0 = 0, py0 = 0; k < p.trailLen; k++) {
            const idx = (p.trailPtr + 9 - p.trailLen + k) % 9, tx = p.trailX[idx], ty = p.trailY[idx];
            (k === 0 || Math.hypot(tx - px0, ty - py0) > 34) ? ctx.moveTo(tx, ty) : ctx.lineTo(tx, ty); px0 = tx; py0 = ty;
          }
          paint(ctx, null, col, p.cachedHit ? 2.2 : Math.max(0.95, p.size * 0.52), baseAlpha * (p.cachedHit ? 0.85 : 0.44));
        }
        if (p.cachedHit) { line(ctx, p.x, p.y - 10, p.x, p.y + 2, cGold, 2.1, clamp(baseAlpha * 1.1, 0, 1)); circ(ctx, p.x, p.y + 1, 1.9, "#FFFFFF"); }
        else if (p.hero && !p.rejected) drawHexMolecule(ctx, p.x, p.y, p.size, p.rot, cCyan, cGold, baseAlpha);
        else { const r = p.size * (p.rejected ? 0.88 : 1); circ(ctx, p.x, p.y, r * 2.2, col, null, null, baseAlpha * 0.28); circ(ctx, p.x, p.y, r, col, null, null, baseAlpha); }
      }

      for (let i = effects.length - 1; i >= 0; i--) {
        const e = effects[i]; if (!reduced) e.age += dt;
        const f = e.age / e.dur; if (f >= 1) { effects.splice(i, 1); continue; }
        const inv = 1 - f;
        if (e.kind === "scan") { const span = e.p1 * (0.48 + 0.56 * f); line(ctx, e.x - span, e.y, e.x + span, e.y, grad(ctx, e.x - span, e.y, e.x + span, e.y, [[0, "transparent"], [0.28, e.col], [0.5, "#FFFFFF"], [0.72, e.col], [1, "transparent"]]), 1.9 * inv + 0.6, inv * 0.72); }
        else if (e.kind === "bolt") ring(ctx, e.x, e.y, 3 + e.p1 * f, 1.5 + 5.5 * f, e.col, 1.7 * inv, inv * 0.88);
        else if (e.kind === "spark") for (let k = 0; k < 4; k++) { const ang = (e.p1 > 0 ? 0 : Math.PI) + (k - 1.5) * 0.44, r0 = 3 + f * 15, r1 = r0 + 5 * inv; line(ctx, e.x + Math.cos(ang) * r0, e.y + Math.sin(ang) * r0, e.x + Math.cos(ang) * r1, e.y + Math.sin(ang) * r1, e.col, 1.35, inv * 0.82); }
        else if (e.kind === "spout") {
          ring(ctx, e.x, e.y, 6 + e.p1 * f, 2.5 + 9 * f, e.col, 1.8 * inv, inv * 0.75); ctx.globalAlpha = inv * 0.34;
          for (const side of [-1, 0, 1]) { ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.quadraticCurveTo(e.x + side * 12, e.y + 12, e.x + side * 38 * f, e.y + 24 * f); ctx.stroke(); }
        }
      }
      const sy = geo.ySpout + 8, pulseR = 17 + (4.5 + boost * 5.5) * (0.5 + 0.5 * Math.sin(t * 4.2));
      glow(ctx, geo.cx, sy, pulseR, [[0, "rgba(255, 255, 255, 0.92)"], [0.28, cCyan], [0.62, cPrimary], [1, "transparent"]], 0.52 + boost * 0.28);
      circ(ctx, geo.cx, sy, 4.4, dark ? "#5EEAD4" : "#0B7D6E", null, null, 1);
      circ(ctx, geo.cx - 1.2, sy - 1.2, 1.5, "#FFFFFF", null, null, 0.78);
      ctx.restore();
    }
    return { step, setHover(v) { hovered = Boolean(v); }, setPointer(nx) { ptrX = clamp(nx, 0, 1); } };
  }

  function initPhotonicTree(canvas) {
    if (!canvas) return null;
    const CYCLE = 7.4, sparks = [];
    let hovered = false, boost = 0, clock = 2.8, ptrX = 0.5, lastPruneCycle = -1, cycleCount = 0;
    const dust = Array.from({ length: 24 }, () => ({ x: Math.random(), y: Math.random(), r: 0.9 + Math.random() * 1.5, vx: (Math.random() - 0.5) * 0.018, vy: -0.008 - Math.random() * 0.016, phase: Math.random() * TAU }));

    function getGraph(w, h) {
      const sx = Math.min(1, w / 340), cx = w * 0.5 + (ptrX - 0.5) * 5 * boost, y0 = h * 0.175, y1 = h * 0.485, y2 = h * 0.805;
      const N = {
        P: { x: cx, y: y0, r: 12.5, gen: 0, role: "parent" }, A: { x: cx - 86 * sx, y: y1, r: 8.8, gen: 1, role: "sub" },
        B: { x: cx, y: y1, r: 8.8, gen: 1, role: "sub" }, C: { x: cx + 86 * sx, y: y1, r: 9.8, gen: 1, role: "win" },
        A1: { x: cx - 124 * sx, y: y2, r: 7.0, gen: 2, role: "sub" }, A2: { x: cx - 48 * sx, y: y2, r: 7.0, gen: 2, role: "sub" },
        B1: { x: cx, y: y2, r: 7.0, gen: 2, role: "sub" }, C1: { x: cx + 48 * sx, y: y2, r: 12.0, gen: 2, role: "target" },
        C2: { x: cx + 124 * sx, y: y2, r: 7.0, gen: 2, role: "sub" }
      };
      const edges = [
        ["PA", "P", "A", 1, false, 0.00], ["PB", "P", "B", 1, false, 0.025], ["PC", "P", "C", 1, true, 0.045],
        ["AA1", "A", "A1", 2, false, 0.00], ["AA2", "A", "A2", 2, false, 0.02], ["BB1", "B", "B1", 2, false, 0.03],
        ["CC1", "C", "C1", 2, true, 0.04], ["CC2", "C", "C2", 2, false, 0.05]
      ].map(([id, a, b, gen, win, delay]) => ({
        id, from: a, to: b, gen, win, delay, p0: N[a], p3: N[b],
        p1: { x: N[a].x, y: N[a].y + (N[b].y - N[a].y) * 0.54 }, p2: { x: N[b].x, y: N[a].y + (N[b].y - N[a].y) * 0.44 }
      }));
      return { N, edges, cx, y0 };
    }
    const drawDashedOrbit = (ctx, x, y, r, rot, dash, s, lw, a) => {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.setLineDash(dash); circ(ctx, 0, 0, r, null, s, lw, a); ctx.setLineDash([]); ctx.restore();
    };

    function step(dt) {
      const fit = fitCanvas(canvas);
      if (!fit) return;
      const { ctx, w, h } = fit, dark = isDark(), reduced = reducedMotion();
      boost += ((hovered ? 1 : 0) - boost) * Math.min(1, dt * 6);
      if (!reduced) {
        const prev = clock; clock += dt * (1 + boost * 0.68);
        if (clock >= CYCLE) { clock -= CYCLE; cycleCount++; }
        if (prev > clock) lastPruneCycle = -1;
      }

      const u = reduced ? 0.74 : (clock / CYCLE), { N, edges, cx, y0 } = getGraph(w, h);
      const cBlue = dark ? "#38BDF8" : "#0284C7", cCyan = dark ? "#22D3EE" : "#0891B2", cTeal = dark ? "#2DD4BF" : "#0D9488";
      const cPass = dark ? "#34D399" : "#0D8A62", cDrop = dark ? "#FB7185" : "#E11D48", cGold = dark ? "#FBBF24" : "#D97706";
      const exhale = u > 0.88 ? easeInOutCubic((u - 0.88) / 0.12) : 0, alive = 1 - exhale;
      const pruneT = easeInOutCubic((u - 0.45) / 0.15), lockT = easeOutCubic((u - 0.54) / 0.13) * alive;

      if (!reduced && u > 0.46 && u < 0.50 && lastPruneCycle !== cycleCount) {
        lastPruneCycle = cycleCount;
        for (const id of ["A1", "A2", "B1", "C2"]) for (let k = 0; k < 4; k++) {
          const ang = (k / 4) * TAU + Math.random() * 0.8;
          sparks.push({ x: N[id].x, y: N[id].y, vx: Math.cos(ang) * (18 + Math.random() * 22), vy: Math.sin(ang) * (18 + Math.random() * 22), age: 0, dur: 0.52 });
        }
      }

      ctx.clearRect(0, 0, w, h); ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.strokeStyle = dark ? "rgba(56, 189, 248, 0.08)" : "rgba(8, 145, 178, 0.08)"; ctx.lineWidth = 1;
      for (const rad of [62, 118, 172]) { ctx.beginPath(); ctx.arc(cx, y0, rad, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke(); }
      for (const d of dust) {
        if (!reduced) { d.x = (d.x + d.vx * dt + 1) % 1; d.y = (d.y + d.vy * dt + 1) % 1; }
        circ(ctx, d.x * w, d.y * h, d.r, d.phase > 3 ? cCyan : cBlue, null, null, (0.25 + 0.75 * (0.5 + 0.5 * Math.sin(clock * 1.9 + d.phase))) * (dark ? 0.28 : 0.22));
      }
      ctx.globalAlpha = 1;
      for (const e of edges) {
        bez(ctx, e, 1, dark ? "rgba(94, 234, 212, 0.11)" : "rgba(13, 148, 136, 0.12)", 1.1, 1);
        const growT = easeInOutCubic((u - ((e.gen === 1 ? 0.07 : 0.25) + e.delay)) / 0.17);
        if (growT <= 0.01) continue;
        if (e.win) {
          const gGrad = grad(ctx, e.p0.x, e.p0.y, e.p3.x, e.p3.y, [[0, cBlue], [0.55, cCyan], [1, cPass]]);
          bez(ctx, e, growT, gGrad, 9 + lockT * 3, (0.14 + lockT * (0.24 + boost * 0.14)) * alive);
          bez(ctx, e, growT, gGrad, 2.6 + lockT * 1.1, (0.48 + lockT * 0.52) * alive);
          if (lockT > 0.15) bez(ctx, e, growT, "#FFFFFF", 1.0, lockT * (dark ? 0.62 : 0.45));
        } else bez(ctx, e, growT, cCyan, 1.8 - pruneT * 0.5, growT * 0.66 * (1 - pruneT * 0.72) * alive);
        if (growT > 0.04 && growT < 0.98) { const tip = cubicPoint(e.p0, e.p1, e.p2, e.p3, growT); glow(ctx, tip.x, tip.y, 9, [[0, "#FFFFFF"], [0.35, e.win ? cCyan : cBlue], [1, "transparent"]], Math.sin(growT * Math.PI) * 0.95); }
      }
      if (lockT > 0.06) {
        const pc = edges.find(e => e.id === "PC"), cc1 = edges.find(e => e.id === "CC1");
        const getPt = pos => pos < 0.5 ? cubicPoint(pc.p0, pc.p1, pc.p2, pc.p3, pos * 2) : cubicPoint(cc1.p0, cc1.p1, cc1.p2, cc1.p3, (pos - 0.5) * 2);
        for (let q = 0; q < 3; q++) {
          const raw = ((u - 0.52) * 3.8 + q / 3) % 1, pulseA = lockT * Math.sin(raw * Math.PI), head = getPt(raw);
          path(ctx, 5, s => { const pt = getPt(clamp(raw - s * 0.022, 0, 1)); return [pt.x, pt.y]; });
          paint(ctx, null, q === 0 ? cGold : "#FFFFFF", 2.4, pulseA * 0.85);
          glow(ctx, head.x, head.y, 7, [[0, "#FFFFFF"], [0.4, q === 0 ? cGold : cCyan], [1, "transparent"]], pulseA);
        }
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i]; if (!reduced) { s.age += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= 0.94; s.vy *= 0.94; }
        const f = s.age / s.dur; if (f >= 1) { sparks.splice(i, 1); continue; }
        circ(ctx, s.x, s.y, 1.9 * (1 - f * 0.4), cDrop, null, null, (1 - f) * 0.82);
      }
      ctx.globalAlpha = 1;

      const nodeBg = dark ? "#14171D" : "#FFFFFF";
      for (const n of Object.values(N)) {
        const appearAt = n.gen === 0 ? 0 : (n.gen === 1 ? 0.21 : 0.40), popT = n.gen === 0 ? 1 : easeOutCubic((u - appearAt) / 0.09);
        if (n.role === "parent") {
          const gp = clamp(u / 0.20, 0, 1);
          if (gp < 1) circ(ctx, n.x, n.y, n.r + easeOutCubic(gp) * 20, null, cBlue, 1.8 * (1 - gp * 0.5), (1 - gp) * (0.68 + boost * 0.22));
          glow(ctx, n.x, n.y, 26 + boost * 6, [[0, dark ? "rgba(56, 189, 248, 0.55)" : "rgba(2, 132, 199, 0.32)"], [1, "transparent"]], 1, 2);
          drawDashedOrbit(ctx, n.x, n.y, n.r + 4.2, clock * 0.9, [4, 4], cBlue, 1.1, 0.42 + boost * 0.28);
          circ(ctx, n.x, n.y, n.r, cBlue, null, null, 1);
          drawHexMolecule(ctx, n.x, n.y, 5.6, clock * 0.35, "#FFFFFF", "#BAE6FD", 0.96);
        } else if (n.role === "sub") {
          const op = clamp((0.20 + popT * 0.80) * (1 - pruneT * 0.62) * alive + 0.16 * exhale, 0.15, 1), r = n.r * (0.78 + popT * 0.22), arrT = clamp((u - appearAt) / 0.14, 0, 1);
          if (arrT > 0 && arrT < 1) circ(ctx, n.x, n.y, r + arrT * 10, null, cCyan, 1.4, (1 - arrT) * 0.55);
          circ(ctx, n.x, n.y, r, nodeBg, cTeal, 1.8, op);
          circ(ctx, n.x, n.y, 2.2, cCyan, null, null, op * 0.55);
        } else if (n.role === "win") {
          const r = n.r * (0.80 + popT * 0.20 + lockT * 0.08);
          if (lockT > 0.1) glow(ctx, n.x, n.y, 22, [[0, dark ? "rgba(45, 212, 191, 0.45)" : "rgba(13, 148, 136, 0.26)"], [1, "transparent"]], lockT, 2);
          circ(ctx, n.x, n.y, r, lockT > 0.22 ? cTeal : nodeBg, cCyan, 2, clamp(0.26 + popT * 0.74 * alive + 0.22 * exhale, 0.24, 1));
          drawHexMolecule(ctx, n.x, n.y, 4.3, -clock * 0.4, lockT > 0.22 ? "#FFFFFF" : cTeal, cGold, 0.92);
        } else if (n.role === "target") {
          const r = n.r * (0.82 + popT * 0.18 + lockT * 0.10);
          if (lockT > 0.05) {
            glow(ctx, n.x, n.y, 32 + boost * 7, [[0, dark ? "rgba(52, 211, 153, 0.56)" : "rgba(13, 148, 136, 0.34)"], [0.55, dark ? "rgba(34, 211, 238, 0.18)" : "rgba(8, 145, 178, 0.12)"], [1, "transparent"]], lockT, 2);
            for (let k = 0; k < 2; k++) { const rt = clamp((u - (0.58 + k * 0.09)) / 0.24, 0, 1); if (rt > 0 && rt < 1) circ(ctx, n.x, n.y, r + easeOutCubic(rt) * 20, null, k === 0 ? cPass : cCyan, 1.8 * (1 - rt * 0.4), (1 - rt) * 0.72 * alive); }
            drawDashedOrbit(ctx, n.x, n.y, r + 5.2, -clock * 1.15, [5, 4], cPass, 1.35, lockT * (0.68 + boost * 0.28));
          }
          circ(ctx, n.x, n.y, r, nodeBg, lockT > 0.22 ? cCyan : cTeal, 2.1, clamp(0.30 + popT * 0.70 * alive + 0.24 * exhale, 0.26, 1));
          if (lockT > 0.04) circ(ctx, n.x, n.y, r, cPass, null, null, clamp(lockT * 1.15, 0, 1) * alive);
          const chkT = easeOutCubic((u - 0.545) / 0.085) * alive;
          if (chkT > 0.02) {
            ctx.save(); ctx.translate(n.x, n.y); ctx.beginPath(); ctx.moveTo(-5.2, 0.5);
            if (chkT < 0.38) { const s = chkT / 0.38; ctx.lineTo(-5.2 + 3.8 * s, 0.5 + 3.8 * s); }
            else { const s = (chkT - 0.38) / 0.62; ctx.lineTo(-1.4, 4.3); ctx.lineTo(-1.4 + 7.2 * s, 4.3 - 8.4 * s); }
            paint(ctx, null, "#FFFFFF", 2.55, alive); ctx.restore();
          }
        }
      }
      ctx.restore();
    }
    return { step, setHover(v) { if (v && !hovered && clock / CYCLE > 0.84) clock = 0.04 * CYCLE; hovered = Boolean(v); }, setPointer(nx) { ptrX = clamp(nx, 0, 1); } };
  }

  const fCanvas = $("#canvas-b-forward"), iCanvas = $("#canvas-b-inverse");
  const fCtrl = initPhotonicFunnel(fCanvas), iCtrl = initPhotonicTree(iCanvas);
  for (const [canvas, ctrl] of [[fCanvas, fCtrl], [iCanvas, iCtrl]]) {
    const card = canvas?.closest(".mChoice");
    if (!card || !ctrl) continue;
    card.addEventListener("pointerenter", () => ctrl.setHover(true));
    card.addEventListener("pointerleave", () => { ctrl.setPointer(0.5); ctrl.setHover(card.matches(":focus-visible")); });
    card.addEventListener("pointermove", e => { const r = card.getBoundingClientRect(); if (r.width) ctrl.setPointer((e.clientX - r.left) / r.width); });
    card.addEventListener("focusin", () => ctrl.setHover(true));
    card.addEventListener("focusout", () => ctrl.setHover(card.matches(":hover")));
  }

  let last = performance.now();
  (function tick(now) {
    const dt = Math.min(0.045, Math.max(0.004, (now - last) / 1000)); last = now;
    if (!document.hidden) { fCtrl?.step(dt); iCtrl?.step(dt); }
    requestAnimationFrame(tick);
  })(last);
})();
