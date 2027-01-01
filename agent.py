"""Persistent local controller. One SQLite project contains one frozen ruleset."""
import argparse, csv, json, math, os, sqlite3, tempfile, uuid
from contextlib import closing, contextmanager
from pathlib import Path
import catalog, dft_reference, native_core, property_methods as methods, qc_vault

DDL = ("CREATE TABLE meta (rules TEXT, source TEXT, format TEXT);CREATE TABLE mol (id TEXT PRIMARY KEY, smiles TEXT, attrs TEXT, stage INTEGER DEFAULT 0, state TEXT, note TEXT DEFAULT '');"
       "CREATE TABLE task (id TEXT PRIMARY KEY, mol TEXT, stage INTEGER, receipt TEXT, UNIQUE(mol,stage));CREATE INDEX queue ON mol(state);"
       "CREATE TABLE history (mol TEXT, stage INTEGER, value REAL, origin TEXT, passed INTEGER, PRIMARY KEY(mol,stage));")
_ORBITAL = {"homo": "homo_h", "homo_eV": "homo_h", "lumo": "lumo_h", "lumo_eV": "lumo_h", "gap": "gap_h", "gap_eV": "gap_h"}

def encode(value): return json.dumps(value, ensure_ascii=False, sort_keys=True, allow_nan=False)
def finite(value):
    if not math.isfinite(n := float(value)): raise ValueError(f"需要有限数值，收到 {value!r}")
    return n
def connect(path): db = sqlite3.connect(Path(path).resolve().as_uri() + "?mode=rw", uri=True, timeout=30); db.row_factory = sqlite3.Row; return db
def decision(db, mid, stage, s, value, origin):
    passed = native_core.within(value, s.get("min", -math.inf), s.get("max", math.inf))
    db.execute("INSERT INTO history VALUES (?,?,?,?,?)", (mid, stage, value, origin, passed)); return passed
def get_rules(db): return methods.bind(native_core.Rules(json.loads(db.execute("SELECT rules FROM meta").fetchone()[0])), methods.dataset(db))
def status(project):
    with closing(connect(project)) as db: return dict(db.execute("SELECT state,count(*) FROM mol GROUP BY state").fetchall())
def ruleset(path):
    rules = json.loads(Path(path).read_text(encoding="utf-8-sig"))
    if not isinstance(rules, list) or not rules: raise ValueError("规则必须是非空阶段列表")
    req = {"name", "field", "unit", "source"}
    for pos, s in enumerate(rules):
        for bad, msg in ((not req <= s.keys() or bool(s.keys() - (req | {"min", "max", "params"})), f"规则字段有误 {s}"),
                         (not all(isinstance(s[k], str) and s[k].strip() for k in req), "阶段名、字段、单位和来源均需填写"),
                         (s["source"] not in ("column", "rdkit", "phase", "external", "local"), "未知计算来源"),
                         ("min" not in s and "max" not in s, "每个阶段至少需要一个数值边界")):
            if bad: raise ValueError(msg)
        for k in ("min", "max"):
            if k in s: s[k] = finite(s[k])
        if s.get("min", -math.inf) > s.get("max", math.inf): raise ValueError("下限大于上限")
        if not isinstance(s.get("params", {}), dict): raise ValueError("params 需要 JSON 对象")
        if s["source"] == "local" or (s["source"] != "column" and s["field"] in catalog.SPECS):
            if s["field"] not in catalog.SPECS: raise ValueError("不支持的指标")
            catalog.validate(s, rules[:pos])
        elif s["source"] == "rdkit": import rdkit_worker; rdkit_worker.validate_rule(s)
        elif s["source"] == "phase": import phase_properties; phase_properties.validate(s)
    return methods.bind(native_core.Rules(rules), None)
def advance(db, rules, mid, attrs, stage):
    payload, mol = encode(attrs).encode("utf8"), None
    def get_mol():
        nonlocal mol; import rdkit_worker
        if mol is None: mol = rdkit_worker.parse_molecule(attrs.get("mapped_isomeric_smiles") or attrs.get("smiles"))
        return mol, rdkit_worker
    while True:
        stage, state, history = rules.evaluate(payload, stage)
        db.executemany("INSERT INTO history VALUES (?,?,?,?,?)", ((mid, i, v, rules.origins[i], p) for i, v, p in history))
        if state == "accepted": note = ""; break
        rule = rules[stage]; note = f"缺失或无效列 {rule['field']}" if state == "invalid" else rule["name"]
        if state != "waiting": break
        src, hit, problem = rule["source"], None, None
        if src == "local":
            try:
                val, origin = catalog.resolve(db, rules, mid, attrs, get_mol()[0], stage)
                if val is None: state, note = "missing", origin; break
                hit = (finite(val), origin)
            except (ValueError, TypeError, RuntimeError, ArithmeticError, IndexError, KeyError) as exc: state, note = "invalid", str(exc)[:160]; break
        elif src in ("phase", "rdkit"):
            try:
                m, rw = get_mol()
                if src == "phase":
                    import phase_properties; val, origin = phase_properties.resolve(rule, catalog.attributes(db, rules, catalog.canon(m), attrs), m)
                    if val is None: state, note = "missing", origin; break
                    hit = (val, origin)
                else: hit = (rw.descriptor(m, rule), rw.method_for(rule))
            except (ValueError, RuntimeError, OverflowError) as exc: state, note = "invalid", str(exc); break
        elif qc_vault.supports(rule):
            hit, problem = qc_vault.lookup(rule, attrs)
            if not problem and hit is None and qc_vault.user_database.get(): import shared_dft; hit = shared_dft.lookup(rule, attrs)
        elif dft_reference.supports(rule): hit, problem = dft_reference.lookup(attrs)
        if problem: state, note = "invalid", problem; break
        if hit is not None:
            if not decision(db, mid, stage, rule, hit[0], hit[1]): state = "rejected"; break
            stage += 1; continue
        db.execute("INSERT INTO task VALUES (?,?,?,NULL)", (uuid.uuid4().hex, mid, stage)); break
    db.execute("UPDATE mol SET stage=?,state=?,note=? WHERE id=?", (stage, state, note, mid))
def create(project, library, rulefile, dataset=None, supplement=None):
    rules = methods.validate_library(ruleset(rulefile), dataset)
    with open(project, "xb"): pass
    try:
        with closing(connect(project)) as db, open(library, encoding="utf-8-sig", newline="") as src, db:
            db.executescript(DDL); catalog.supplement(db, supplement)
            if dataset: db.execute("CREATE TABLE library_info (key TEXT)"); db.execute("INSERT INTO library_info VALUES (?)", (dataset,))
            rows = csv.DictReader(src, strict=True); names = rows.fieldnames or []
            if len(set(names)) != len(names): raise ValueError("CSV 列名重复")
            keys, fmt = (("uuid", "mapped_isomeric_smiles"), "THEMol") if {"uuid", "mapped_isomeric_smiles"} <= set(names) else (("id", "smiles"), "CSV")
            if not set(keys) <= set(names): raise ValueError("需要 id,smiles 或 THEMol 索引列")
            db.execute("INSERT INTO meta VALUES (?,?,?)", (encode(rules), str(Path(library).resolve()), fmt)); count = 0
            for row in rows:
                mid, smiles = ((row[k] or "").strip() for k in keys)
                if not mid or None in row: raise ValueError(f"第 {rows.line_num} 行 ID 或列数有误")
                if dataset == "qm9": methods.add_qm9_ev(row)
                try: db.execute("INSERT INTO mol(id,smiles,attrs) VALUES (?,?,?)", (mid, smiles, encode(row)))
                except sqlite3.IntegrityError as e: raise ValueError(f"第 {rows.line_num} 行 ID 重复 {mid}") from e
                if smiles: advance(db, rules, mid, row, 0)
                else: db.execute("UPDATE mol SET state='invalid',note='缺少 SMILES' WHERE id=?", (mid,))
                count += 1
            if not count: raise ValueError("候选库为空")
    except BaseException: Path(project).unlink(missing_ok=True); raise
@contextmanager
def atomic_file(path, project):
    path = Path(path).resolve()
    if path == Path(project).resolve(): raise ValueError("导出路径与项目相同")
    f = tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", newline="", dir=path.parent, delete=False)
    try:
        with f: yield f
        os.replace(f.name, path)
    finally: Path(f.name).unlink(missing_ok=True)
def tasks(project, destination):
    with closing(connect(project)) as db, atomic_file(destination, project) as out:
        rules = get_rules(db)
        for tid, mid, smiles, stage, attrs in db.execute("SELECT t.id,m.id,m.smiles,t.stage,m.attrs FROM task t JOIN mol m ON m.id=t.mol WHERE t.receipt IS NULL AND m.state='waiting'"):
            s = rules[stage]
            rec = dict(version=1, task_id=tid, molecule_id=mid, smiles=smiles, stage=stage, source=s["source"], field=s["field"], unit=s["unit"], params=s.get("params", {}))
            if ref := dft_reference.file_reference(json.loads(attrs)): rec["reference"] = ref
            out.write(encode(rec) + "\n")
def collect(project, results):
    with closing(connect(project)) as db, open(results, encoding="utf-8-sig") as src, db:
        db.execute("BEGIN IMMEDIATE"); rules = get_rules(db)
        for n, line in enumerate(src, 1):
            if not line.strip(): continue
            try: apply_result(db, rules, json.loads(line))
            except (KeyError, ValueError, TypeError) as exc: raise ValueError(f"回执第 {n} 行有误：{exc}") from exc
def _record_single_value_to_vault(smiles, rule, val, method):
    if not qc_vault.supports(rule): return
    field, unit, params = rule["field"], rule.get("unit", ""), rule.get("params") or {}
    proto = params.get("protocol"); bundle = {"protocol": proto, "method": method}
    to_kcal = val * qc_vault.EV_TO_KCAL if unit == "eV" else (val * qc_vault.KCAL_PER_HARTREE if unit == "Hartree" else val)
    if field in _ORBITAL: bundle[_ORBITAL[field]] = val if unit == "Hartree" and not field.endswith("_eV") else val / qc_vault.HARTREE_TO_EV
    elif field == "mu": bundle["mu_debye"] = val
    elif field == "scf_energy": bundle["scf_h"] = val / qc_vault.KCAL_PER_HARTREE if unit == "kcal/mol" else (val / qc_vault.HARTREE_TO_EV if unit == "eV" else val)
    elif field in ("esp_min", "esp_max"): bundle[field + "_kcal"] = to_kcal
    elif field == "binding_energy": bundle["bindings"] = {qc_vault.normalize_ion(params.get("ion", "Li+")): {"bind_kcal": to_kcal, "method": method}}
    qc_vault.store_bundle(smiles, proto, bundle, method=method)
def apply_result(db, rules, r):
    if not (row := db.execute("SELECT * FROM task WHERE id=?", (r["task_id"],)).fetchone()): raise ValueError("任务不属于此项目")
    mid, stage = row["mol"], row["stage"]; s = rules[stage]
    if (r["version"], r["molecule_id"], r["field"], r["unit"]) != (1, mid, s["field"], s["unit"]): raise ValueError("版本、分子、指标或单位不匹配")
    receipt = encode({k: v for k, v in r.items() if k != "qc_bundle"})
    if row["receipt"] == receipt: return
    if row["receipt"] is not None: raise ValueError("该任务已有不同回执")
    if not isinstance(r["method"], str) or not r["method"].strip(): raise ValueError("需要计算方法或软件版本")
    if r["status"] == "error":
        if not isinstance(r["error"], str) or not r["error"].strip(): raise ValueError("需要错误原因")
        db.execute("UPDATE mol SET state='failed',note=? WHERE id=?", (r["error"], mid))
    elif r["status"] == "ok":
        val = finite(r["value"]); mr = db.execute("SELECT smiles, attrs FROM mol WHERE id=?", (mid,)).fetchone(); smi, attrs = mr["smiles"], json.loads(mr["attrs"])
        if smi and "smiles" not in attrs: attrs["smiles"] = smi
        if isinstance(r.get("qc_bundle"), dict) and smi: qc_vault.store_bundle(smi, (s.get("params") or {}).get("protocol"), r["qc_bundle"], method=r["method"])
        elif smi: _record_single_value_to_vault(smi, s, val, r["method"])
        if decision(db, mid, stage, s, val, r["method"]): advance(db, rules, mid, attrs, stage + 1)
        else: db.execute("UPDATE mol SET state='rejected',note=? WHERE id=?", (s["name"], mid))
    else: raise ValueError("未知回执状态")
    db.execute("UPDATE task SET receipt=? WHERE id=?", (receipt, r["task_id"]))
def retry(project):
    with closing(connect(project)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        for mid, stage in db.execute("SELECT id,stage FROM mol WHERE state='failed'").fetchall():
            db.execute("UPDATE task SET id=?, receipt=NULL WHERE mol=? AND stage=?", (uuid.uuid4().hex, mid, stage))
            db.execute("UPDATE mol SET state='waiting',note='重新排队' WHERE id=?", (mid,))
def report(project, destination):
    with closing(connect(project)) as db, atomic_file(destination, project) as out:
        rules = get_rules(db); cols = [f"{i+1}.{s['name']} [{s['unit']}]" for i, s in enumerate(rules)]
        writer = csv.writer(out); out.write("\ufeff")
        writer.writerow(["id", "smiles", "state", "stage", "note"] + [v for c in cols for v in (c, c + " method")]); db.execute("BEGIN")
        for m in db.execute("SELECT id,smiles,state,stage,note FROM mol ORDER BY rowid"):
            vals = [""] * (2 * len(rules))
            for n, val, origin in db.execute("SELECT stage,value,origin FROM history WHERE mol=?", (m["id"],)): vals[2 * n:2 * n + 2] = [val, methods.display_origin(rules, n, origin)]
            writer.writerow([m["id"], m["smiles"], m["state"], min(m["stage"] + 1, len(rules)), m["note"], *vals])

if __name__ == "__main__":
    p = argparse.ArgumentParser(description="MolScreen 本地筛选控制器"); sub = p.add_subparsers(dest="cmd", required=True)
    actions = {"create": (create, ["library", "rulefile"]), "tasks": (tasks, ["destination"]), "collect": (collect, ["results"]), "retry": (retry, []), "status": (status, []), "report": (report, ["destination"])}
    for cmd, (_, keys) in actions.items():
        sp = sub.add_parser(cmd)
        for key in ["project", *keys]: sp.add_argument(key)
    args = vars(p.parse_args()); fn, _ = actions[args.pop("cmd")]
    try: fn(**args); print(encode(status(args["project"])))
    except (ValueError, OSError, sqlite3.Error, csv.Error) as e: p.exit(1, f"{e}\n")
