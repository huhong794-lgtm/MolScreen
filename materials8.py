"""Materials descriptors. No model result is written to the DFT vault."""
import gzip, json, math
from functools import lru_cache
from pathlib import Path
import numpy as np
from rdkit import Chem
from rdkit.Chem import Descriptors as M, rdMolDescriptors as D
HSP, SOL = {"delta_d": 18., "delta_p": 8., "delta_h": 6.}, {"solvent": "O"}
OPT = {"lambda_abs": ("最大吸收波长", "nm", SOL), "lambda_em": ("最大发射波长", "nm", SOL), "stokes_cm": ("Stokes 位移", "cm⁻¹", SOL), "plqy": ("光致发光量子产率 PLQY", "1", SOL), "lifetime_ns": ("荧光寿命", "ns", SOL)}
SHAPE = {"aspect_3d": ("三维长宽比 · 长轴/次轴", "1"), "plane_rms": ("重原子离面 RMS", "Å")}
STRUCT = {"conj_size": ("最大共轭连通片原子数", "1"), "sym_fraction": ("等价重原子冗余比例", "1"), "aromatic_ratio": ("芳香重原子占比", "1"), "flex_ratio": ("可旋转键 / 重原子键", "1"), "ring_min": ("最小环大小", "1"), "ring_max": ("最大环大小", "1"), "reactive_sites": ("烯基及环氧聚合位点数", "1"), "ligand_sites": ("潜在配位原子数", "1", {"donors": "N,O,S,P"})}
EQUIV = {"epoxy_eq": ("环氧当量 EEW", "g/eq"), "alkene_eq": ("非芳香 C=C 当量", "g/eq"), "crosslink_f": ("理论交联官能度 · 烯基与环氧", "1")}
ML, XTB = ("ml_homo", "ml_lumo", "ml_gap"), ("xtb_homo_eV", "xtb_lumo_eV", "xtb_gap_eV", "xtb_mu", "xtb_q_min", "xtb_q_max")
XTB_METHOD = "GFN2-xTB 6.8.0 · 气相单点预筛 · 单一闭壳层分子 ≤36 重原子（含 C/H/N/O/F/B/Si/P/S/Cl/Br/I，电荷 −2~+2），建议置于 RDKit 初筛之后，不写入 DFT 库"
DERIVED = {"transfer_dg", "dipole_density", "hansen_ra", "hansen_red", "poly_gp", "ceiling_c", *ML, *XTB}
_XTB_VALS, _IMP = {"xtb_homo_eV": "homo_eV", "xtb_lumo_eV": "lumo_eV", "xtb_gap_eV": "gap_eV", "xtb_mu": "mu"}, "需导入 · 同工况实验或文献数据"
_GROUPS = (
    ("结构与组成", "rdkit", "RDKit · 二维拓扑及对称等价类", STRUCT), ("分子形状", "rdkit", "ETKDGv3 · 单构象主轴分析", SHAPE),
    ("胶黏剂与涂层", "local", "结构估算 · 环氧三元环及非芳香 C=C", EQUIV), ("有机储能", "rdkit", "法拉第定律 · 按指定电子数和分子量", {"capacity_mah": ("理论比容量", "mAh/g", {"electrons": 1})}),
    *(("模型加速", "local", f"QM9 神经网络预测 · 随机留出 MAE {e} eV · 仅中性无形式电荷 CHONF 单分子，≤9 重原子，优先采用库内 DFT", {f: ("ML 预测 " + t, "eV")}) for f, t, e in zip(ML, ("HOMO", "LUMO", "HOMO–LUMO 能隙"), (.154, .169, .222))),
    ("模型加速", "local", XTB_METHOD, dict(zip(XTB, (("xTB 预筛 HOMO", "eV"), ("xTB 预筛 LUMO", "eV"), ("xTB 预筛 HOMO–LUMO 能隙", "eV"), ("xTB 预筛偶极矩", "D"), ("xTB 最小原子电荷", "e"), ("xTB 最大原子电荷", "e"))))),
    ("绿色溶剂", "local", "Hansen · 目标三参数请按材料修改，色散差平方系数 4", {"hansen_ra": ("Hansen 距离 Ra", "MPa½", HSP), "hansen_red": ("相对能量差 RED = Ra/R₀", "1", {**HSP, "radius0": 6.})}),
    ("绿色溶剂", "local", "SolQuest · COSMO-RS 300 K · 终态减始态", {"transfer_dg": ("转移自由能 ΔΔG", "kcal/mol", {"from_sol": "h2o", "to_sol": "acetonitrile"})}),
    ("绿色溶剂", "local", "库内或导入 mu / RDKit 单构象体积", {"dipole_density": ("偶极矩密度", "D/Å³")}), ("绿色溶剂", "local", "BigSolDB 2.0 · 同溶剂同温度中位数 / 导入", {"big_log_s": ("指定溶剂 log₁₀ S", "log(mol/L)", {**SOL, "temp_c": 25})}),
    ("高分子材料", "local", "PolySol · 候选为溶剂，1 可溶，冲突留空", {"polysol": ("指定聚合物可溶性", "0/1", {"polymer": "Poly(styrene) atactic"})}), ("有机光电", "local", "Joung v3 · 同溶剂文献中位数 / 导入", OPT),
    ("高分子材料", "local", _IMP, {"poly_tg": ("玻璃化转变 Tg", "°C"), "poly_tm": ("聚合物熔点 Tm", "°C"), "poly_td": ("热分解温度 Td", "°C"), "poly_sp": ("标准聚合熵 ΔSp", "J/(mol·K)"), "poly_hp": ("标准聚合焓 ΔHp", "kJ/mol"), "flory_chi": ("Flory–Huggins χ", "1"), "poly_mn": ("数均分子量 Mn", "g/mol"), "poly_mw": ("重均分子量 Mw", "g/mol"), "comonomer_pct": ("共聚单元摩尔分数", "%")}),
    ("高分子材料", "local", "需导入 poly_hp 和 poly_sp · 标准态，假定焓熵恒定", {"poly_gp": ("标准聚合自由能 ΔGp", "kJ/mol", {"temp_c": 25}), "ceiling_c": ("标准态上限温度 Tc", "°C")}),
    ("分离与吸附", "local", _IMP, {"ffv": ("分数自由体积 FFV", "1"), "otr": ("氧气透过率 OTR", "cm³/(m²·d)"), "wvtr": ("水蒸气透过率 WVTR", "g/(m²·d)"), "permeability": ("气体渗透系数", "Barrer"), "ads_capacity": ("吸附容量", "mmol/g"), "ads_selectivity": ("吸附选择性", "1"), "perm_selectivity": ("渗透选择性", "1")}),
    ("有机光电", "local", _IMP, {"ct_distance": ("电荷转移距离", "Å"), "exciton_binding": ("激子结合能", "eV")}), ("催化与配体", "local", _IMP, {"vbur": ("埋藏体积 %Vbur", "%"), "cone_angle": ("Tolman 锥角", "°"), "sterimol_l": ("Sterimol L", "Å"), "sterimol_b1": ("Sterimol B1", "Å"), "sterimol_b5": ("Sterimol B5", "Å"), "denticity": ("实际配位齿数", "1"), "bite_angle": ("咬合角", "°"), "metal_charge": ("金属中心电荷", "e"), "dissoc_dg": ("解离自由能", "kJ/mol")}),
    ("热管理材料", "local", _IMP, {"latent_heat": ("相变潜热", "J/g"), "heat_cp": ("定压比热容", "J/(g·K)"), "thermal_k": ("热导率", "W/(m·K)")}), ("有机储能", "local", _IMP, {"redox_v": ("氧化还原电位 · 需注明参比", "V"), "specific_capacity": ("实测比容量", "mAh/g")}),
    ("电子结构", "external", "Gaussian Polar · 静态张量", {"polar_aniso": ("极化率各向异性", "a₀³")}), ("有机光电", "external", "Gaussian TD-DFT · 基态几何垂直激发", {"td_s1": ("最低单重激发态 S₁", "eV"), "td_t1": ("最低三重激发态 T₁", "eV"), "td_est": ("单三重态能差 ΔEST", "eV"), "td_f": ("S₁ 振子强度", "1"), "td_lambda": ("S₁ 跃迁波长", "nm")}))
def register(g):
    for args in _GROUPS: g(*args)
@lru_cache(1)
def meta(): return json.loads(Path(__file__).with_name("materials8.json").read_text(encoding="utf8"))
@lru_cache(1)
def data():
    with gzip.open(Path(__file__).with_name("materials8.gz"), "rt", encoding="utf8") as s: return json.load(s)
def validate(p):
    if "solvent" in p:
        import catalog
        if len(Chem.GetMolFrags(catalog.reference(p["solvent"]))) != 1: raise ValueError("请填单一溶剂 SMILES")
    if "from_sol" in p:
        import solquest
        if p["from_sol"] == p["to_sol"] or not {p["from_sol"], p["to_sol"]} <= set(solquest.SOLVENTS): raise ValueError("请选择两种不同的 SolQuest 溶剂")
    if "donors" in p and not set(p["donors"].replace(" ", "").split(",")) <= {"N", "O", "S", "P", "C", "Se", "As"}: raise ValueError("请用英文逗号分隔配位元素 N,O,S,P,C,Se,As")
    if "polymer" in p and p["polymer"] not in meta()["polymers"]: raise ValueError("请选择表内聚合物")
    if "electrons" in p and (not 1 <= p["electrons"] <= 100 or p["electrons"] % 1): raise ValueError("电子数需为 1–100 的整数")
    if p.get("radius0", 1) <= 0 or any(p.get(k, 0) < 0 for k in HSP): raise ValueError("Hansen 参数须非负，半径须为正")
def sites(m): return [len(m.GetSubstructMatches(Chem.MolFromSmarts(q))) for q in ("[O;r3]1[C;r3][C;r3]1", "[C]=[C]")]
_STRUCT_FN = {
    "capacity_mah": lambda m, p: p["electrons"] * 96485.33212 / (3.6 * M.MolWt(m)), "reactive_sites": lambda m, _: sum(sites(m)),
    "ligand_sites": lambda m, p: sum(a.GetSymbol() in p["donors"].replace(" ", "").split(",") and a.GetFormalCharge() <= 0 for a in m.GetAtoms()),
    "aromatic_ratio": lambda m, _: sum(a.GetIsAromatic() for a in m.GetAtoms()) / m.GetNumHeavyAtoms(),
    "sym_fraction": lambda m, _: 1 - len(set(r := Chem.CanonicalRankAtoms(m, breakTies=False))) / len(r), "flex_ratio": lambda m, _: D.CalcNumRotatableBonds(m) / max(1, m.GetNumBonds()),
    "ring_min": lambda m, _: min(map(len, m.GetRingInfo().AtomRings()), default=0), "ring_max": lambda m, _: max(map(len, m.GetRingInfo().AtomRings()), default=0)}
def structure(m, f, p):
    if f in _STRUCT_FN: return _STRUCT_FN[f](m, p)
    if f in SHAPE:
        import catalog; x = Chem.RemoveHs(catalog.conformer(catalog.canon(m))).GetConformer().GetPositions(); s = np.linalg.svd(x - x.mean(0), compute_uv=False)
        return (float(s[2] / len(x) ** .5) if len(s) > 2 else 0.) if f == "plane_rms" else (float(s[0] / s[1]) if len(s) > 1 and s[1] > 1e-6 else None)
    groups = {}
    for b in m.GetBonds():
        if b.GetIsConjugated():
            grp = groups.get(i := b.GetBeginAtomIdx(), {i}) | groups.get(j := b.GetEndAtomIdx(), {j})
            for k in grp: groups[k] = grp
    return max(map(len, groups.values()), default=0)
def condition(f, p): import catalog; return p["polymer"] if f == "polysol" else catalog.canon(catalog.reference(p["solvent"])) + ("@" + str(round(float(p["temp_c"]) or 0., 5)) if f == "big_log_s" else "")
def lookup(f, p, a, m, key):
    import catalog; name = catalog.SPECS[f]["method"]
    if f in EQUIV: n = sites(m); return (sum(n), name) if f == "crosslink_f" else ((M.MolWt(m) / c, name) if (c := n[int(f == "alkene_eq")]) else (None, "无对应官能团"))
    if f in ML: import orbital8; return (v[ML.index(f)], name) if (v := orbital8.predict(key)) else (None, "超出模型适用范围或预测异常")
    if f in XTB:
        import fast_screen
        if not (row := fast_screen.lookup_single(key)) or "error" in row: return None, (row or {}).get("error") or "xTB 暂不可用或超出适用范围"
        if f in ("xtb_q_min", "xtb_q_max"): return (float((min if f == "xtb_q_min" else max)(qs)), name) if (qs := row.get("charges")) else (None, "xTB 未返回原子电荷")
        return (float(val), name) if (val := row.get("values", {}).get(_XTB_VALS[f])) is not None else (None, "带电分子不计偶极矩" if f == "xtb_mu" else "xTB 未返回该项数值")
    if f in ("hansen_ra", "hansen_red"):
        v = [catalog.lookup("hansen_" + k, {}, a, m, key)[0] for k in "dph"]
        return (math.sqrt(sum(w * (x - p[k]) ** 2 for w, x, k in zip((4, 1, 1), v, HSP))) / p.get("radius0", 1), f"{name} {p}") if None not in v else (None, "Hansen 三参数不全")
    if f == "transfer_dg":
        from solquest import SOLV_FIELDS; x, y = (a.get(SOLV_FIELDS[p[k]]) for k in ("from_sol", "to_sol"))
        return (float(y) - float(x), f"{name} {p['from_sol']} → {p['to_sol']}") if x not in (None, "") and y not in (None, "") else (None, "需要同一记录两种溶剂的自由能")
    if f == "dipole_density": return (float(a["mu"]) / catalog.rd_value(m, dict(field="volume")), name) if a.get("mu") not in (None, "") else (None, "缺少偶极矩 mu (D)")
    if f in ("poly_gp", "ceiling_c"):
        if any(a.get(k) in (None, "") for k in ("poly_hp", "poly_sp")): return None, "需导入标准聚合焓和熵"
        h, s = float(a["poly_hp"]), float(a["poly_sp"]) / 1000
        return (h - (p["temp_c"] + 273.15) * s, f"{name} {p['temp_c']} °C") if f == "poly_gp" else ((h / s - 273.15, name) if h < 0 and s < 0 else (None, "仅适用于聚合焓和熵均为负的上限温度"))
    if f in OPT or f in ("big_log_s", "polysol"):
        cond = condition(f, p)
        return (hit[0], f"{name} · {cond} · n={hit[2]} · 示例来源 {hit[1]}") if (hit := data()[f].get(cond, {}).get(key)) is not None else (None, "该结构和工况无可用数据 · " + cond)
def coverage(rules):
    import catalog; by = []
    for r in rules:
        f, p = r["field"], r.get("params", {})
        if f not in catalog.LOCAL or r["source"] != "local": continue
        if f in OPT or f in ("big_log_s", "polysol"): validate(p); s = set(data()[f].get(condition(f, p), {}))
        elif f in ("hansen_ra", "hansen_red"): s = {k for k, a in catalog.table().items() if all("hansen_" + v in a for v in "dph")}
        elif catalog.coverage()[f]:
            s = {k for k, a in catalog.table().items() if f in a or (f == "dielectric" and "dielectric_fit" in a)}
            if f in catalog.TEMP: s = {k for k in s if catalog.lookup(f, p, {}, Chem.MolFromSmiles(k) if f == "density" else None, k)[0] is not None}
        else: continue
        by.append((catalog.SPECS[f]["name"], s))
    return dict(items=[[n, len(s)] for n, s in by], common=len(set.intersection(*(s for _, s in by))) if by else None)
