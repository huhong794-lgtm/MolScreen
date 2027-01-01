"""Private catalog utilities. Saved formulas and project selection are isolated by member."""
import json, re, sqlite3, threading
from contextlib import closing, contextmanager
from pathlib import Path
import numpy as np
from django.http import HttpResponse, JsonResponse
from rdkit import Chem, DataStructs
from rdkit.Chem.Scaffolds import MurckoScaffold as MS
from rdkit.SimDivFilters import rdSimDivPickers
import agent, catalog
slots = threading.BoundedSemaphore(2)
_BONDS = (None, Chem.BondType.SINGLE, Chem.BondType.DOUBLE, Chem.BondType.TRIPLE)
_BOND_DIRS = {1: Chem.BondDir.BEGINWEDGE, 2: Chem.BondDir.BEGINDASH}
_ELEMS = frozenset(("H", "B", "C", "N", "O", "F", "Na", "Mg", "Si", "P", "S", "Cl", "K", "Zn", "Br", "I", "Li"))
@contextmanager
def _slot(msg):
    if not slots.acquire(False): raise ValueError(msg)
    try: yield
    finally: slots.release()
def project(request, name):
    if not isinstance(name, str) or not re.fullmatch(r"[\w -]{1,80}", name) or name.strip() != name or Path(name + ".sqlite").is_reserved(): raise ValueError("项目名称无效")
    if not (path := request.project_dir / (name + ".sqlite")).is_file(): raise ValueError("找不到该项目")
    return path
def pareto(a):
    cost = np.asarray(a, dtype=float)
    if not np.isfinite(cost).all(): raise ValueError("目标中有无效数值")
    unique, inv = np.unique(cost, axis=0, return_inverse=True); keep = np.ones(len(unique), dtype=bool)
    for i, x in enumerate(unique):
        if keep[i]: alive = np.where(keep[i + 1:])[0] + i + 1; keep[alive[np.all(unique[alive] >= x, axis=1)]] = False
    return keep[inv.reshape(-1)]
def _group_pick(mode, front, records, top, limit):
    mols, indices, reps, unreadable = [], [], {}, 0
    for i in front:
        if (m := Chem.MolFromSmiles(records[i][1] or "")) and m.GetNumAtoms(): mols.append(m); indices.append(i)
        else: unreadable += 1
    if not indices: raise ValueError("没有可解析结构")
    if mode == "scaffold":
        for i, m in zip(indices, mols): reps.setdefault(MS.MurckoScaffoldSmiles(mol=m) or "无环 " + catalog.canon(MS.MakeScaffoldGeneric(m)), []).append(i)
        return [r[0] for r in reps.values()], reps, unreadable
    fps = list(catalog.fp_gen.GetFingerprints(mols))
    if mode == "diverse": return [indices[k] for k in rdSimDivPickers.MaxMinPicker().LazyBitVectorPick(fps, len(fps), min(len(fps), top), seed=77)], reps, unreadable
    leaders = []
    for i, fp in zip(indices, fps):
        sims = DataStructs.BulkTanimotoSimilarity(fp, leaders) if leaders else []
        if (peak := max(sims, default=-1)) < limit: leaders.append(fp); reps[len(leaders)] = [i]
        else: reps[sims.index(peak) + 1].append(i)
    return [r[0] for r in reps.values()], reps, unreadable
def select(path, data):
    goals, mode, top, limit = data.get("goals", []), data.get("mode", "all"), int(data.get("count", 20)), float(data.get("cutoff", .75))
    if mode not in ("all", "diverse", "scaffold", "cluster", "weighted") or not 1 <= top <= 500 or not 0 <= limit <= 1 or not isinstance(goals, list) or len(goals) > 8: raise ValueError("精选参数无效")
    with closing(agent.connect(path)) as db:
        db.execute("BEGIN"); rules = agent.get_rules(db)
        if not (n := db.execute("SELECT COUNT(*) FROM mol WHERE state='accepted'").fetchone()[0]): raise ValueError("当前没有已入选分子")
        if n > 10000: raise ValueError("交互精选支持最多 10,000 个已入选分子，请先收紧漏斗。未截取样本。")
        records = list(db.execute("SELECT id,smiles,attrs FROM mol WHERE state='accepted' ORDER BY rowid"))
        values = {r[0]: {} for r in records}
        for mid, idx, v in db.execute("SELECT h.mol,h.stage,h.value FROM mol m JOIN history h ON m.id=h.mol WHERE m.state='accepted'"): values[mid][idx] = v
        scores, objectives = None, []
        if mode == "weighted" and not goals: raise ValueError("请选择至少一个加权目标")
        for g in goals:
            i, d = g["stage"], g["direction"]
            if type(i) != int or not 1 <= i <= len(rules) or d not in ("min", "max", "target"): raise ValueError("请核对轮次和方向")
            vals = np.array([values[mid][i - 1] for mid, _, _ in records], dtype=float)
            objectives.append(-vals if d == "max" else abs(vals - agent.finite(g["target"])) if d == "target" else vals)
        if mode == "weighted":
            w = np.array([agent.finite(g.get("weight", 1)) for g in goals])
            if np.any(w <= 0) or np.any(w > 1000): raise ValueError("权重需大于 0 且不超过 1000")
            if not np.isfinite(costs := np.asarray(objectives)).all(): raise ValueError("不能对缺失或非有限值打分")
            span = np.ptp(costs, axis=1, keepdims=True)
            scores = np.average(1 - (costs - costs.min(axis=1, keepdims=True)) / np.where(span > 0, span, 1), axis=0, weights=w) * 100
        front = np.where(pareto(np.array(objectives).T) if objectives and scores is None else np.ones(n, bool))[0].tolist()
        indices, reps, unreadable = (np.argsort(-scores, kind="stable").tolist(), {}, 0) if scores is not None else _group_pick(mode, front, records, top, limit) if mode != "all" else (front, {}, 0)
        labels = {r[0]: (str(k), len(r)) for k, r in reps.items()}
        rows = [dict(score=None if scores is None else round(float(scores[i]), 4), id=mid, smiles=smiles, group=labels.get(i, ("", 1))[0], groupSize=labels.get(i, ("", 1))[1],
                     values=[values[mid].get(j) for j in range(len(rules))], purchase=catalog.purchase(catalog.attributes(db, rules, s, json.loads(raw)), s))
                for i in indices[:top] for mid, smiles, raw in (records[i],) for s in (agent.qc_vault.canonical_smiles(smiles),)]
        return dict(total=n, front=len(front), eligible=len(indices), groups=len(reps), skipped=unreadable, rows=rows, labels=[f"{i + 1} {r['name']} ({r['unit']})" for i, r in enumerate(rules)])
def _mol_meta(m):
    from rdkit.Chem import Descriptors, rdMolDescriptors
    return dict(smiles=catalog.canon(m), formula=rdMolDescriptors.CalcMolFormula(m), mw=round(float(Descriptors.MolWt(m)), 2))

def _build_mol(data):
    atoms, bonds = data["atoms"], data["bonds"]
    charges, coords = data.get("charges") or [], data.get("coords") or []
    if not 1 <= len(atoms) <= 180 or len(bonds) > 280: raise ValueError("请画出一个分子，最多 180 个原子")
    if any(el not in _ELEMS for el in atoms): raise ValueError("暂不支持该元素")
    if charges and (len(charges) != len(atoms) or any(type(c) is not int or not -4 <= c <= 4 for c in charges)): raise ValueError("形式电荷无效")
    if coords and (len(coords) != len(atoms) or any(not isinstance(p, (list, tuple)) or len(p) != 2 for p in coords)): raise ValueError("坐标无效")
    mol = Chem.RWMol()
    for idx, el in enumerate(atoms):
        a = Chem.Atom(el)
        if charges: a.SetFormalCharge(charges[idx])
        mol.AddAtom(a)
    seen = set()
    for b in bonds:
        if not isinstance(b, (list, tuple)) or len(b) not in (3, 4): raise ValueError("键无效")
        i, j, k = b[0], b[1], b[2]
        st = b[3] if len(b) == 4 else 0
        if i == j or not 0 <= i < len(atoms) or not 0 <= j < len(atoms) or k not in (1, 2, 3) or st not in (0, 1, 2): raise ValueError("键无效")
        pair = (min(i, j), max(i, j))
        if pair in seen: continue
        seen.add(pair)
        mol.AddBond(i, j, _BONDS[k])
        if k == 1 and st in _BOND_DIRS:
            bond_obj = mol.GetBondBetweenAtoms(i, j)
            if bond_obj.GetBeginAtomIdx() == i: bond_obj.SetBondDir(_BOND_DIRS[st])
            else:
                mol.RemoveBond(i, j); mol.AddBond(i, j, _BONDS[k])
                mol.GetBondBetweenAtoms(i, j).SetBondDir(_BOND_DIRS[st])
    m = mol.GetMol()
    if coords:
        conf = Chem.Conformer(len(atoms))
        conf.Set3D(False)
        for idx, (x, y) in enumerate(coords): conf.SetAtomPosition(idx, (float(x) / 30.0, -float(y) / 30.0, 0.0))
        m.AddConformer(conf, assignId=True)
    Chem.SanitizeMol(m)
    if coords:
        try: Chem.AssignChiralTypesFromBondDirs(m)
        except Exception: pass
        try: Chem.DetectBondStereoChemistry(m, m.GetConformer())
        except Exception: pass
        Chem.AssignStereochemistry(m, cleanIt=True, force=True)
    if len(Chem.GetMolFrags(m)) != 1: raise ValueError("请连接所有原子")
    return m

def _mol_to_2d(m):
    from rdkit.Chem import rdDepictor
    m = Chem.Mol(m)
    try: Chem.Kekulize(m, clearAromaticFlags=True)
    except Exception: pass
    rdDepictor.Compute2DCoords(m)
    try: Chem.WedgeMolBonds(m, m.GetConformer())
    except Exception: pass
    conf = m.GetConformer()
    pts = [(conf.GetAtomPosition(i).x, conf.GetAtomPosition(i).y) for i in range(m.GetNumAtoms())]
    if pts:
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        cx, cy = (min(xs) + max(xs)) / 2.0, (min(ys) + max(ys)) / 2.0
    else: cx = cy = 0.0
    scale = 28.0
    coords = [[round(360 + (x - cx) * scale, 1), round(220 - (y - cy) * scale, 1)] for x, y in pts]
    atoms = [a.GetSymbol() for a in m.GetAtoms()]
    charges = [int(a.GetFormalCharge()) for a in m.GetAtoms()]
    bonds = []
    for b in m.GetBonds():
        bt = b.GetBondType()
        order = 2 if bt == Chem.BondType.DOUBLE else 3 if bt == Chem.BondType.TRIPLE else 1
        bd = b.GetBondDir()
        st = 1 if bd == Chem.BondDir.BEGINWEDGE else 2 if bd == Chem.BondDir.BEGINDASH else 0
        bonds.append([b.GetBeginAtomIdx(), b.GetEndAtomIdx(), order, st])
    return dict(atoms=atoms, charges=charges, coords=coords, bonds=bonds, **_mol_meta(m))

def draw(data): return _mol_meta(_build_mol(data))

def clean2d(data):
    m = _build_mol(data)
    return _mol_to_2d(Chem.MolFromSmiles(catalog.canon(m)) or m)

def parse2d(query):
    import design_import
    hits = design_import.lookup(str(query or "").strip())
    smi = hits[0]["smi"]
    m = Chem.MolFromSmiles(smi)
    if not m or m.GetNumAtoms() > 180: raise ValueError("无法解析或分子超过 180 个重原子")
    Chem.Kekulize(m, clearAromaticFlags=True)
    res = _mol_to_2d(m)
    res["title"] = hits[0].get("title") or hits[0].get("cas") or ""
    res["source"] = hits[0].get("source") or ""
    return res
def formula_api(request, data):
    action = data.get("action")
    with closing(sqlite3.connect(request.project_dir.parent / "formulas.sqlite3")) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS formulas(name TEXT PRIMARY KEY,expression TEXT)")
        if action in ("save", "remove"):
            if not 1 <= len(name := data["name"].strip()) <= 50: raise ValueError("请填写公式名")
            if action == "remove": db.execute("DELETE FROM formulas WHERE name=?", (name,))
            else:
                catalog.derived_unit(dict(field="formula", params=dict(expression=data["expression"])), data.get("prev", []))
                db.execute("INSERT OR REPLACE INTO formulas VALUES(?,?)", (name, data["expression"]))
        return dict(saved=[list(r) for r in db.execute("SELECT * FROM formulas ORDER BY name")])
def _check_rules(rules, err, cond):
    if not isinstance(rules, list) or not 1 <= len(rules) <= 30: raise ValueError(err)
    for i, r in enumerate(rules):
        if cond(r): catalog.validate(r, rules[:i])
    return rules
def api(request):
    try:
        if request.method == "GET" and request.GET.get("template"):
            out = HttpResponse("\ufeff" + ",".join(["smiles", *catalog.COLUMNS]) + "\r\n", content_type="text/csv; charset=utf-8")
            out["Content-Disposition"] = 'attachment; filename="MolScreen-properties.csv"'; return out
        if request.method != "POST" or request.content_type != "application/json" or len(request.body) > 131072: return JsonResponse({"error": "请求格式无效"}, status=400)
        data = json.loads(request.body); op = data["action"]
        if op in ("ani", "uma", "coverage"):
            with _slot("分析繁忙，请稍后重试"):
                if op in ("ani", "uma"):
                    with closing(agent.connect(project(request, data["name"]))) as db: rec = db.execute("SELECT smiles FROM mol WHERE id=? AND state='accepted'", (data["id"],)).fetchone()
                    if not rec or not rec[0] or len(rec[0]) > 500: raise ValueError("请从已入选分子中选择")
                    if op == "uma": import uma_bridge; return JsonResponse(dict(rows=uma_bridge.screen(rec[0]), model="uma-s-1p2p1", task="omol"))
                    import ani8; return JsonResponse(dict(rows=ani8.screen(rec[0])))
                return JsonResponse(catalog.mat.coverage(_check_rules(data["rules"], "请先添加筛选层", lambda r: r["field"] in catalog.LOCAL and r["source"] == "local")))
        if op == "pick":
            with _slot("精选在忙，请稍后重试"): return JsonResponse(select(project(request, data["name"]), data))
        if op == "reference":
            with closing(agent.connect(project(request, data["name"]))) as db:
                like = "%" + str(data.get("q", ""))[:120] + "%"
                return JsonResponse(dict(items=[list(r) for r in db.execute("SELECT id,smiles FROM mol WHERE id LIKE ? OR smiles LIKE ? ORDER BY rowid LIMIT 25", (like, like))]))
        if op in ("save", "remove", "list"): return JsonResponse(formula_api(request, data))
        if op == "resolve":
            import design_import
            return JsonResponse(dict(items=design_import.lookup(str(data.get("query", "")))))
        if op in ("draw", "clean2d", "parse2d", "unit", "check"):
            return JsonResponse(draw(data) if op == "draw" else clean2d(data) if op == "clean2d" else parse2d(data.get("query", "")) if op == "parse2d"
                                else dict(unit=catalog.derived_unit(data["rule"], data["prev"])) if op == "unit"
                                else dict(rules=_check_rules(data["rules"], "流程长度无效", lambda r: r["field"] in catalog.SPECS and r["source"] != "column")))
        raise ValueError("不支持该操作")
    except (ValueError, RuntimeError, KeyError, TypeError, AttributeError, ArithmeticError, IndexError, sqlite3.Error, RecursionError) as exc:
        return JsonResponse(dict(error=str(exc)[:180] if type(exc) == ValueError else "数据无效，请检查输入和分子结构"), status=400)
