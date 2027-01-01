(() => {
  "use strict";

  const TAU = Math.PI * 2, particles = [], effects = [];
  let spawnUntil = performance.now() + 2800, onWake = null, lastActiveT = 0, hoverGate = null, lastNow = 0, lastGeoW = 0, lastStripPulse = -Infinity;
  try { localStorage.removeItem("molscreen_fx_mode"); } catch {}

  const requestRedraw = () => onWake?.();
  const bindWake = fn => { onWake = fn; };
  const isActive = (state, now = performance.now()) => Boolean(state.ingesting || state.dispatching || now < spawnUntil || particles.length || effects.length);
  const triggerWave = (ms = 2800) => { spawnUntil = Math.max(spawnUntil, performance.now() + ms); requestRedraw(); };
  const setHoverGate = idx => { const next = idx == null ? null : Number(idx); if (hoverGate !== next) { hoverGate = next; requestRedraw(); } };

  // Shared Canvas primitives
  const paint = (ctx, fill, stroke, lw, alpha) => {
    if (alpha != null) ctx.globalAlpha = alpha;
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; if (lw != null) ctx.lineWidth = lw; ctx.stroke(); }
  };
  const grad = (ctx, x0, y0, x1, y1, stops) => { const g = ctx.createLinearGradient(x0, y0, x1, y1); for (const [o, c] of stops) g.addColorStop(o, c); return g; };
  const circ = (ctx, x, y, r, f, s, lw, a) => { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); paint(ctx, f, s, lw, a); };
  const ring = (ctx, x, y, rx, ry, s, lw, a, f) => { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); paint(ctx, f, s, lw, a); };
  const line = (ctx, x0, y0, x1, y1, s, lw, a) => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); paint(ctx, null, s, lw, a); };
  const path = (ctx, n, fn, close = false) => {
    ctx.beginPath();
    for (let i = 0; i <= n; i++) { const [x, y] = fn(i); i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
    if (close) ctx.closePath();
  };

  function smoothHalfWidth(geo, y) {
    if (y <= geo.yMouth) return geo.mouthHalfW;
    if (y >= geo.ySpout) return geo.spoutHalfW;
    const knots = [{ y: geo.yMouth, hw: geo.mouthHalfW }, ...geo.gates.map(g => ({ y: g.y, hw: g.halfW * 0.95 })), { y: geo.ySpout, hw: geo.spoutHalfW }];
    for (let i = 0; i < knots.length - 1; i++) {
      const a = knots[i], b = knots[i + 1];
      if (y >= a.y && y <= b.y) { const t = (y - a.y) / Math.max(1, b.y - a.y); return a.hw + (b.hw - a.hw) * t * t * (3 - 2 * t); }
    }
    return geo.spoutHalfW;
  }

  const pushEffect = (kind, x, y, p1 = 0, p2 = 0, color = "") => {
    if (effects.length < 160) effects.push({ kind, x, y, p1, p2, color, age: 0, dur: kind === "boltRing" ? 0.52 : kind === "spark" ? 0.58 : 0.72 });
  };
  const recordTrail = (p, x, y) => { p.trailX[p.trailPtr] = x; p.trailY[p.trailPtr] = y; p.trailPtr = (p.trailPtr + 1) % 10; if (p.trailLen < 10) p.trailLen++; };

  function spawnParticle(geo, state, highIntensity) {
    let dropGate = -1, cachedHit = false;
    for (let i = 0; i < geo.gates.length; i++) {
      const g = geo.gates[i], reuseP = state.reusedByStage?.[i] > 0 ? Math.max(0.16, g.fastProb) : (g.qc && (highIntensity || state.isDraft) ? 0.20 : 0);
      if (reuseP > 0 && Math.random() < reuseP) cachedHit = true;
    }
    if (!cachedHit) for (let i = 0; i < geo.gates.length; i++) if (Math.random() > geo.gates[i].passProb) { dropGate = i; break; }
    const isHero = !cachedHit && dropGate === -1 && Math.random() < 0.34;
    return {
      y: -22 - Math.random() * 36, x: geo.srcX, lane: (Math.random() * 2 - 1) * 0.88,
      spin: (Math.random() < 0.5 ? -1 : 1) * (1.2 + Math.random() * 2.2), rot: Math.random() * TAU, speedMul: 0.78 + Math.random() * 0.56,
      size: isHero ? (5.2 + Math.random() * 1.6) : cachedHit ? 3.2 : (1.9 + Math.random() * 1.3),
      hero: isHero, cachedHit, dropGate, rejected: false, rejAge: 0, vx: 0, vyRej: 0, gravity: 0,
      trailX: new Float32Array(10), trailY: new Float32Array(10), trailLen: 0, trailPtr: 0
    };
  }

  function drawHexMolecule(ctx, x, y, r, rot, mainColor, accentColor, alpha) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    circ(ctx, 0, 0, r * 1.85, mainColor, null, null, alpha * 0.24);
    path(ctx, 5, k => [Math.cos((k * TAU) / 6) * r, Math.sin((k * TAU) / 6) * r], true);
    paint(ctx, null, mainColor, Math.max(1.25, r * 0.26), alpha * 0.95);
    circ(ctx, 0, 0, r * 0.5, null, mainColor, 1.0, alpha * 0.58);
    circ(ctx, r, 0, Math.max(1.5, r * 0.30), accentColor, null, null, alpha);
    ctx.restore();
  }

  function drawChamberOptical(ctx, geo, dark, t, highIntensity, spawning) {
    const { cx, srcX, yMouth, ySpout, mouthHalfW } = geo, spanY = ySpout - yMouth, steps = 44;
    const bodyGrad = grad(ctx, 0, yMouth, 0, ySpout, dark
      ? [[0, "rgba(45, 212, 191, 0.07)"], [0.55, "rgba(20, 184, 166, 0.11)"], [1, "rgba(56, 189, 248, 0.20)"]]
      : [[0, "rgba(13, 148, 136, 0.05)"], [0.55, "rgba(13, 148, 136, 0.09)"], [1, "rgba(2, 132, 199, 0.15)"]]);
    ctx.beginPath();
    for (let s = 0; s <= steps; s++) { const y = yMouth + (s / steps) * spanY, hw = smoothHalfWidth(geo, y); s === 0 ? ctx.moveTo(cx - hw, y) : ctx.lineTo(cx - hw, y); }
    for (let s = steps; s >= 0; s--) { const y = yMouth + (s / steps) * spanY; ctx.lineTo(cx + smoothHalfWidth(geo, y), y); }
    ctx.closePath(); ctx.fillStyle = bodyGrad; ctx.fill();

    for (let lane = -0.66; lane <= 0.67; lane += 0.33) {
      path(ctx, 28, s => { const f = s / 28, y = yMouth + f * spanY; return [cx + lane * smoothHalfWidth(geo, y) * 0.82 + Math.sin(f * 5 - t * 2.2 + lane * 3) * 3.5, y]; });
      paint(ctx, null, dark ? "rgba(94, 234, 212, 0.09)" : "rgba(13, 148, 136, 0.08)", 1.2);
    }
    for (const side of [-1, 1]) for (const inset of [0, 3]) {
      path(ctx, steps, s => { const y = yMouth + (s / steps) * spanY; return [cx + side * (smoothHalfWidth(geo, y) - inset), y]; });
      paint(ctx, null, dark ? "rgba(94, 234, 212, 0.42)" : "rgba(13, 148, 136, 0.32)", inset ? 0.8 : 2);
    }
    for (let b = -2; b <= 2; b++) {
      ctx.beginPath(); ctx.moveTo(srcX + b * 5, 0);
      ctx.bezierCurveTo(srcX + b * 8, yMouth * 0.55, cx + b * mouthHalfW * 0.22, yMouth * 0.42, cx + b * mouthHalfW * 0.28, yMouth);
      paint(ctx, null, dark ? `rgba(45, 212, 191, ${b === 0 ? 0.42 : 0.17})` : `rgba(13, 148, 136, ${b === 0 ? 0.34 : 0.14})`, b === 0 ? 2.2 : 1.1);
    }
    if (!spawning && !particles.length) return;
    const scanY = yMouth + ((t * (highIntensity ? 0.55 : 0.24)) % 1) * spanY, scanHW = smoothHalfWidth(geo, scanY);
    line(ctx, cx - scanHW, scanY, cx + scanHW, scanY,
      grad(ctx, cx - scanHW, scanY, cx + scanHW, scanY, [[0, "transparent"], [0.5, dark ? "rgba(94, 234, 212, 0.34)" : "rgba(13, 148, 136, 0.24)"], [1, "transparent"]]),
      2, spawning ? 1 : Math.min(1, particles.length / 25));
    ctx.globalAlpha = 1;
  }

  function renderFrame(ctx, geo, state) {
    const now = performance.now(), dt = (lastNow && now - lastNow < 250) ? Math.min(0.042, Math.max(0.004, (now - lastNow) / 1000)) : 0.016;
    lastNow = now;
    if (Math.abs(geo.w - lastGeoW) > 2) { lastGeoW = geo.w; particles.forEach(p => { p.trailLen = 0; }); }
    const dark = Boolean(state.dark), highIntensity = Boolean(state.ingesting || state.dispatching), spawning = highIntensity || now < spawnUntil;
    if (isActive(state, now)) lastActiveT = now / 1000;
    const t = lastActiveT, cPrimary = dark ? "#2DD4BF" : "#0D9488", cBright = dark ? "#67E8F9" : "#0891B2", cGold = dark ? "#FBBF24" : "#D97706", cDrop = dark ? "#FB7185" : "#E11D48";

    ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
    if (spawning) {
      const target = highIntensity ? 190 : 120, emit = Math.min(target - particles.length, Math.ceil(target * dt * 1.8));
      for (let i = 0; i < emit; i++) particles.push(spawnParticle(geo, state, highIntensity));
    }

    const baseSpeed = highIntensity ? 215 : 162;
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i], prevY = p.y;
      if (!p.rejected) {
        p.y += baseSpeed * p.speedMul * (p.cachedHit ? 2.75 : 1.0) * dt; p.rot += p.spin * dt;
        if (p.y < geo.yMouth) {
          const u = Math.max(0, Math.min(1, (p.y + 24) / Math.max(1, geo.yMouth + 24))), s = u * u * (3 - 2 * u);
          p.x = geo.srcX + (geo.cx - geo.srcX) * s + p.lane * geo.mouthHalfW * 0.58 * s;
        } else {
          const hw = smoothHalfWidth(geo, p.y);
          p.x = p.cachedHit ? geo.cx + p.lane * Math.min(26, hw * 0.30) : geo.cx + p.lane * (hw - 10);
          for (let gIdx = 0; gIdx < geo.gates.length; gIdx++) {
            const gate = geo.gates[gIdx];
            if (prevY < gate.y && p.y >= gate.y) {
              if (p.cachedHit) { if (Math.random() < 0.45) pushEffect("boltRing", p.x, gate.y, 26, 0, cGold); }
              else if (p.dropGate === gIdx) {
                p.rejected = true; const side = p.x >= geo.cx ? 1 : -1;
                p.vx = side * (115 + Math.random() * 95); p.vyRej = 28 + Math.random() * 35; p.gravity = 190;
                if (Math.random() < (highIntensity ? 0.55 : 0.35)) pushEffect("spark", p.x, gate.y, side, gIdx, cDrop);
                break;
              } else if (Math.random() < (highIntensity ? 0.24 : 0.08)) pushEffect("scan", geo.cx, gate.y, gate.halfW, gIdx, cBright);
            }
          }
        }
        if (!p.rejected && p.y >= geo.ySpout) {
          if ((p.hero || p.cachedHit) && (highIntensity || state.isDraft || state.acceptedCount > 0)) {
            pushEffect("spoutPulse", geo.cx, geo.ySpout, 54, 0, p.cachedHit ? cGold : cBright);
            if (now - lastStripPulse > 680) {
              lastStripPulse = now;
              document.getElementById("spoutMolStrip")?.animate([
                { boxShadow: `0 -10px 26px -12px ${dark ? "rgba(45,212,191,0.45)" : "rgba(13,148,136,0.32)"}` },
                { boxShadow: "0 -2px 24px -18px transparent" }
              ], { duration: 660, easing: "ease-out" });
            }
          }
          spawning ? (particles[i] = spawnParticle(geo, state, highIntensity)) : particles.splice(i, 1); continue;
        }
      } else {
        p.rejAge += dt; p.x += p.vx * dt; p.vyRej += p.gravity * dt; p.y += p.vyRej * dt;
        if (p.rejAge >= 0.62) { spawning ? (particles[i] = spawnParticle(geo, state, highIntensity)) : particles.splice(i, 1); continue; }
      }
      recordTrail(p, p.x, p.y);
    }

    drawChamberOptical(ctx, geo, dark, t, highIntensity, spawning);
    geo.gates.forEach((gate, idx) => {
      if (hoverGate === idx) {
        const rx = gate.halfW + 6, ry = Math.max(7, rx * 0.085);
        ring(ctx, geo.cx, gate.y, rx, ry, cBright, 2.2, 0.85);
        ring(ctx, geo.cx, gate.y, rx + 8, ry + 5, null, null, dark ? 0.16 : 0.11, cBright);
      }
      const waitN = state.waitingByStage?.[idx] || 0;
      if (waitN > 0) {
        const ringY = gate.y - 20, ringRx = gate.halfW * 0.84, ringRy = 6.5, dots = Math.min(28, 12 + Math.round(Math.log10(waitN + 1) * 6));
        ring(ctx, geo.cx, ringY, ringRx, ringRy, cGold, 1.2, 0.45);
        for (let d = 0; d < dots; d++) {
          const ang = t * 1.65 + (d * TAU) / dots;
          circ(ctx, geo.cx + Math.cos(ang) * ringRx, ringY + Math.sin(ang) * ringRy, 2.3, d % 3 === 0 ? cBright : cGold, null, null, 0.55 + 0.42 * Math.sin(ang));
        }
      }
    });
    ctx.globalAlpha = 1;

    for (const p of particles) {
      const fade = p.rejected ? Math.max(0, 1 - p.rejAge / 0.62) : (p.y < 0 ? Math.max(0, (p.y + 26) / 26) : 1);
      if (fade <= 0.02) continue;
      const baseAlpha = Math.min(1, fade * 0.88 * (hoverGate !== null && p.dropGate === hoverGate && p.rejected ? 1.25 : 1.0));
      const col = p.cachedHit ? cGold : p.rejected ? cDrop : p.hero ? cBright : cPrimary;
      if (p.trailLen >= 2) {
        ctx.beginPath();
        for (let k = 0, px0 = 0, py0 = 0; k < p.trailLen; k++) {
          const idx = (p.trailPtr + 10 - p.trailLen + k) % 10, tx = p.trailX[idx], ty = p.trailY[idx];
          (k === 0 || Math.hypot(tx - px0, ty - py0) > 45) ? ctx.moveTo(tx, ty) : ctx.lineTo(tx, ty);
          px0 = tx; py0 = ty;
        }
        paint(ctx, null, col, p.cachedHit ? 2.6 : Math.max(1.0, p.size * 0.48), baseAlpha * (p.cachedHit ? 0.82 : 0.42));
      }
      if (p.cachedHit) { line(ctx, p.x, p.y - 14, p.x, p.y + 4, cGold, 2.5, Math.min(1, baseAlpha * 1.15)); circ(ctx, p.x, p.y + 2, 2.3, "#FFFFFF"); }
      else if (p.hero && !p.rejected) drawHexMolecule(ctx, p.x, p.y, p.size, p.rot, cBright, cGold, baseAlpha);
      else { const r = p.size * (p.rejected ? 0.85 : 1); circ(ctx, p.x, p.y, r * 2.1, col, null, null, baseAlpha * 0.28); circ(ctx, p.x, p.y, r, col, null, null, baseAlpha); }
    }

    for (let i = effects.length - 1; i >= 0; i--) {
      const e = effects[i]; e.age += dt;
      const f = e.age / e.dur; if (f >= 1) { effects.splice(i, 1); continue; }
      const inv = 1 - f;
      if (e.kind === "scan") {
        const span = e.p1 * (0.45 + 0.58 * f);
        line(ctx, e.x - span, e.y, e.x + span, e.y, grad(ctx, e.x - span, e.y, e.x + span, e.y, [[0, "transparent"], [0.25, e.color], [0.5, "#FFFFFF"], [0.75, e.color], [1, "transparent"]]), 2.2 * inv + 0.8, inv * 0.72);
      } else if (e.kind === "boltRing") ring(ctx, e.x, e.y, 4 + e.p1 * f, 2 + 8 * f, e.color, 2.0 * inv, inv * 0.85);
      else if (e.kind === "spark") for (let k = 0; k < 4; k++) {
        const ang = (e.p1 > 0 ? 0 : Math.PI) + (k - 1.5) * 0.42, r0 = 4 + f * 20, r1 = r0 + 6 * inv;
        line(ctx, e.x + Math.cos(ang) * r0, e.y + Math.sin(ang) * r0, e.x + Math.cos(ang) * r1, e.y + Math.sin(ang) * r1, e.color, 1.5, inv * 0.78);
      } else if (e.kind === "spoutPulse") {
        ring(ctx, e.x, e.y, 8 + e.p1 * f, 3 + 14 * f, e.color, 2.0 * inv, inv * 0.7);
        ctx.globalAlpha = inv * 0.36;
        for (const side of [-1, 0, 1]) { ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.quadraticCurveTo(e.x + side * 18, e.y + 18, e.x + side * 68 * f, e.y + (geo.h - e.y) * Math.min(1, f * 1.15)); ctx.stroke(); }
      }
    }

    const pulseR = 22 + (highIntensity ? 12 : 6) * (0.5 + 0.5 * Math.sin(t * (highIntensity ? 6.5 : 2.4)));
    const spoutGlow = ctx.createRadialGradient(geo.cx, geo.ySpout, 0, geo.cx, geo.ySpout, pulseR);
    for (const [o, c] of [[0, dark ? "rgba(255, 255, 255, 0.70)" : "rgba(255, 255, 255, 0.85)"], [0.28, cBright], [0.62, cPrimary], [1, "transparent"]]) spoutGlow.addColorStop(o, c);
    circ(ctx, geo.cx, geo.ySpout, pulseR, spoutGlow, null, null, highIntensity ? 0.56 : 0.36);
    ctx.restore();
    return isActive(state, now);
  }

  window.MolScreenFunnelFX = { triggerWave, triggerSurge: triggerWave, requestRedraw, bindWake, isActive, setHoverGate, renderFrame };
})();
