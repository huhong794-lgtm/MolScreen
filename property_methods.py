"""Provenance comes from the server-selected library, never the upload filename."""
import math, solquest
HARTREE_EV, QM9_METHOD = 27.211386245988, "QM9 · DFT B3LYP/6-31G(2df,p)"
QM9 = {
    "homo_eV": ("HOMO 轨道能级", "eV"), "lumo_eV": ("LUMO 轨道能级", "eV"), "gap_eV": ("HOMO–LUMO 能隙", "eV"), "mu": ("偶极矩 (μ)", "D"), "alpha": ("各向同性极化率", "a₀³"),
    "homo": ("HOMO 轨道能级", "Hartree"), "lumo": ("LUMO 轨道能级", "Hartree"), "gap": ("HOMO–LUMO 能隙", "Hartree"), "r2": ("电子空间展宽 ⟨r²⟩", "a₀²"), "zpve": ("零点振动能", "Hartree"),
    "u0": ("内能 U₀ · 0 K", "Hartree"), "u298": ("内能 U · 298 K", "Hartree"), "h298": ("焓 H · 298 K", "Hartree"), "g298": ("吉布斯自由能 G · 298 K", "Hartree"),
    "cv": ("定容热容 Cᵥ · 298 K", "cal/(mol·K)"), "A": ("转动常数 A", "GHz"), "B": ("转动常数 B", "GHz"), "C": ("转动常数 C", "GHz"),
    "u0_atom": ("原子化能 ΔU₀ · 0 K", "kcal/mol"), "u298_atom": ("原子化内能 ΔU · 298 K", "kcal/mol"), "h298_atom": ("原子化焓 ΔH · 298 K", "kcal/mol"), "g298_atom": ("原子化自由能 ΔG · 298 K", "kcal/mol")}
OPTIONS = [dict(source="column", field=k, name=name, unit=unit) for k, (name, unit) in QM9.items()]
def add_qm9_ev(attrs):
    for key in ("homo", "lumo", "gap"):
        try: ev = float(attrs.get(key)) * HARTREE_EV
        except (TypeError, ValueError, OverflowError): ev = None
        attrs[key + "_eV"] = ev if ev is not None and math.isfinite(ev) else None
def qm9_summary(attrs):
    add_qm9_ev(attrs); return {k: attrs[k] for k in ("homo_eV", "lumo_eV", "gap_eV", "mu") if attrs.get(k) not in (None, "")}
def dataset(db):
    for table in ("ingestion", "library_info"):
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone(): return db.execute("SELECT key FROM " + table).fetchone()[0]
def column_method(key, rule):
    field = rule["field"]
    if key == "qm9" and field in QM9: raw = field.removesuffix("_eV"); return QM9_METHOD + " · " + raw + (" (Hartree → eV)" if raw != field else "")
    if key in ("pcqm", "pcqm4mv2") and field == "gap_eV": return "PCQM4Mv2 · DFT · HOMO–LUMO 能隙"
    if key == "aqsoldb" and field == "Solubility": return "AqSolDB · 实验汇编 · log S"
    if key in ("solquest_egp", "solquest_gdb17"):
        if field == "energy_Ha": return "SolQuest · BP-TZVPD · 总能量"
        for solvent, sf in solquest.SOLV_FIELDS.items():
            if field == sf: return f"{solquest.SOLQUEST_METHOD} · {solvent} · 溶剂化自由能"
    if key == "solquest_qm9ipea":
        if field in ("ip_eV", "ea_eV"): return f"SolQuest · {solquest.QM9IPEA_METHOD} · {'电离能' if field == 'ip_eV' else '电子亲和能'}"
        if field in ("homo_eV", "lumo_eV"): return "SolQuest · DF-HF · " + ("HOMO" if field == "homo_eV" else "LUMO")
    if key == "tmqm": return "tmQM · GFN2-xTB · 极化率" if field == "polarizability" else "tmQM · TPSSh-D3BJ/def2-SVP · " + field
    return (key or "CSV") + " · 读取列 " + field
def bind(rules, key): rules.dataset, rules.origins = key, [column_method(key, r) if r["source"] == "column" else None for r in rules]; return rules
def validate_library(rules, key):
    if key == "qm9":
        for r in rules:
            if r["source"] == "column" and (f := r["field"]) in QM9 and r["unit"] != QM9[f][1]: raise ValueError(f"QM9 字段 {f} 的单位应为 {QM9[f][1]}")
    return bind(rules, key)
def display_origin(rules, index, origin): return rules.origins[index] if origin == "input" and rules.origins[index] else origin
