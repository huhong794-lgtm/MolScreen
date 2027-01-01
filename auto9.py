"""Estimates kept distinct from measured/imported values, with explicit applicability checks."""
import json, math
from functools import lru_cache
from pathlib import Path
import numpy as np
from rdkit import Chem
from rdkit.Chem import AllChem, Descriptors as M

TEMP, AUTO, _SITE = {"temp_c": 25}, set(), {"site_pattern": "[P;X3]", "bond_length": 2.28}
SHAPE = {"geom_vbur": ("埋藏体积分数 %Vbur · 模拟配位", "%"), "geom_cone": ("轴向包络锥角 · 近似", "°"), "geom_l": ("Sterimol L · 近似", "Å"), "geom_b1": ("Sterimol B1 · 近似", "Å"), "geom_b5": ("Sterimol B5 · 近似", "Å")}
_LOCAL_SPECS = (
    ("热管理材料", "CRC 查表，缺失时 Joback 基团估算 · 小分子固液相变", {"auto_hfus": ("熔融潜热 ΔHfus", "J/g")}), ("热管理材料", "Perry / Poling，缺失时 Joback + Rowlinson–Bondi 估算 · 假设液态", {"auto_cp": ("液态定压比热容 Cp", "J/(g·K)", TEMP)}), ("热管理材料", "Perry，缺失时 Sato–Riedel 估算 · 假设液态", {"auto_k": ("液态热导率", "W/(m·K)", TEMP)}),
    ("热管理材料", "Joback 基团估算 · 理想气体", {"gas_cp": ("气态定压比热容 Cp", "J/(g·K)", TEMP)}), ("热管理材料", "Joback 基团估算 · 常压沸点", {"auto_hvap": ("沸点汽化潜热", "J/g")}), ("绿色溶剂", "Joback 基团估算 · 中性有机物", {"auto_tc": ("临界温度估算", "°C"), "auto_pc": ("临界压力估算", "MPa"), "auto_vc": ("临界摩尔体积估算", "cm³/mol")}),
    ("绿色溶剂", "Hildebrand 正规溶液 · χ 焓项近似 · 溶剂密度与 Hansen 总参数查表", {"chi_h": ("Flory–Huggins χ 焓项", "1", {"target_delta": 18.0, **TEMP})}), ("分离与吸附", "液态分子体积 / 摩尔体积 · 非聚合物膜 FFV", {"packing_v": ("液态分子体积占比", "1", TEMP)}), ("高分子材料", "LaMaLab 实验汇编 → 相似重复单元估算 · 留出 MAE 22.4 °C，仅双端 * 重复单元或单末端烯基假设均聚", {"tg_auto": ("聚合物玻璃化转变 Tg · 查表与估算", "°C")}),
    ("高分子材料", "聚合焓结构估算 · ΔSp 为用户设定的场景假设，不能当作预测熵", {"est_dgp": ("聚合自由能 ΔGp · 情景估算", "kJ/mol", {"entropy_p": -100.0, **TEMP}), "est_ceiling": ("上限温度 Tc · 情景估算", "°C", {"entropy_p": -100.0})}), ("高分子材料", "理想等官能度双官能团逐步聚合 · 不计环化及端基，限输入重复单元", {"step_mn": ("理想数均分子量 Mn", "g/mol", {"conversion": 0.98}), "step_mw": ("理想重均分子量 Mw", "g/mol", {"conversion": 0.98})}),
    ("催化与配体", "单构象自由配体 + 虚拟金属 · 近似位阻，指定唯一配位原子 SMARTS，默认三价磷", {k: (a, b, dict(_SITE)) for k, (a, b) in SHAPE.items()}), ("催化与配体", "自由配体几何 · 两个配位点到虚拟金属等距，非优化配合物", {"geom_bite": ("配位咬合角 · 几何估算", "°", dict(_SITE))}), ("催化与配体", "按显式金属连接统计 · 不推断未画出的配位键", {"bound_donors": ("金属直接配位的 N/O/P/S 原子数", "1"), "bound_dent": ("单一配体最大显式齿数", "1")}),
    ("胶黏剂与涂层", "结构计数 · N–H 活泼氢近似", {"ahew": ("胺氢当量 AHEW", "g/eq"), "amine_h": ("非酰胺伯仲胺上的氢数", "1")}), ("有机储能", "RDKit 醌羰基计数 · 假设每对醌羰基接受 2 e⁻，非实测", {"quinone_q": ("醌类理论比容量", "mAh/g")}),
)

def register(group):
    for cat, how, d in _LOCAL_SPECS: group(cat, "local", how, d); AUTO.update(d)
    group("有机光电", "external", "Gaussian · 气相垂直 ΔSCF 基本能隙 − TD-DFT S₁", {"calc_exciton": ("激子结合能 · 分子近似", "eV")})
    group("有机储能", "external", "Gaussian · SMD 水相优化能差，绝对 SHE 取 4.44 V，忽略热与标准态修正", {"est_oxidation": ("单电子氧化电位估算 · vs SHE", "V"), "est_reduction": ("单电子还原电位估算 · vs SHE", "V")})
def validate(p):
    for bad, msg in (("site_pattern" in p and (not (s := Chem.MolFromSmarts(p["site_pattern"])) or s.GetNumAtoms() != 1 or not 1 <= p["bond_length"] <= 4), "配位 SMARTS 需为单个原子，距离为 1–4 Å"),
                     (not 0 <= p.get("conversion", 0) < 1, "转化率范围为 0 ≤ p < 1"), (not 0 < p.get("target_delta", 1) < 100, "请核对目标溶解度参数"),
                     ("entropy_p" in p and not -1000 <= p["entropy_p"] < 0, "请填负的聚合熵假设值，单位 J/(mol·K)")):
        if bad: raise ValueError(msg)
@lru_cache(1)
def thermal_data():
    doc = json.loads(Path(__file__).with_name("therm9.json").read_text(encoding="utf-8")); return doc["data"], [(Chem.MolFromSmarts(d["smarts"]), d) for d in doc["groups"]]
def groups(m, patterns):
    if len(Chem.GetMolFrags(m)) != 1 or not 1 <= m.GetNumHeavyAtoms() <= 60 or not any(a.GetAtomicNum() == 6 for a in m.GetAtoms()) or any(a.GetFormalCharge() or a.GetNumRadicalElectrons() or a.GetIsotope() for a in m.GetAtoms()): return []
    seen, out = set(), []
    for query, coeff in patterns:
        for hit in m.GetSubstructMatches(query):
            if seen.intersection(hit): return []
            seen.update(hit); out.append(coeff)
    return out if len(seen) == m.GetNumAtoms() else []
def thermal(m, f, p, key):
    import catalog; t, mw = p.get("temp_c", 25) + 273.15, M.MolWt(m); table, patterns = thermal_data()
    cas = catalog.table().get(key, {}).get("cas", ""); entry, note = table.get(cas, {}), f" · {t:.2f} K"
    if f == "auto_hfus" and entry.get("hf", 0) > 0: return entry["hf"] / mw, "CRC 熔融焓 · CAS " + cas
    if f == "auto_cp" and t == 298.15 and entry.get("cp25", 0) > 0: return entry["cp25"] / mw, "Poling 液态 Cp" + note
    if f in ("auto_k", "auto_cp") and (row := entry.get("k" if f == "auto_k" else "cp")) and row[0] <= t <= row[1] and (v := sum(a * t ** i for i, a in enumerate(row[2:]))) > 0:
        return v / (1 if f == "auto_k" else 1000 * mw), "Perry 液态关联式" + note
    missing = (None, "超出估算适用域或基团无法完整分配")
    if not (parts := groups(m, patterns)): return missing
    tot = lambda k: sum(g[k] if g.get(k) is not None else math.nan for g in parts)
    pos = lambda v, src: (v, src) if math.isfinite(v) and v > 0 else missing
    direct = {"auto_hfus": ((tot("Hfus") - 0.88) * 1000 / mw, "Joback 熔融潜热估算"), "auto_hvap": ((tot("Hvap") + 15.3) * 1000 / mw, "Joback 沸点汽化潜热估算"), "auto_vc": (17.5 + tot("Vc"), "Joback 临界体积估算")}
    if f in direct: return pos(*direct[f])
    tb, x = 198.2 + tot("Tb"), tot("Tc"); factor, pressure = 0.584 + 0.965 * x - x * x, 0.113 + 0.0032 * m.GetNumAtoms(onlyExplicit=False) - tot("Pc")
    pc, tc = (pressure ** -2 if pressure > 0 else math.nan), (tb / factor if 0 < factor < 1 else math.nan)
    if f == "auto_tc": return (tc - 273.15, "Joback 临界温度估算") if tc > 0 else missing
    if f == "auto_pc": return pos(pc * 0.1, "Joback 临界压力估算")
    cp = sum((tot(k) + v) * t ** i for i, (k, v) in enumerate(zip(("Cpa", "Cpb", "Cpc", "Cpd"), (-37.93, 0.210, -0.000391, 0.000000206))))
    if f == "gas_cp": return pos(cp / mw, "理想气体 · Joback 估算" + note) if 200 <= t <= 1000 else missing
    if "crit" in entry: tc, _, omega = entry["crit"]
    elif tc > tb > 0 and pc > 1.01325: omega = 3 * math.log10(pc / 1.01325) / (7 * (tc / tb - 1)) - 1
    else: return missing
    if not (tc > tb > 0 and 0.3 <= t / tc <= 0.9 and 150 <= t <= 650): return missing
    u = 1 - t / tc
    if f == "auto_k": return pos(1.1053 * ((3 + 20 * u ** (2 / 3)) / (3 + 20 * (1 - tb / tc) ** (2 / 3))) / math.sqrt(mw), "液态 Sato–Riedel + Joback 估算" + note)
    if not -0.4 < omega < 1.5 or not cp > 0: return missing
    return pos((cp + 8.3144626 * (1.45 + 0.45 / u + omega / 4 * (17.11 + 25.2 * u ** (1 / 3) * tc / t + 1.742 / u))) / mw, "液态 Rowlinson–Bondi + Joback 估算" + note)
@lru_cache(1)
def grid():
    n = 12000; i = np.arange(n) + 0.5; z, az, r = 1 - 2 * ((i * 0.7548776662466927) % 1), i * 2.399963229728653, (i / n) ** (1 / 3) * 3.5
    return np.stack((np.cos(az) * np.sqrt(1 - z * z), np.sin(az) * np.sqrt(1 - z * z), z), axis=1) * r[:, None]
@lru_cache(256)
def geometry(key, site_pattern, bond_length, bite):
    import catalog; m = catalog.conformer(key); pts = m.GetConformer().GetPositions()
    if len(ids := [h[0] for h in m.GetSubstructMatches(Chem.MolFromSmarts(site_pattern))]) != (2 if bite else 1): return {}
    if bite: sin = np.linalg.norm(pts[ids[0]] - pts[ids[1]]) / (2 * bond_length); return {"geom_bite": math.degrees(2 * math.asin(sin))} if 0 < sin <= 1 else {}
    i, atom = ids[0], m.GetAtomWithIdx(ids[0])
    if atom.GetSymbol() not in ("P", "N", "As", "O", "S") or atom.GetFormalCharge() != 0: return {}
    arms = pts[[a.GetIdx() for a in atom.GetNeighbors()]] - pts[i]
    if not len(arms) or np.linalg.norm(dvec := (arms / np.linalg.norm(arms, axis=1)[:, None]).sum(0)) < 0.2: return {}
    axis = dvec / np.linalg.norm(dvec); v = pts - pts[i] + axis * bond_length; radii = np.array([Chem.GetPeriodicTable().GetRvdw(a.GetAtomicNum()) for a in m.GetAtoms()])
    if min(radii) <= 0: return {}
    dot = v @ axis; a = np.cross(axis, np.eye(3)[np.argmin(abs(axis))]); a /= np.linalg.norm(a); phi = np.arange(720) * np.pi / 360
    widths = (np.outer(v @ a, np.cos(phi)) + np.outer(v @ np.cross(axis, a), np.sin(phi)) + radii[:, None]).max(0); d = np.linalg.norm(v, axis=1)
    if np.any(d <= radii): return {}
    cone, samples = 2 * np.max(np.arccos(np.clip(dot / d, -1, 1)) + np.arcsin(radii / d)), grid(); occ = np.zeros(len(samples), bool)
    for pos, r, dist, at in zip(v, radii, d, m.GetAtoms()):
        if at.GetAtomicNum() != 1 and dist < 3.5 + r: diff = samples - pos; occ |= np.einsum("ij,ij->i", diff, diff) < r * r
    return dict(geom_vbur=100 * occ.mean(), geom_cone=math.degrees(cone), geom_l=max(dot + radii), geom_b1=min(widths), geom_b5=max(widths))
def calc(f, p, a, m, key):
    import catalog
    if f == "tg_auto": import tg9; return tg9.tg(m)
    if f.startswith("auto_") or f == "gas_cp": return thermal(m, f, p, key)
    label = catalog.SPECS[f]["method"]
    if f.startswith("geom_"):
        try: q = geometry(key, p["site_pattern"], p["bond_length"], f == "geom_bite").get(f)
        except (ValueError, RuntimeError): q = None
        return (float(q), f"{label} · {p}") if q is not None else (None, "配位点数量、构象或轴向不适用")
    if f in ("bound_donors", "bound_dent"):
        if len(metals := [x for x in m.GetAtoms() if x.GetAtomicNum() in (*range(21, 31), *range(39, 49), *range(72, 81))]) != 1: return None, "需要单一过渡金属中心"
        if not (donors := {b.GetIdx() for b in metals[0].GetNeighbors() if b.GetSymbol() in ("P", "O", "N", "S")}): return None, "无显式 N/O/P/S 配位键"
        if f == "bound_donors": return len(donors), label
        graph = Chem.RWMol(m)
        for b in metals[0].GetNeighbors(): graph.RemoveBond(b.GetIdx(), metals[0].GetIdx())
        return max(len(donors.intersection(frag)) for frag in Chem.GetMolFrags(graph)), label
    if f == "quinone_q":
        hits = m.GetSubstructMatches(Chem.MolFromSmarts("[$([C;R](=O)@[C;R](=O)),$([C;R](=O)@[C;R]~[C;R]@[C;R](=O))]"))
        return (96485.33212 * len(hits) / (3.6 * M.MolWt(m)), label) if hits and not len(hits) % 2 else (None, "无可配对的醌羰基")
    if f in ("amine_h", "ahew"):
        cnt = sum(m.GetAtomWithIdx(i).GetTotalNumHs() for i, in m.GetSubstructMatches(Chem.MolFromSmarts("[N;X3;+0;H1,H2;!$(N-[C,S,P]=[O,S]);!$(N-N)]")))
        return (cnt, label) if f == "amine_h" else ((M.MolWt(m) / cnt, label) if cnt else (None, "未匹配可用的胺氢"))
    if f in ("step_mn", "step_mw"):
        if len(Chem.GetMolFrags(m)) != 1 or sum(x.GetAtomicNum() == 0 and x.GetDegree() == 1 for x in m.GetAtoms()) != 2: return None, "输入需含两个 * 端点的重复单元"
        return M.MolWt(m) * (1 + (conv := p["conversion"]) if f == "step_mw" else 1) / (1 - conv), f"{label} · p={conv}"
    if f in ("est_dgp", "est_ceiling"):
        try: h = catalog.polymerization_enthalpy(m)
        except ValueError: return None, "聚合焓结构模型不适用"
        if f == "est_ceiling" and h >= 0: return None, "非放热反应不适用"
        s = p["entropy_p"] / 1000; return (h / s - 273.15 if f == "est_ceiling" else h - s * (p["temp_c"] + 273.15)), f"{label} · {p}"
    density, src = catalog.lookup("density", {"temp_c": p["temp_c"]}, a, m, key)
    if not density or density < 0: return None, "该温度无液态密度数据"
    volume = M.MolWt(m) / density
    if f == "packing_v":
        try: frac = AllChem.ComputeMolVolume(catalog.conformer(key)) * 0.602214076 / volume
        except (ValueError, RuntimeError): return None, "未能获得分子体积"
        return (frac, f"{label} · {src}") if 0 < frac <= 1 else (None, "体积估算超出物理范围")
    if f != "chi_h": raise ValueError("未知字段")
    if None in (params := [catalog.lookup("hansen_" + k, {}, a, m, key)[0] for k in "dph"]): return None, "缺少溶剂 Hansen 参数"
    return volume * (math.hypot(*params) - p["target_delta"]) ** 2 / (8.314462618 * (p["temp_c"] + 273.15)), f"{label} · {p}"
