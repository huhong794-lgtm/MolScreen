"""Run on a compute node: python rdkit_worker.py tasks.jsonl results.jsonl [--workers N]"""
import argparse, json, math, os, sys, tempfile
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
from pathlib import Path

BASE = Path(__file__).resolve().parent
if str(BASE / "runtime") not in sys.path: sys.path.insert(0, str(BASE / "runtime"))
from rdkit import Chem, rdBase
from rdkit.Chem import Crippen, Descriptors, rdMolDescriptors

METHOD, ELEMENTS = "RDKit " + rdBase.rdkitVersion, tuple(Chem.GetPeriodicTable().GetElementSymbol(i) for i in range(1, 119))
@lru_cache(maxsize=256)
def query(smarts):
    if (pat := Chem.MolFromSmarts(smarts)) is None: raise ValueError("Invalid SMARTS: " + smarts)
    return pat
def esol_log_s(mol):
    if Chem.GetFormalCharge(mol) or len(Chem.GetMolFrags(mol)) != 1 or not any(a.GetAtomicNum() == 6 for a in mol.GetAtoms()): raise ValueError("ESOL 仅预测单组分、电中性的有机分子")
    ap = sum(a.GetIsAromatic() for a in mol.GetAtoms()) / mol.GetNumHeavyAtoms()
    return 0.16 - 0.63 * Crippen.MolLogP(mol) - 0.0062 * Descriptors.MolWt(mol) + 0.066 * rdMolDescriptors.CalcNumRotatableBonds(mol) - 0.74 * ap

DESCRIPTORS = {
    "hba": ("氢键受体数 (HBA)", "1", {"min": 1, "max": 5}, rdMolDescriptors.CalcNumHBA), "hbd": ("氢键供体数 (HBD)", "1", {"min": 0, "max": 0}, rdMolDescriptors.CalcNumHBD),
    "mol_wt": ("分子量 (MW)", "g/mol", {"min": 60, "max": 350}, Descriptors.MolWt), "tpsa": ("拓扑极性表面积 (TPSA)", "A^2", {"max": 90}, rdMolDescriptors.CalcTPSA),
    "crippen_logp": ("脂水分配系数 (Crippen log P)", "1", {"min": -1, "max": 4}, Crippen.MolLogP), "esol_log_s": ("水溶性 log S (ESOL)", "log10(mol/L)", {}, esol_log_s),
    "rotatable_bonds": ("可旋转键数", "1", {"max": 10}, rdMolDescriptors.CalcNumRotatableBonds), "heavy_atoms": ("重原子数", "1", {"min": 1}, rdMolDescriptors.CalcNumHeavyAtoms),
    "formal_charge": ("形式电荷 (净电荷)", "e", {"min": 0, "max": 0}, Chem.GetFormalCharge), "ring_count": ("环数量", "1", {"max": 3}, rdMolDescriptors.CalcNumRings),
    "aromatic_rings": ("芳香环数量", "1", {"max": 2}, rdMolDescriptors.CalcNumAromaticRings), "element_count": ("指定元素数量", "1", {"min": 1, "params": {"element": "O"}}, None),
    "smarts_match": ("官能团 / 子结构匹配 (SMARTS)", "0/1", {"min": 1}, None),
}
OPTIONS = [dict(field=k, name=n, unit=u, source="rdkit", **d) for k, (n, u, d, _) in DESCRIPTORS.items()]

def method_for(rule):
    f = rule["field"]
    if f not in DESCRIPTORS:
        import catalog
        if f in catalog.RD: return f"{METHOD} · {catalog.SPECS[f]['method']} · {f}"
    return f"ESOL 模型预测 · Delaney 2004 · {METHOD} (Crippen log P)" if f == "esol_log_s" else f"{METHOD} · {f}"
def validate_rule(rule):
    f, params = rule["field"], rule.get("params", {})
    if f not in DESCRIPTORS or DESCRIPTORS[f][1] != rule["unit"]: raise ValueError("RDKit 字段或单位有误")
    if f == "element_count" and params.get("element") not in ELEMENTS: raise ValueError("请选择有效的元素符号，例如 O、F、Cl")
    if f == "smarts_match":
        if not isinstance(pat := params.get("smarts"), str) or not pat.strip(): raise ValueError("请填写 SMARTS")
        query(pat)
    if f not in ("mol_wt", "tpsa", "crippen_logp", "esol_log_s"):
        for b in ("min", "max"):
            if b not in rule: continue
            if not float(v := rule[b]).is_integer() or (f != "formal_charge" and v < 0): raise ValueError("形式电荷须为整数，结构计数须为非负整数")
            if f == "smarts_match" and v > 1: raise ValueError("SMARTS 匹配的取值为 0 或 1")
def parse_molecule(smiles):
    if not (mol := Chem.MolFromSmiles(smiles) if smiles else None): raise ValueError("无效的 SMILES")
    for a in mol.GetAtoms(): a.SetAtomMapNum(0)
    return mol
def descriptor(mol, rule):
    f = rule["field"]
    if f == "smarts_match": return int(mol.HasSubstructMatch(query(rule["params"]["smarts"]), useChirality=True))
    if f == "element_count":
        if (el := rule["params"]["element"]) not in ELEMENTS: raise ValueError("无效元素")
        return sum(((a.GetAtomicNum() == 1) + a.GetTotalNumHs()) if el == "H" else (a.GetSymbol() == el) for a in mol.GetAtoms())
    if f not in DESCRIPTORS:
        import catalog
        try: value = catalog.rd_value(mol, rule)
        except (ZeroDivisionError, IndexError, AttributeError, ImportError) as exc: raise ValueError("描述符不适用") from exc
        if value is None: raise ValueError("该分子无此描述符")
    else: value = DESCRIPTORS[f][3](mol)
    if not math.isfinite(value): raise ValueError("无效描述符数值")
    return value
def evaluate(task): return descriptor(parse_molecule(task["smiles"]), task)
def _evaluate_chunk(chunk): return [evaluate_one(t) for t in chunk]
def evaluate_one(task):
    res = {k: task[k] for k in ("version", "task_id", "molecule_id", "field", "unit")} | {"method": method_for(task)}
    try: res.update(status="ok", value=evaluate(task))
    except (ValueError, RuntimeError, KeyError) as exc: res.update(status="error", error=str(exc))
    return res
def _eval_leading_stages_chunk(args):
    chunk, rules = args; methods, n = [method_for(r) for r in rules], len(rules)
    passed, rejected, invalid, surv = [0] * n, [0] * n, [0] * n, []
    for mid, smi, attrs in chunk:
        try: mol = parse_molecule(smi)
        except (ValueError, RuntimeError): invalid[0] += 1; continue
        hist = []
        for idx, rule in enumerate(rules):
            try: val = float(descriptor(mol, rule))
            except (ValueError, RuntimeError, OverflowError): invalid[idx] += 1; break
            lo, hi = rule.get("min"), rule.get("max")
            if (lo is not None and val < lo) or (hi is not None and val > hi): rejected[idx] += 1; break
            hist.append((idx, val, methods[idx]))
        else: surv.append((mid, smi, attrs, hist)); continue
        for k in range(idx): passed[k] += 1
    return surv, passed, rejected, invalid
def stream_filter_batch(records_batch, stage_rules, pool=None):
    n, ns = len(records_batch), len(stage_rules)
    if n == 0: return [], [0] * ns, [0] * ns, [0] * ns
    if pool is None or n < 256: return _eval_leading_stages_chunk((records_batch, stage_rules))
    w = max(2, getattr(pool, "_max_workers", os.cpu_count() or 2)); cs = max(128, (n + w * 2 - 1) // (w * 2))
    all_surv, tot = [], ([0] * ns, [0] * ns, [0] * ns)
    for surv, *counts in pool.map(_eval_leading_stages_chunk, [(records_batch[i:i + cs], stage_rules) for i in range(0, n, cs)]):
        all_surv.extend(surv)
        for acc, c in zip(tot, counts):
            for k in range(ns): acc[k] += c[k]
    return all_surv, *tot
def evaluate_batch(tasks, workers=None, progress_cb=None):
    if not (n := len(tasks)): return []
    if (max_w := workers or max(1, os.cpu_count() or 1)) <= 1 or n < 80:
        out = []
        for i, t in enumerate(tasks, 1):
            out.append(evaluate_one(t))
            if progress_cb and (i % 50 == 0 or i == n): progress_cb(i)
        return out
    ps = min(max_w, max(2, n // 40)); cs = max(40, min(500, n // (ps * 3) or 40)); res, done = [], 0
    with ProcessPoolExecutor(max_workers=ps) as pool:
        for batch in pool.map(_evaluate_chunk, [tasks[i:i + cs] for i in range(0, n, cs)]):
            res.extend(batch); done += len(batch)
            if progress_cb: progress_cb(done)
    return res
def run(source, destination, workers=None):
    if source.resolve() == destination.resolve(): raise ValueError("Input and output paths must differ")
    tmp = tempfile.NamedTemporaryFile("w", dir=destination.parent, delete=False, encoding="utf-8"); rdkit_tasks, skipped = [], 0
    try:
        with source.open(encoding="utf-8-sig") as inp:
            for line in inp:
                if not line.strip(): continue
                if (task := json.loads(line))["version"] != 1: raise ValueError("Unsupported task version")
                if task["source"] != "rdkit": skipped += 1; continue
                rdkit_tasks.append(task)
        with tmp as out:
            for r in evaluate_batch(rdkit_tasks, workers=workers): out.write(json.dumps(r, ensure_ascii=False, allow_nan=False) + "\n")
        os.replace(tmp.name, destination)
    finally: Path(tmp.name).unlink(missing_ok=True)
    print(f"Processed {len(rdkit_tasks)} RDKit tasks, skipped {skipped} external tasks.")

if __name__ == "__main__":
    p = argparse.ArgumentParser(); p.add_argument("source", type=Path); p.add_argument("destination", type=Path); p.add_argument("--workers", type=int, default=None)
    run(**vars(p.parse_args()))
