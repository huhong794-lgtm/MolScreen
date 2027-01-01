import csv, hashlib, html, json, math, os, re, shutil, sqlite3, tempfile
from contextlib import closing
from functools import lru_cache
from pathlib import Path
from django.conf import settings
from django.http import FileResponse, HttpResponse, JsonResponse
from django.urls import path
import agent, catalog, dft_reference, fullsources, hpc, native_core
import phase_properties, property_methods as methods, qc_vault, rdkit_worker, remote_dispatch

BASE = Path(__file__).resolve().parent
ASSETS = BASE / "web"
EXAMPLES = BASE / "examples"
LIBRARIES = BASE / "libraries"
CATALOG = json.loads((LIBRARIES / "catalog.json").read_text(encoding="utf-8"))
PRESETS = ["available", "ether_tpsa", "ether", "hydration", "molwt", "gap", "atoms", "mbis"]
MAX_UPLOAD = 128 * 1024 * 1024
_PALETTES = {
    "dark": {0: (0.87, 0.95, 0.94), 1: (0.76, 0.88, 0.86), 6: (0.87, 0.95, 0.94), 7: (0.46, 0.76, 1.00), 8: (1.00, 0.48, 0.45),
             9: (0.45, 0.92, 0.72), 15: (1.00, 0.70, 0.32), 16: (0.98, 0.84, 0.34), 17: (0.42, 0.90, 0.62), 35: (0.88, 0.56, 0.42), 53: (0.78, 0.54, 0.96)},
    "light": {0: (0.10, 0.23, 0.26), 1: (0.30, 0.45, 0.47), 6: (0.10, 0.23, 0.26), 7: (0.13, 0.42, 0.82), 8: (0.85, 0.21, 0.24),
              9: (0.08, 0.62, 0.44), 15: (0.84, 0.45, 0.08), 16: (0.74, 0.56, 0.06), 17: (0.09, 0.60, 0.36)},
}
_CHEM_SPACE = (("mw", "分子量分布 (MW)", "g/mol", {"mol_wt", "MolWt"}),
               ("logp", "脂水分配系数 (Crippen log P)", "1", {"crippen_logp", "MolLogP", "XLogP"}),
               ("tpsa", "拓扑极性表面积 (TPSA)", "A^2", {"tpsa", "TPSA", "topological_polar_surface_area"}))
_RDKIT_DEFAULTS = (("mw", "分子量 (MW)", "g/mol"), ("logp", "脂水分配系数 (LogP)", "1"),
                   ("tpsa", "极性表面积 (TPSA)", "A^2"), ("atoms", "重原子数", "1"), ("rings", "环数", "1"))
_POST_OPS = {"create", "collect", "retry", "pause", "resume", "worker_settings", "worker_key", "dispatch", "stop_dispatch"}
_PROJECT_OPS = {"create", "collect", "retry", "pause", "resume", "project", "progress", "tasks", "report",
                "molecules", "distributions", "figure_data", "dispatch", "stop_dispatch", "dispatch_progress"}
_ASSET_MIME = {"index.html": "text/html", "main.js": "application/javascript",
               "funnel_fx.js": "application/javascript", "style.css": "text/css", "favicon.svg": "image/svg+xml"}

def publish_project(staged, project): staged.rename(project) if os.name == "nt" else os.link(staged, project)
@lru_cache(maxsize=1)
def _rdkit():
    try:
        from rdkit import Chem
        from rdkit.Chem import Crippen, Descriptors, rdDepictor, rdMolDescriptors
        from rdkit.Chem.Draw import rdMolDraw2D
        return Chem, Crippen, Descriptors, rdDepictor, rdMolDescriptors, rdMolDraw2D
    except ImportError: return None
@lru_cache(maxsize=128)
def _smarts_pattern(smarts):
    rk = _rdkit()
    return rk[0].MolFromSmarts(smarts) if rk and smarts else None
def _clean_mol(smiles):
    rk = _rdkit()
    mol = rk[0].MolFromSmiles(smiles) if rk and smiles else None
    if mol is not None:
        for atom in mol.GetAtoms(): atom.SetAtomMapNum(0)
    return mol
@lru_cache(maxsize=4096)
def _mol_props(smiles):
    rk, mol = _rdkit(), _clean_mol(smiles)
    if not rk or mol is None: return {"valid": False}
    _, Crippen, Descriptors, _, rdMolDescriptors, _ = rk
    return {"valid": True, "mw": round(float(Descriptors.MolWt(mol)), 2), "logp": round(float(Crippen.MolLogP(mol)), 2),
            "tpsa": round(float(rdMolDescriptors.CalcTPSA(mol)), 2), "atoms": int(mol.GetNumHeavyAtoms()),
            "rings": int(rdMolDescriptors.CalcNumRings(mol)), "formula": rdMolDescriptors.CalcMolFormula(mol)}
def _fallback_svg(w, h, theme, label):
    fg, stroke = ("#8ab4b0", "#24474d") if theme == "dark" else ("#5c7a7d", "#d5e3e0")
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">'
            f'<rect x="8" y="8" width="{w-16}" height="{h-16}" rx="10" fill="none" stroke="{stroke}" stroke-dasharray="4 4"/>'
            f'<text x="{w/2}" y="{h/2+4}" text-anchor="middle" fill="{fg}" font-family="system-ui,sans-serif" font-size="12">{html.escape(label)}</text></svg>')
@lru_cache(maxsize=2048)
def render_structure_svg(smiles, theme="light", smarts="", size="sm"):
    w, h = (440, 300) if size == "lg" else (220, 150)
    rk = _rdkit()
    if not smiles: return _fallback_svg(w, h, theme, "无 SMILES 结构")
    if not rk: return _fallback_svg(w, h, theme, "未加载 RDKit 绘图组件")
    if (mol := _clean_mol(smiles)) is None: return _fallback_svg(w, h, theme, "SMILES 无法解析")
    Chem, _, _, rdDepictor, _, rdMolDraw2D = rk
    mol = Chem.Mol(mol)
    rdDepictor.Compute2DCoords(mol)
    drawer = rdMolDraw2D.MolDraw2DSVG(w, h)
    opts = drawer.drawOptions()
    opts.clearBackground, opts.bondLineWidth, opts.padding = False, (2.1 if size == "lg" else 1.75), 0.08
    opts.updateAtomPalette(_PALETTES["dark" if theme == "dark" else "light"])
    atoms, bonds, ac, bc = [], [], {}, {}
    if pat := (_smarts_pattern(smarts) if smarts else None):
        matches = mol.GetSubstructMatches(pat, useChirality=True)
        atoms = sorted({a for m in matches for a in m})
        bonds = sorted({b.GetIdx() for m in matches for i, a in enumerate(m) for c in m[i + 1:] if (b := mol.GetBondBetweenAtoms(a, c)) is not None})
        hc = (0.18, 0.84, 0.68, 0.30) if theme == "dark" else (0.07, 0.68, 0.54, 0.22)
        ac, bc = {a: hc for a in atoms}, {b: hc for b in bonds}
    drawer.DrawMolecule(mol, highlightAtoms=atoms, highlightAtomColors=ac, highlightBonds=bonds, highlightBondColors=bc)
    drawer.FinishDrawing()
    return drawer.GetDrawingText()

def _build_distribution(pairs, rule=None, bins_count=20):
    clean = [(float(v), bool(p)) for v, p in pairs if v is not None and math.isfinite(float(v))]
    if not clean: return None
    vals = sorted(v for v, _ in clean)
    n, passed_n, lo, hi, mean_v, mid = len(vals), sum(1 for _, p in clean if p), vals[0], vals[-1], sum(vals) / len(vals), len(vals) // 2
    base = {"count": n, "passedCount": passed_n, "rejectedCount": n - passed_n, "meanVal": round(mean_v, 4),
            "medianVal": round(vals[mid] if n % 2 else (vals[mid - 1] + vals[mid]) / 2.0, 4)}
    if rule and rule.get("unit") == "0/1":
        bins = [{"label": lbl, "x0": x, "x1": x, "passed": (bp := sum(1 for v, p in clean if cond(v) and p)),
                 "rejected": (br := sum(1 for v, p in clean if cond(v) and not p)), "total": bp + br}
                for lbl, x, cond in (("未命中 / 0", 0, lambda v: v < 0.5), ("命中 / 1", 1, lambda v: v >= 0.5))]
        return {"kind": "binary", **base, "minVal": lo, "maxVal": hi, "bins": bins}
    dom_lo, dom_hi = lo, hi
    if rule:
        rmin, rmax, pad_lim = rule.get("min"), rule.get("max"), max((hi - lo) * 2.2, abs(mean_v) * 1.5, 10.0)
        if rmin is not None and math.isfinite(rmin) and lo - pad_lim <= rmin < dom_lo: dom_lo = float(rmin)
        if rmax is not None and math.isfinite(rmax) and dom_hi < rmax <= hi + pad_lim: dom_hi = float(rmax)
    pad = max(abs(dom_lo) * 0.1, 1.0) if dom_hi <= dom_lo else (dom_hi - dom_lo) * 0.03
    dom_lo, dom_hi, step = dom_lo - pad, dom_hi + pad, (dom_hi - dom_lo + 2 * pad) / bins_count
    bins = [{"x0": round(dom_lo + b * step, 5), "x1": round(dom_lo + (b + 1) * step, 5), "passed": 0, "rejected": 0, "total": 0} for b in range(bins_count)]
    for v, p in clean:
        b = bins[min(bins_count - 1, max(0, int((v - dom_lo) / step)))]
        b["total"] += 1
        b["passed" if p else "rejected"] += 1
    return {"kind": "histogram", **base, "minVal": round(lo, 4), "maxVal": round(hi, 4), "domain": [round(dom_lo, 5), round(dom_hi, 5)], "bins": bins}
def _has_table(db, name): return bool(db.execute("SELECT 1 FROM sqlite_master WHERE name=?", (name,)).fetchone())
def _mol_rows(db, sql): return [{**dict(r), "props": _mol_props(r["smiles"])} for r in db.execute(sql)]
def _mol_counts(db, with_stream=True):
    counts = dict(db.execute("SELECT state,count(*) FROM mol GROUP BY state"))
    stream = {s: (p or 0, r or 0, iv or 0) for s, p, r, iv in db.execute("SELECT stage, passed, rejected, invalid FROM stream_stats")} if with_stream and _has_table(db, "stream_stats") else {}
    for k, idx in (("rejected", 1), ("invalid", 2)):
        if tot := sum(v[idx] for v in stream.values()): counts[k] = counts.get(k, 0) + tot
    return counts, stream
def _stage_stats(db, rules, *, with_details=False):
    """Unified stage funnel counts + stream_stats aggregation shared by details() and figure_data()."""
    counts, stream = _mol_counts(db)
    if with_details:
        outcomes = {i: (n, y or 0, u or 0) for i, n, y, u in db.execute("SELECT stage,count(*),sum(passed),sum(origin LIKE 'QC-Vault@%' OR origin LIKE 'THEMol/MBIS@%') FROM history GROUP BY stage")}
        estimates = dict(db.execute("SELECT stage,count(*) FROM history WHERE origin='Joback 估算' GROUP BY stage")) if any(r["source"] == "phase" for r in rules) else {}
        tasks = {i: (t, d) for i, t, d in db.execute("SELECT stage,count(*),count(receipt) FROM task GROUP BY stage")}
    else:
        outcomes = {i: (n, y or 0, 0) for i, n, y in db.execute("SELECT stage,count(*),sum(passed) FROM history GROUP BY stage")}
        estimates, tasks = {}, {}
    by_st = {(s, st): c for s, st, c in db.execute("SELECT stage, state, count(*) FROM mol WHERE state IN ('waiting','failed','invalid','missing') GROUP BY stage, state")}
    stages = []
    for i, rule in enumerate(rules):
        n, yes, reused = outcomes.get(i, (0, 0, 0))
        sp, sr, si = stream.get(i, (0, 0, 0))
        yes_t, rej_t = yes + sp, (n - yes) + sr
        wn, fn, mn, inv = by_st.get((i, "waiting"), 0), by_st.get((i, "failed"), 0), by_st.get((i, "missing"), 0), by_st.get((i, "invalid"), 0) + si
        rec = dict(passed=yes_t, rejected=rej_t, waiting=wn, failed=fn, invalid=inv, missing=mn, entered=yes_t + rej_t + wn + fn + inv + mn)
        if with_details:
            ct, cd = tasks.get(i, (0, 0))
            rec.update(rule=rule, reused=reused, computeTotal=ct, computeDone=cd, estimated=estimates.get(i, 0))
        else:
            rec.update(stage=i, field=rule.get("field", f"stage_{i+1}"), name=rule.get("name", f"阶段 {i+1}"), unit=rule.get("unit", ""), min=rule.get("min"), max=rule.get("max"))
        stages.append(rec)
    return counts, stages, sum(counts.values())

def details(path):
    with closing(agent.connect(path)) as db:
        db.execute("BEGIN")
        rules, (source, fmt) = agent.get_rules(db), db.execute("SELECT source,format FROM meta").fetchone()
        counts, stages, _ = _stage_stats(db, rules, with_details=True)
        rows = _mol_rows(db, "SELECT id,smiles,state,stage,note FROM mol ORDER BY rowid LIMIT 30")
        spout_rows = _mol_rows(db, "SELECT id,smiles,state,stage,note FROM mol WHERE state='accepted' ORDER BY rowid LIMIT 8") or rows[:8]
        ing, reused_total, themol_db = fullsources.status(db), sum(s["reused"] for s in stages), dft_reference.DATABASE
        mbis = [{"stage": i, "name": s["rule"]["name"], "reused": s["reused"], "entered": s["entered"], "waiting": s["waiting"]} for i, s in enumerate(stages) if dft_reference.supports(s["rule"])]
        return dict(aiPick=json.loads(db.execute("SELECT options FROM ai_selection").fetchone()[0]) if _has_table(db, "ai_selection") else None,
            name=path.stem, source=Path(source).name, format=fmt, counts=counts, stages=stages, rows=rows, spoutMols=spout_rows, ingestion=ing, dataset=rules.dataset,
            expectedTotal=fullsources.expected_for(ing["key"], ing.get("row_limit") or 0) if ing else None,
            smartsHint=next((r.get("params", {}).get("smarts", "") for r in rules if r.get("field") == "smarts_match" and r.get("params", {}).get("smarts")), ""),
            qcVault={**qc_vault.vault_summary(), "hasVaultStage": any(qc_vault.supports(s["rule"]) for s in stages), "reusedTotal": reused_total},
            themolAcceleration={"hasMbisStage": bool(mbis), "reusedTotal": reused_total, "mbisStages": mbis, "referenceCount": dft_reference.reference_count(),
                                "fullTargetCount": fullsources.EXPECTED["themol_mbis"], "revision": dft_reference.REVISION[:8], "dbSizeMB": round(themol_db.stat().st_size / 1e6, 2) if themol_db.is_file() else 0},
            dispatch=remote_dispatch.dispatch_status(path), hpc=hpc.selected(db))
def molecules_data(path, query):
    state, stage_raw, q = (query.get("state") or "all").strip(), (query.get("stage") or "").strip(), (query.get("q") or "").strip()[:120]
    offset, limit = max(0, int(query.get("offset") or 0)), min(60, max(1, int(query.get("limit") or 24)))
    filters = [
        ("m.state = ?", [state]) if state in {"accepted", "rejected", "waiting", "failed", "invalid", "missing"} else None,
        ("m.id = ?", [query["id"]]) if query.get("id") else None,
        ("(m.stage = ? OR EXISTS (SELECT 1 FROM history h WHERE h.mol = m.id AND h.stage = ?))", [int(stage_raw)] * 2) if stage_raw != "" else None,
        ("(m.id LIKE ? OR m.smiles LIKE ? OR m.note LIKE ?)", [f"%{q}%"] * 3) if q else None,
    ]
    active = [f for f in filters if f]
    where_sql, params = ((" WHERE " + " AND ".join(c for c, _ in active)) if active else ""), [v for _, ps in active for v in ps]
    with closing(agent.connect(path)) as db:
        db.execute("BEGIN")
        rules = agent.get_rules(db)
        total = db.execute("SELECT count(*) FROM mol m" + where_sql, params).fetchone()[0]
        raw_rows = db.execute("SELECT m.id, m.smiles, m.state, m.stage, m.note, m.attrs FROM mol m" + where_sql + " ORDER BY m.rowid LIMIT ? OFFSET ?",
                              [*params, limit, offset]).fetchall()
        mids = [r["id"] for r in raw_rows]
        hist_map = {mid: [] for mid in mids}
        if mids:
            for h in db.execute(f"SELECT mol, stage, value, origin, passed FROM history WHERE mol IN ({','.join('?' for _ in mids)}) ORDER BY stage", mids):
                idx = h["stage"]
                info = rules[idx] if 0 <= idx < len(rules) else {}
                hist_map[h["mol"]].append({"stage": idx, "name": info.get("name", f"阶段 {idx+1}"), "unit": info.get("unit", ""),
                                           "value": float(h["value"]), "passed": bool(h["passed"]), "origin": methods.display_origin(rules, idx, h["origin"])})
        items = []
        for r in raw_rows:
            d = dict(r)
            d["props"], attrs = _mol_props(d["smiles"]), json.loads(d.pop("attrs"))
            if rules.dataset == "qm9": d["qm9"] = methods.qm9_summary(attrs)
            if key := qc_vault.canonical_smiles(r["smiles"]): d["purchase"] = catalog.purchase(catalog.attributes(db, rules, key, attrs), key)
            d["history"] = hist_map.get(d["id"], [])
            items.append(d)
        return {"total": total, "offset": offset, "limit": limit, "items": items}
def distributions_data(path):
    with closing(agent.connect(path)) as db:
        db.execute("BEGIN")
        rules, rk = list(agent.get_rules(db)), _rdkit()
        sample_props = [(r["smiles"], r["state"], p) for r in db.execute("SELECT smiles, state FROM mol WHERE smiles != '' ORDER BY rowid LIMIT 160") if (p := _mol_props(r["smiles"])).get("valid")]
        stage_dists = []
        for i, rule in enumerate(rules):
            total_hist = db.execute("SELECT count(*) FROM history WHERE stage = ?", (i,)).fetchone()[0]
            if total_hist > 0:
                pairs = (db.execute("SELECT value, passed FROM history WHERE stage = ?", (i,)).fetchall() if total_hist <= 40000
                         else db.execute("SELECT value, passed FROM history WHERE stage = ? AND (rowid % ?) = 0", (i, max(1, total_hist // 30000))).fetchall())
                stage_dists.append({"stage": i, "rule": rule, "mode": "history", "totalCount": total_hist, "sampleCount": len(pairs), "dist": _build_distribution(pairs, rule)})
            elif rule.get("source") == "rdkit" and sample_props and rk:
                rmin, rmax, preview = rule.get("min", -math.inf), rule.get("max", math.inf), []
                for smi, _, _ in sample_props:
                    try: val = rdkit_worker.descriptor(rdkit_worker.parse_molecule(smi), rule)
                    except (ValueError, RuntimeError, OverflowError): continue
                    preview.append((val, bool(native_core.within(val, rmin, rmax))))
                stage_dists.append({"stage": i, "rule": rule, "mode": "preview" if preview else "empty", "totalCount": 0,
                                    "sampleCount": len(preview), "dist": _build_distribution(preview, rule) if preview else None})
            else: stage_dists.append({"stage": i, "rule": rule, "mode": "empty", "totalCount": 0, "sampleCount": 0, "dist": None})
        chem_space = []
        for key, title, unit, fields in (_CHEM_SPACE if sample_props else ()):
            matched = next((r for r in rules if r.get("field") in fields), None)
            rmin, rmax = (matched.get("min", -math.inf), matched.get("max", math.inf)) if matched else (-math.inf, math.inf)
            pairs = [(p[key], bool(native_core.within(p[key], rmin, rmax)) if matched else (st != "rejected")) for _, st, p in sample_props]
            chem_space.append({"key": key, "name": title, "unit": unit, "rule": matched, "sampleCount": len(pairs), "dist": _build_distribution(pairs, matched)})
        profile = None
        if sample_props:
            avg = lambda k, nd: round(sum(p[k] for _, _, p in sample_props) / len(sample_props), nd)
            profile = {"sampleCount": len(sample_props), "avgMw": avg("mw", 1), "avgLogp": avg("logp", 2), "avgTpsa": avg("tpsa", 1), "avgAtoms": avg("atoms", 1), "avgRings": avg("rings", 2)}
        return {"stages": stage_dists, "chemicalSpace": chem_space, "profile": profile}
def figure_data(path, query):
    scope = (query.get("scope") or "accepted").strip().lower()
    if scope not in {"accepted", "all"}: scope = "accepted"
    try: limit = min(2500, max(50, int(query.get("limit") or 1500)))
    except (TypeError, ValueError): limit = 1500
    with closing(agent.connect(path)) as db:
        db.execute("BEGIN")
        rules = list(agent.get_rules(db))
        _, stages, total_mols = _stage_stats(db, rules)
        metrics, stage_keys, used = [], [], set()
        for i, rule in enumerate(rules):
            mk = base_k if (base_k := str(rule.get("field") or f"stage_{i+1}")) not in used else f"{base_k}_s{i+1}"
            used.add(mk)
            stage_keys.append(mk)
            if rule.get("unit") != "0/1": metrics.append({"key": mk, "label": rule.get("name", mk), "unit": rule.get("unit", ""), "min": rule.get("min"), "max": rule.get("max"), "stage": i})
        metrics.extend({"key": k, "label": lbl, "unit": u, "min": None, "max": None} for k, lbl, u in _RDKIT_DEFAULTS if k not in used and not used.add(k))
        all_sql = "SELECT id, smiles, state, stage FROM mol ORDER BY CASE state WHEN 'accepted' THEN 0 WHEN 'waiting' THEN 1 ELSE 2 END, rowid LIMIT ?"
        raw_rows = db.execute("SELECT id, smiles, state, stage FROM mol WHERE state='accepted' ORDER BY rowid LIMIT ?", (limit,)).fetchall() if scope == "accepted" else []
        fallback_all = scope == "accepted" and not raw_rows
        if fallback_all: scope = "all"
        if not raw_rows and scope == "all": raw_rows = db.execute(all_sql, (limit,)).fetchall()
        mids = [r["id"] for r in raw_rows]
        hist_vals = {mid: {} for mid in mids}
        for off in range(0, len(mids), 500):
            chunk = mids[off:off + 500]
            for h in db.execute(f"SELECT mol, stage, value FROM history WHERE mol IN ({','.join('?' for _ in chunk)})", chunk):
                stg, val = h["stage"], h["value"]
                if 0 <= stg < len(stage_keys) and val is not None:
                    try:
                        if math.isfinite(fval := float(val)): hist_vals[h["mol"]][stage_keys[stg]] = fval
                    except (TypeError, ValueError): pass
        items = []
        for r in raw_rows:
            smi, vals, p = r["smiles"] or "", dict(hist_vals.get(r["id"], {})), _mol_props(r["smiles"] or "")
            if p.get("valid"): vals.update({k: float(p[k]) for k, _, _ in _RDKIT_DEFAULTS if k not in vals and p.get(k) is not None})
            items.append({"id": r["id"], "smi": smi, "state": r["state"], "stage": r["stage"], "hit": r["state"] == "accepted", "values": vals})
        return {"mode": "forward", "project": path.stem, "total_mols": total_mols, "scope": scope, "fallback_all": fallback_all, "metrics": metrics, "stages": stages, "items": items}
def create_project(request, project, tmp):
    fields, files, interface = request.POST, request.FILES, request.POST.get("hpc", "worker")
    if interface not in hpc.INTERFACES: raise ValueError("未知 HPC 接口")
    (rules := tmp / "rules.json").write_text(fields["rules"], encoding="utf8")
    if interface in ("worker", "ssh", "shared"): interface = "worker"
    staged = tmp / "new.sqlite"
    if "full" in fields:
        if "library" in files or "catalog" in fields: raise ValueError("只能选择一个分子库")
        staged.touch(exist_ok=False)
        fullsources.initialize(staged, fields["full"], agent.ruleset(rules), row_limit=max(0, int(fields.get("rowLimit") or 0)))
    else:
        library = EXAMPLES / "candidates.csv"
        if "catalog" in fields:
            if (key := fields["catalog"]) not in CATALOG or "library" in files: raise ValueError("分子库无效")
            library = LIBRARIES / (key + ".csv")
        source_name = library.name
        if "library" in files:
            source_name, library = files["library"].name, tmp / "library.csv"
            with library.open("wb") as out:
                for chunk in files["library"].chunks(): out.write(chunk)
        agent.create(staged, library, rules, dataset=fields.get("catalog"), supplement=files.get("supplement"))
    with closing(agent.connect(staged)) as db, db:
        if "full" in fields: catalog.supplement(db, files.get("supplement"))
        if fields.get("aiPick") and (options := __import__("assistant_plan").pick(json.loads(fields["aiPick"]), len(agent.get_rules(db)))):
            db.execute("CREATE TABLE ai_selection(options TEXT)")
            db.execute("INSERT INTO ai_selection VALUES (?)", (agent.encode(options),))
        hpc.configure(db, interface)
        if "full" not in fields: db.execute("UPDATE meta SET source=?", (source_name,))
    publish_project(staged, project)
    if "full" in fields: fullsources.start(project)
def _config_payload(request, folder):
    import uma_bridge, design_views
    themol_db = dft_reference.DATABASE
    return dict(app="MolScreen", backend="Django/Python", directory="我的项目", username=request.user.username, manager=False,
        umaStatus=uma_bridge.status(), qm9Options=methods.OPTIONS, qm9Method=methods.QM9_METHOD, tables=dict(structures=len(catalog.table()), **catalog.pub_index().get("summary", {})),
        materials=dict(**catalog.mat.meta(), solvents=__import__("solquest").SOLVENTS), catalogOptions=catalog.options(), phaseCounts=phase_properties.counts(),
        structureOptions=rdkit_worker.OPTIONS, phaseOptions=phase_properties.OPTIONS, elements=rdkit_worker.ELEMENTS, libraries=CATALOG, full=fullsources.SOURCES,
        freeGB=round(shutil.disk_usage(folder).free / 1e9, 1), pubchemCache={k: v for k, v in fullsources.pubchem_cache_info().items() if k != "path"},
        hpc={k: v for k, v in hpc.INTERFACES.items() if k != "shared" or remote_dispatch.grant_status(folder)["granted"]}, referenceCount=dft_reference.reference_count(),
        qcVault=qc_vault.vault_summary(), themolInfo=dict(referenceCount=dft_reference.reference_count(), fullTargetCount=fullsources.EXPECTED["themol_mbis"],
            revision=dft_reference.REVISION[:8], dbSizeMB=round(themol_db.stat().st_size / 1e6, 2) if themol_db.is_file() else 0),
        workerSettings=remote_dispatch.public_settings(remote_dispatch.load_node_settings(folder)), **design_views.inventory(folder),
        rules={k: agent.ruleset(EXAMPLES / (k + ".json")) for k in PRESETS})
def api(request, op):
    folder = request.project_dir
    if request.method != ("POST" if op in _POST_OPS else "GET"): return JsonResponse({"error": "请求方法不正确"}, status=405)
    try:
        if op == "config": return JsonResponse(_config_payload(request, folder))
        if op == "worker_key": return JsonResponse(dict(publicKey=remote_dispatch.public_key(folder, create=True)))
        if op == "worker_status":
            opt = request.GET.get("name", "").strip()
            p = (folder / (opt + ".sqlite")) if opt and re.fullmatch(r"[\w -]{1,80}", opt) else None
            return JsonResponse(remote_dispatch.probe_worker(folder, p if p and p.is_file() else None))
        if op == "worker_settings":
            if request.content_type != "application/json": raise ValueError("请使用 JSON 提交算力设置")
            return JsonResponse(remote_dispatch.save_node_settings(folder, json.loads(request.body.decode("utf-8") or "{}")))
        if op == "structure":
            smiles, smarts = request.GET.get("smiles", "").strip()[:2000], request.GET.get("smarts", "").strip()[:500]
            theme, size = ("dark" if request.GET.get("theme") == "dark" else "light"), ("lg" if request.GET.get("size") == "lg" else "sm")
            etag = '"' + hashlib.sha256("\0".join((smiles, theme, smarts, size)).encode("utf-8")).hexdigest() + '"'
            resp = (HttpResponse(status=304) if request.META.get("HTTP_IF_NONE_MATCH") == etag
                    else HttpResponse(render_structure_svg(smiles, theme, smarts, size), content_type="image/svg+xml; charset=utf-8"))
            resp["Cache-Control"], resp["ETag"] = "private, max-age=86400", etag
            return resp
        if op not in _PROJECT_OPS: return JsonResponse({"error": "路径不存在"}, status=404)
        name = request.GET.get("name") or request.GET.get("project", "")
        if not re.fullmatch(r"[\w -]{1,80}", name) or name.strip() != name or Path(name + ".sqlite").is_reserved(): raise ValueError("项目名无效")
        project = folder / (name + ".sqlite")
        if op != "create" and not project.is_file(): return JsonResponse({"error": "项目不存在"}, status=404)
        if op == "progress":
            with closing(agent.connect(project)) as db:
                if not (st := fullsources.status(db)): return JsonResponse({})
                counts, _ = _mol_counts(db)
                return JsonResponse({**st, "counts": counts, "expectedTotal": fullsources.expected_for(st["key"], st.get("row_limit") or 0)})
        if op == "dispatch_progress":
            with closing(agent.connect(project)) as db: counts, _ = _mol_counts(db, with_stream=False)
            dispatch = remote_dispatch.dispatch_status(project)
            return JsonResponse({"dispatch": dispatch, "counts": counts})
        if op == "dispatch":
            payload = json.loads(request.body or b"{}")
            if not isinstance(payload, dict) or type(payload.get("stage")) is not int: raise ValueError("请刷新页面，在算力页确认本轮指标和计算资源")
            remote_dispatch.start_dispatch(folder, project, payload["stage"], payload.get("target"))
            return JsonResponse(details(project))
        if op == "stop_dispatch":
            remote_dispatch.stop_dispatch(folder, project, request.GET.get("run"))
            return JsonResponse({"dispatch": remote_dispatch.dispatch_status(project)} if request.GET.get("quick") else details(project))
        if op in ("molecules", "distributions", "figure_data"):
            fn = {"molecules": lambda: molecules_data(project, request.GET), "distributions": lambda: distributions_data(project), "figure_data": lambda: figure_data(project, request.GET)}[op]
            return JsonResponse(fn())
        if op in ("tasks", "report"):
            td = tempfile.TemporaryDirectory(dir=folder)
            try:
                target = hpc.export(project, Path(td.name)) if op == "tasks" else Path(td.name) / "screening.csv"
                if op == "report": agent.report(project, target)
                dl = FileResponse(target.open("rb"), as_attachment=True, filename=target.name)
                dl._resource_closers.append(td.cleanup)
                return dl
            except BaseException:
                td.cleanup()
                raise
        if op in ("create", "collect"):
            if not 0 < int(request.META.get("CONTENT_LENGTH") or 0) <= MAX_UPLOAD: raise ValueError("上传大小需在 128 MiB 以内")
            with tempfile.TemporaryDirectory(dir=folder) as tmp:
                if op == "create":
                    if project.exists(): raise ValueError("该项目已存在")
                    create_project(request, project, Path(tmp))
                else:
                    receipt = Path(tmp) / "results.jsonl"
                    with receipt.open("wb") as out: shutil.copyfileobj(request, out)
                    agent.collect(project, receipt)
        elif op in ("retry", "pause", "resume"):
            {"retry": lambda: remote_dispatch.prepare_project(project, retry=True), "pause": lambda: fullsources.pause(project),
             "resume": lambda: remote_dispatch.prepare_project(project, retry=False)}[op]()
        return JsonResponse(details(project))
    except (ValueError, KeyError, TypeError, OSError, sqlite3.Error, csv.Error) as exc:
        return JsonResponse({"error": str(exc)}, status=400)
def asset(request, name):
    resp = FileResponse((ASSETS / name).open("rb"), content_type=_ASSET_MIME[name] + "; charset=utf-8")
    if name != "index.html": resp["Cache-Control"] = f"private, max-age={604800 if request.GET.get('v') else 300}"
    return resp

urlpatterns = [path("", asset, {"name": "index.html"}), *(path(n, asset, {"name": n}) for n in ("main.js", "funnel_fx.js", "style.css", "favicon.svg")), path("api/<str:op>", api)]
