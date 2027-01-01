"""Typed catalog for the rule engine, editor and model. All local inputs are data."""
import ast, csv, gzip, io, json, math, re, sqlite3
from collections import Counter
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit
from rdkit import Chem, DataStructs
from rdkit.Chem import AllChem, Descriptors, GraphDescriptors, rdFingerprintGenerator, rdMolDescriptors as D

SPECS, REF = {}, {"reference": ""}
def group(category, source, method, items):
    for f, (name, unit, *other) in items.items(): SPECS[f] = dict(field=f, source=source, name=name, unit=unit, category=category, method=method, params=other[0] if other else {})

_NULL = {"", "na", "n/a", "nan", "none", "null", "-", "—"}
_NONNEG = {"price_cny_g", "ld50", "density", "viscosity", "vapor_pressure", "surface_tension"}
_RING_SAT = {3: 27.5, 4: 26.3, 5: 6.2, 6: 0.0, 7: 6.3, 8: 9.5, 9: 12.9, 10: 12.3, 11: 5.9, 12: 4.1, 13: 4.0, 14: 1.0, 15: 0.0, 16: 0.0}
_RING_UNSAT = {3: 54.0, 4: 30.0, 5: 5.9, 6: 1.0}
_ROP = ((5, "O", None, True, 5.4), (4, "O", None, True, -74.4), (6, "O", 1, True, -27.4), (7, "O", None, True, -28.8), (6, "N", None, True, -7.1), (7, "N", None, True, -13.8),
        (3, "O", None, False, -94.5), (4, "O", None, False, -105.1), (5, "O", None, False, -23.4), (6, "O", 2, True, -22.9), (6, "O", 2, False, -18.0), (7, "O", 2, False, -5.0))

for _cat, _src, _meth, _items in (
    ("结构与组成", "rdkit", "RDKit · 二维", {"fraction_csp3": ("sp³ 碳比例", "1"), "bertz": ("分子复杂度 Bertz CT", "1"), "stereo_count": ("手性中心数（含未指派）", "1"), "mass_pct": ("指定元素质量分数", "%", {"element": "F"}), "group_count": ("官能团数量", "1", {"smarts": "[OX2H]"}), "sa_score": ("合成难度 SA Score", "1"), "molar_refractivity": ("摩尔折射度 MR", "cm³/mol"), "hetero_count": ("杂原子数", "1"), "labute_area": ("Labute 近似表面积", "Å²")}),
    ("分子形状", "rdkit", "RDKit · ETKDGv3 单构象 + MMFF/UFF", {"volume": ("分子体积", "Å³"), "sasa": ("溶剂可及表面积 · 探针 1.4 Å", "Å²"), "spherocity": ("球形度指数", "1"), "npr1": ("归一化主惯性矩 NPR1", "1"), "npr2": ("归一化主惯性矩 NPR2", "1"), "gyration": ("回转半径", "Å")}),
    ("聚合物", "rdkit", "Benson 环修正模型估算", {"ring_strain": ("环张力能 (RSE 估算)", "kcal/mol")}),
    ("聚合物", "rdkit", "文献典型值 / 键能差估算", {"poly_enthalpy": ("聚合焓 (ΔHp 估算)", "kJ/mol")}),
    ("参照与公式", "rdkit", "Morgan r=2 · 2048 bit · Tanimoto", {"similarity": ("参照分子相似度", "1", REF)}),
    ("参照与公式", "local", "参照计算", {"relative": ("相对参照值", "1", dict(reference="", metric="mol_wt", mode="difference"))}),
    ("参照与公式", "local", "自定义公式", {"formula": ("自定义数学指标", "1", {"expression": "tpsa / labute_area"})}),
    ("物性与溶解度", "local", "本地关联式 / 导入", {"density": ("饱和液体密度", "g/cm³"), "viscosity": ("液体动力黏度", "mPa·s"), "vapor_pressure": ("饱和蒸气压", "kPa"), "surface_tension": ("表面张力", "mN/m"), "dielectric": ("相对介电常数", "1"), "refractive_index": ("折射率 nD", "1")}),
    ("物性与溶解度", "local", "结构查表 / 导入", {"hvap": ("汽化焓 · 298 K", "kJ/mol"), "critical_c": ("临界温度", "°C"), "pka_acid": ("酸性 pKa · OPERA a", "1"), "pka_base": ("碱性 pKa · OPERA b", "1"), "hansen_d": ("Hansen 色散 δD", "MPa½"), "hansen_p": ("Hansen 极性 δP", "MPa½"), "hansen_h": ("Hansen 氢键 δH", "MPa½")}),
    ("物性与溶解度", "local", "需导入", {"donor_number": ("给体数 DN", "kcal/mol"), "acceptor_number": ("受体数 AN", "1")}),
    ("安全与环境", "rdkit", "OECD 2021 · 结构提示", {"pfas": ("PFAS 结构提示", "0/1")}),
    ("安全与环境", "local", "结构查表 / 导入", {"ld50": ("大鼠经口 LD₅₀ · CATMoS", "mg/kg"), "ready_biodeg": ("易生物降解 · OPERA", "0/1"), "log_bcf": ("生物富集 log BCF", "1"), "gwp100": ("全球变暖潜势 GWP₁₀₀ · AR6", "1"), "odp": ("臭氧消耗潜势 ODP2 Design", "1"), "flash_c": ("闪点", "°C"), "ignition_c": ("自燃温度", "°C"), "lfl_pct": ("可燃下限", "vol%"), "ufl_pct": ("可燃上限", "vol%")}),
    ("安全与环境", "local", "需导入", {"ghs": ("GHS 危险说明代码匹配", "0/1", {"code": "H225"}), "carcinogen": ("致癌性分类标记", "0/1"), "mutagen": ("致突变性分类标记", "0/1"), "reprotoxic": ("生殖毒性分类标记", "0/1"), "flammability": ("NFPA 704 易燃性等级", "0–4")}),
    ("采购与可用性", "local", "需导入 · 供应商报价", {"in_stock": ("现货", "0/1"), "purity_pct": ("纯度", "%"), "price_cny_g": ("价格", "元/g"), "supplier": ("供应商名称匹配", "0/1", {"text": ""}), "has_url": ("有采购链接", "0/1")}),
    ("采购与可用性", "local", "登记号查表 / 导入", {"has_cas": ("有 CAS 号", "0/1")}),
    ("静电势表面", "external", "Gaussian · ρ=0.001 a.u. · 面积加权", {"esp_range": ("ESP 极差", "kcal/mol"), "esp_avg": ("ESP 表面均值", "kcal/mol"), "mpi": ("分子极性指数 MPI", "kcal/mol"), "esp_pos_area": ("正静电势面积 A⁺", "Å²"), "esp_neg_area": ("负静电势面积 A⁻", "Å²"), "esp_area": ("等密度面总面积", "Å²"), "esp_neg_fraction": ("负静电势面积占比", "1"), "esp_variance": ("总方差 σ²tot", "(kcal/mol)²"), "esp_balance": ("静电势平衡参数 ν", "1")}),
    ("电子结构", "external", "Gaussian · 中性闭壳层", {"polar_iso": ("各向同性极化率", "a₀³"), "vip": ("垂直电离能 VIP", "eV"), "vea": ("垂直电子亲和能 VEA", "eV"), "hardness": ("化学硬度 η", "eV"), "softness": ("化学软度 S", "eV⁻¹"), "electronegativity": ("电负性 χ", "eV"), "electrophilicity": ("亲电指数 ω", "eV"), "hirshfeld_min": ("Hirshfeld 最小原子电荷", "e"), "hirshfeld_max": ("Hirshfeld 最大原子电荷", "e"), "fukui_plus": ("最大凝聚 Fukui f⁺", "1"), "fukui_minus": ("最大凝聚 Fukui f⁻", "1"), "reorg_hole": ("空穴内重组能", "eV"), "reorg_electron": ("电子内重组能", "eV"), "solvation_water": ("SMD 水溶剂化自由能近似 · 固定几何", "kcal/mol")}),
    ("电子结构", "local", "需导入 · 指定计算结果", {"bde": ("指定键解离焓 BDE", "kcal/mol", {"bond": ""}), "pair_energy": ("指定分子对结合能", "kcal/mol", REF), "npa_min": ("NPA 最小原子电荷", "e"), "npa_max": ("NPA 最大原子电荷", "e")}),
    ("电子结构", "external", "Gaussian · 指定任务", {"calc_npa_min": ("NPA 最小原子电荷 · 计算", "e"), "calc_npa_max": ("NPA 最大原子电荷 · 计算", "e"), "calc_bde": ("均裂 BDE · 298 K", "kcal/mol", {"bond": "[C]-[Cl]"}), "calc_pair": ("分子对结合能 · 单初始构型", "kcal/mol", REF)}),
): group(_cat, _src, _meth, _items)
TEMP = {"density", "viscosity", "vapor_pressure", "surface_tension", "dielectric", "refractive_index"}
for _f in TEMP: SPECS[_f]["params"] = {"temp_c": 20 if _f == "refractive_index" else 25}

import materials8 as mat, auto9
mat.register(group)
auto9.register(group)
for _o in SPECS.values():
    if _o["source"] == "external": _o["params"] = {**_o["params"], "protocol": "B3LYP/6-31G(d) Opt"}

RD = {k for k, v in SPECS.items() if v["source"] == "rdkit"}
THREE = {k for k in RD if SPECS[k]["category"] == "分子形状"}
LOCAL = {k for k, v in SPECS.items() if v["source"] == "local"}
INT = {"group_count", "stereo_count", "hetero_count", "pfas", "flammability", "amine_h", "bound_donors", "bound_dent", "conj_size", "ring_min", "ring_max", "reactive_sites", "ligand_sites", "crosslink_f", "denticity"}
FLAGS = {f for f, o in SPECS.items() if o["unit"] == "0/1"}
RANGES = {
    "sa_score": (1, 10), "mass_pct": (0, 100), "purity_pct": (0, 100), "flammability": (0, 4), "esp_balance": (0, 0.25), "ring_strain": (0, 200), "poly_enthalpy": (-200, 200),
    "packing_v": (0, 1), "geom_vbur": (0, 100), "geom_bite": (0, 180), "geom_cone": (0, 360), "comonomer_pct": (0, 100), "vbur": (0, 100), "bite_angle": (0, 180),
    **{k: (0, 1) for k in FLAGS | {"fraction_csp3", "similarity", "npr1", "npr2", "spherocity", "esp_neg_fraction", "ffv", "sym_fraction", "plqy", "aromatic_ratio", "flex_ratio"}},
}
CMR = {"carcinogen": ("H350", "H351"), "mutagen": ("H340", "H341"), "reprotoxic": ("H360", "H361", "H362")}
PUB = {"ghs", "flash_c", "ignition_c", "viscosity", "surface_tension", "vapor_pressure", *CMR}
for _f in PUB: SPECS[_f]["method"] = "PubChem / 导入" if _f in CMR or _f == "ghs" else "PubChem / " + SPECS[_f]["method"]

def check_value(field, v):
    v = float(v)
    if not math.isfinite(v): raise ValueError("必须是有限数值")
    if field in RANGES and not RANGES[field][0] <= v <= RANGES[field][1]: raise ValueError(field + " 超出范围")
    if field in INT | FLAGS and (v < 0 or not v.is_integer()): raise ValueError("请输入非负整数")
    if field in _NONNEG and v < 0: raise ValueError("数值不能为负")
    return v
def _load_gz(name):
    with gzip.open(Path(__file__).with_name(name), "rt", encoding="utf8") as stream: return json.load(stream)
@lru_cache(maxsize=1)
def table(): return _load_gz("catalog_data.gz")
@lru_cache(maxsize=1)
def coverage():
    rows = table().values()
    counts = Counter(f for r in rows for f in r)
    counts["dielectric"] = sum("dielectric" in r or "dielectric_fit" in r for r in rows)
    counts.update(mat.meta()["counts"])
    return counts
@lru_cache(maxsize=1)
def pub_index(): return _load_gz("pubchem_index.gz")
@lru_cache(maxsize=1)
def pub_counts():
    data = pub_index()
    if "counts" in data: return data["counts"]
    return {**{f: len(data.get(f, {})) for f in PUB}, **{f: sum(any(c.startswith(pre) for c in re.findall(r"H[0-9]{3}", v)) for v in data["ghs"].values()) for f, pre in CMR.items()}}
def options():
    cov, pub = coverage(), pub_counts()
    return [dict(x, coverage=cov["cas" if x["field"] == "has_cas" else x["field"]], pubCount=pub.get(x["field"], 0), integer=x["field"] in INT | FLAGS, bounds=RANGES.get(x["field"])) for x in SPECS.values()]

def canon(mol): return Chem.MolToSmiles(mol, canonical=True, isomericSmiles=True)
@lru_cache(maxsize=256)
def reference(s):
    if not isinstance(s, str) or not s.strip() or len(s) > 1000: raise ValueError("请填写参照 SMILES")
    import rdkit_worker
    return rdkit_worker.parse_molecule(s)
fp_gen = rdFingerprintGenerator.GetMorganGenerator(radius=2, fpSize=2048, includeChirality=True)
@lru_cache(maxsize=256)
def ref_fp(s): return fp_gen.GetFingerprint(reference(s))
@lru_cache(maxsize=256)
def conformer(s):
    mol = Chem.AddHs(Chem.MolFromSmiles(s))
    if len(Chem.GetMolFrags(mol)) != 1 or mol.GetNumAtoms() > 300: raise ValueError("三维描述符需单一分子且含氢不超过 300 个原子")
    params = AllChem.ETKDGv3()
    params.randomSeed, params.maxIterations = 612, 80
    if AllChem.EmbedMolecule(mol, params) != 0: raise ValueError("构象生成失败")
    if not (opt := AllChem.MMFFOptimizeMolecule if AllChem.MMFFHasAllMoleculeParams(mol) else (AllChem.UFFOptimizeMolecule if AllChem.UFFHasAllMoleculeParams(mol) else None)): raise ValueError("力场不支持")
    if opt(mol, maxIters=500): raise ValueError("构象优化未收敛")
    return mol

def ring_strain(mol):
    """Benson 型独立环增量估算 (kcal/mol)，不是量化或 MM 构象能量。"""
    if not (rings := mol.GetRingInfo().AtomRings()): return 0.0
    total = 0.0
    for ring in rings:
        if (n := len(ring)) > 16: raise ValueError("大环 (>16元) 环张力估算不可靠")
        atoms = [mol.GetAtomWithIdx(i) for i in ring]
        aromatic, hetero = all(a.GetIsAromatic() for a in atoms), any(a.GetAtomicNum() != 6 for a in atoms)
        unsat = any(mol.GetBondBetweenAtoms(ring[i], ring[(i + 1) % n]).GetBondType() == Chem.BondType.DOUBLE for i in range(n))
        base = {5: 6.0, 6: 0.5}.get(n, 1.0) if aromatic else (_RING_UNSAT[n] if unsat and n in _RING_UNSAT else _RING_SAT.get(n, 0.0))
        total += base * 1.15 if (hetero and not aromatic) else base
    return total
def polymerization_enthalpy(mol):
    """估算烯烃链式聚合焓或内酯/内酰胺开环聚合焓 (kJ/mol)。基于 Benson 环修正与文献典型值。"""
    for ring in mol.GetRingInfo().AtomRings():
        n, atoms = len(ring), [mol.GetAtomWithIdx(i) for i in ring]
        syms = [a.GetSymbol() for a in atoms]
        has_co = any(b.GetBondType() == Chem.BondType.DOUBLE and b.GetOtherAtom(a).GetSymbol() == "O" and b.GetOtherAtom(a).GetIdx() not in ring for a in atoms for b in a.GetBonds())
        for rn, el, cnt, co, val in _ROP:
            if n == rn and has_co == co and (syms.count(el) == cnt if cnt else el in syms): return val
    for b in mol.GetBonds():
        if b.GetBondType() == Chem.BondType.DOUBLE and not b.GetIsAromatic():
            a1, a2 = b.GetBeginAtom(), b.GetEndAtom()
            if a1.GetAtomicNum() == 6 and a2.GetAtomicNum() == 6:
                return -4.184 * ring_strain(mol) if b.IsInRing() else -93.0 + (4 - a1.GetTotalNumHs(includeNeighbors=True) - a2.GetTotalNumHs(includeNeighbors=True)) * 8.5
    raise ValueError("未找到可聚合的 C=C 双键或典型内酯/内酰胺环")

_RD_SIMPLE = {"ring_strain": ring_strain, "poly_enthalpy": polymerization_enthalpy, "stereo_count": lambda m: len(Chem.FindMolChiralCenters(m, includeUnassigned=True, useLegacyImplementation=False)),
              "fraction_csp3": D.CalcFractionCSP3, "hetero_count": D.CalcNumHeteroatoms, "labute_area": D.CalcLabuteASA, "molar_refractivity": Descriptors.MolMR, "bertz": GraphDescriptors.BertzCT}
_SHAPE_FUNCS = {"volume": AllChem.ComputeMolVolume, "spherocity": D.CalcSpherocityIndex, "npr1": D.CalcNPR1, "npr2": D.CalcNPR2, "gyration": D.CalcRadiusOfGyration}
def rd_value(mol, rule):
    import rdkit_worker
    f, p = rule["field"], rule.get("params", {})
    if f in mat.STRUCT or f in mat.SHAPE or f == "capacity_mah": return mat.structure(mol, f, p)
    if f in _RD_SIMPLE: return _RD_SIMPLE[f](mol)
    if f == "mass_pct":
        atoms = Chem.AddHs(mol).GetAtoms()
        return 100 * sum(a.GetMass() for a in atoms if a.GetSymbol() == p["element"]) / sum(a.GetMass() for a in atoms)
    if f == "group_count":
        if len(matches := mol.GetSubstructMatches(rdkit_worker.query(p["smarts"]), useChirality=True, maxMatches=10001)) > 10000: raise ValueError("匹配数量过大")
        return len(matches)
    if f == "pfas": return int(mol.HasSubstructMatch(rdkit_worker.query("[CX4;H0;!$(C-[Cl,Br,I]);!$(C(F)(F)(F)F)](F)F")))
    if f == "sa_score":
        from rdkit.Contrib.SA_Score import sascorer
        return sascorer.calculateScore(mol)
    if f == "similarity": return DataStructs.TanimotoSimilarity(fp_gen.GetFingerprint(mol), ref_fp(p["reference"]))
    m = conformer(canon(mol))
    if f == "sasa":
        from rdkit.Chem import rdFreeSASA
        return rdFreeSASA.CalcSASA(Chem.Mol(m), [Chem.GetPeriodicTable().GetRvdw(a.GetAtomicNum()) for a in m.GetAtoms()])
    return _SHAPE_FUNCS[f](m)

def thermal(f, v, c, mol):
    t = c + 273.15
    if f in ("refractive_index", "dielectric"): return v[1] if abs(t - v[0]) <= 0.061 else None
    if not v[0] <= t <= v[1]: return None
    if f == "surface_tension": return (q := 1 - t / v[1]) ** 1.25 * (v[2] + q * (v[3] + q * v[4]))
    if f == "dielectric_fit": return sum(k * t ** i for i, k in enumerate(v[2:]))
    if f == "density": return None if t > v[4] else v[2] / v[3] ** (1 + (1 - t / v[4]) ** v[5]) * Descriptors.MolWt(mol) * 1e-6
    a, b, c1, d, e = v[2:]
    return math.exp(a + b / t + c1 * math.log(t) + d * t ** e) * (1000 if f == "viscosity" else 0.001)

EXTRA_COLS = ["melting_point_c", "boiling_point_c", "temperature_c", "pressure_kpa", "source_note", "cas", "supplier", "product_url", "quote_date", "bond", "partner_smiles", "ghs_codes", "solvent", "polymer", "repeat_unit", "composition", "conditions", "electrode_ref", "mu"]
COLUMNS = sorted(LOCAL - auto9.AUTO - mat.DERIVED - set(mat.EQUIV) - {"formula", "relative", "ghs", "has_cas", "has_url", "supplier"}) + EXTRA_COLS
def valid_url(text):
    try:
        u = urlsplit(text)
        return u.scheme == "https" and u.hostname and not u.username and not u.password and not re.search(r"[\s\\]", text)
    except ValueError: return False
def supplement(db, upload):
    if not upload: return
    if upload.size > 32 * 1024 ** 2: raise ValueError("补充表最大 32 MB")
    reader = csv.DictReader(io.StringIO(upload.read().decode("utf-8-sig")), strict=True)
    names = reader.fieldnames or []
    if "smiles" not in names or len(names) != len(set(names)) or not set(names).intersection(COLUMNS): raise ValueError("补充表必须含 smiles 及至少一列标准指标，列名不能重复")
    db.execute("CREATE TABLE additions (s TEXT PRIMARY KEY, data TEXT NOT NULL)")
    for row in reader:
        key, record = canon(reference((row.get("smiles") or "").strip())), {k: v.strip() for k, v in row.items() if k in COLUMNS and v and v.strip()}
        if None in row or any(len(v) > 1024 for v in record.values()): raise ValueError("补充表第 %d 行格式不正确" % reader.line_num)
        if record.get("product_url") and not valid_url(record["product_url"]): raise ValueError("采购链接须为 https")
        try: db.execute("INSERT INTO additions VALUES (?,?)", (key, json.dumps(record)))
        except sqlite3.IntegrityError: raise ValueError("补充表中同一结构只能出现一次，请选定一项报价和工况")
    if not db.execute("SELECT 1 FROM additions LIMIT 1").fetchone(): raise ValueError("补充表没有记录")
def attributes(db, rules, key, attrs):
    if not hasattr(rules, "additions"): rules.additions = bool(db.execute("SELECT 1 FROM sqlite_master WHERE name='additions'").fetchone())
    if rules.additions and (row := db.execute("SELECT data FROM additions WHERE s=?", (key,)).fetchone()): return {**attrs, **json.loads(row[0])}
    return attrs
def purchase(attrs, key):
    data = {k: str(attrs.get(k) or "")[:512] for k in ("cas", "supplier", "quote_date", "in_stock", "price_cny_g", "purity_pct", "product_url")}
    data["cas"] = data["cas"] or table().get(key, {}).get("cas", "")
    if not valid_url(data["product_url"]): data["product_url"] = ""
    return {k: v for k, v in data.items() if v}

def lookup(f, p, attrs, mol, key, cid=""):
    text = lambda k: str(attrs.get(k) or "").strip()
    same_smi = lambda a, b: bool(a) and canon(reference(a)) == canon(reference(b))
    if f in PUB and str(attrs.get(f, "")).strip().lower() in _NULL:
        data = pub_index()
        cid = cid or data.get("mapping", {}).get(key, "")
        origin = "PubChem PUG-View · CID " + cid
        if f == "ghs" or f in CMR:
            supplied, reports = text("ghs_codes").upper(), data["ghs"].get(cid, "")
            if ":" not in reports and reports: reports = "PubChem:" + reports
            sources = {r.partition(":")[0]: r.partition(":")[2].split() for r in reports.split("|") if ":" in r}
            codes = re.split(r"[,;|\s，；]+", supplied) if supplied else sorted({c for vals in sources.values() for c in vals})
            if not codes or not all(re.fullmatch(r"H\d{3}[A-Z]*|NONE", c) for c in codes) or ("NONE" in codes and len(codes) > 1): return None, "缺少可用的 GHS 分类"
            origin = "导入 · ghs_codes" if supplied else origin
            prov = lambda ms: "" if supplied else " · 报告来源 " + ", ".join(n for n, items in sources.items() if set(items).intersection(ms))
            if f in CMR:
                matches = [c for c in codes if c.startswith(CMR[f])]
                return (1, origin + " · " + " ".join(matches) + prov(matches)) if matches else (None, origin + " · 未列相应危害，无法确定分类")
            code = p["code"].upper()
            hit = [c for c in codes if c == code or len(code) == 4 and c.startswith(code)]
            return int(bool(hit)), origin + " · " + code + (" 命中" + prov(hit) if hit else " 未列出，不代表安全")
        t = float(p.get("temp_c", 0)) or 0.0
        if (value := data.get(f, {}).get(cid, {}).get(str(t))) is not None:
            return check_value(f, value), origin + (" · " + str(t) + " °C" if f in TEMP else (" · 闭杯" if f == "flash_c" else ""))
    raw = str(attrs.get(f) if attrs.get(f) is not None else "").strip()
    src = "导入 · " + f + (" · " + str(attrs["source_note"])[:120] if attrs.get("source_note") else "")
    if f == "has_cas": return int(bool(text("cas") or table().get(key, {}).get("cas"))), "CAS 记录可用性"
    if f == "has_url": return int(bool(valid_url(text("product_url")))), "采购链接可用性"
    if f == "supplier": return (int(p["text"].casefold() in raw.casefold()), src) if raw else (None, "缺供应商")
    if f == "ghs": return None, "请用 ghs_codes 列导入 H 代码"
    if f in auto9.AUTO: return auto9.calc(f, p, attrs, mol, key)
    if f in mat.DERIVED or f in mat.EQUIV: return mat.lookup(f, p, attrs, mol, key)
    if raw.casefold() not in _NULL:
        if (f in mat.OPT or f == "big_log_s") and not same_smi(text("solvent"), p["solvent"]): return None, "需匹配 solvent 溶剂 SMILES"
        if f == "big_log_s" and (not text("temperature_c") or not math.isclose(float(text("temperature_c")), p["temp_c"], abs_tol=1e-5)): return None, "需匹配 temperature_c"
        if f == "polysol" and text("polymer") != p["polymer"]: return None, "需匹配 polymer"
        if f == "redox_v" and not text("electrode_ref"): return None, "需 electrode_ref 参比电极"
        if f not in TEMP: src += "".join(" · " + text(col)[:60] for col in ("solvent", "temperature_c", "polymer", "composition", "conditions", "electrode_ref") if text(col))
        if f == "bde" and text("bond") != p["bond"].strip(): return None, "键标识不符"
        if f == "pair_energy" and not same_smi(text("partner_smiles"), p["reference"]): return None, "配对分子不符"
        if f in TEMP:
            if not text("temperature_c") or not math.isclose(float(text("temperature_c")), float(p["temp_c"]), abs_tol=0.001): return None, "请提供匹配的 temperature_c"
            src += " · " + text("temperature_c") + " °C"
        return check_value(f, raw), src + (" · " + text("pressure_kpa") + " kPa" if text("pressure_kpa") else "")
    if f in mat.OPT or f in ("big_log_s", "polysol"): return mat.lookup(f, p, attrs, mol, key)
    rec = table().get(key, {})
    if f not in rec and not (f == "dielectric" and "dielectric_fit" in rec): return None, SPECS[f]["name"] + "缺数据"
    val, method = rec.get(f, (None, ""))
    if f in TEMP:
        c = float(p["temp_c"])
        val = thermal(f, val, c, mol) if val is not None else None
        if f == "dielectric" and val is None and "dielectric_fit" in rec:
            coeffs, method = rec["dielectric_fit"]
            val = thermal("dielectric_fit", coeffs, c, mol)
        if val is None: return None, "无该温度的记录或超出关联式范围"
        method += (" 查表" if f == "refractive_index" or f == "dielectric" and method == "CRC" else " 关联式") + " · " + str(c) + " °C"
    return check_value(f, val), method + " · CAS " + rec.get("cas", "—")

def base_units(rules):
    import rdkit_worker
    return {**{k: v[1] for k, v in rdkit_worker.DESCRIPTORS.items() if k not in ("element_count", "smarts_match")},
            **{k: SPECS[k]["unit"] for k in RD if not SPECS[k]["params"]}, **{"s" + str(i + 1): r["unit"] for i, r in enumerate(rules)}}
@lru_cache(maxsize=512)
def tree(expression):
    if type(expression) != str or len(expression) > 180: raise ValueError("公式限 180 字符")
    try: t = ast.parse(expression.strip(), mode="eval")
    except (SyntaxError, RecursionError): raise ValueError("公式语法错误")
    if len(list(ast.walk(t))) > 65: raise ValueError("请简化公式")
    return t.body
def expr(node, get, unit=False):
    if isinstance(node, ast.Constant) and type(node.value) in (int, float) and abs(node.value) <= 1e9: return Counter() if unit else float(node.value)
    if isinstance(node, ast.Name):
        v = get(node.id)
        if not unit: return v
        v = "Å²" if v == "A^2" else v
        return Counter() if v in ("1", "0/1", "0–4") else Counter({v: 1})
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.USub, ast.UAdd)):
        v = expr(node.operand, get, unit)
        return -v if not unit and isinstance(node.op, ast.USub) else v
    if isinstance(node, ast.BinOp) and isinstance(node.op, (ast.Add, ast.Sub, ast.Mult, ast.Div)):
        x, y, is_add = expr(node.left, get, unit), expr(node.right, get, unit), isinstance(node.op, (ast.Add, ast.Sub))
        if unit:
            if is_add:
                if x != y: raise ValueError("相加减的指标单位不一致")
                return x
            (x.subtract if isinstance(node.op, ast.Div) else x.update)(y)
            return Counter({k: v for k, v in x.items() if v})
        if isinstance(node.op, ast.Div) and y == 0: raise ZeroDivisionError()
        return {ast.Add: x + y, ast.Sub: x - y, ast.Mult: x * y, ast.Div: x / y if y else 0}[type(node.op)]
    raise ValueError("公式只允许指标字段、前序轮次 s1 等、数字、括号及 + - * /")
def derived_unit(rule, prev):
    units = base_units(prev)
    def get(k):
        if k not in units: raise ValueError("未知指标或引用了后续轮次 " + k)
        return units[k]
    p = rule["params"]
    if rule["field"] == "relative":
        k = p["metric"]
        if (not k.startswith("s") or not k[1:].isdigit()) and k not in units: raise ValueError("参照指标不可用")
        u = get(k)
        if p["mode"] not in ("difference", "ratio"): raise ValueError("请选差值或比值")
        if re.fullmatch("s[0-9]+", k) and prev[int(k[1:]) - 1]["field"] in ("relative", "formula"): raise ValueError("参照请选择原始指标")
        return u if p["mode"] == "difference" else "1"
    return "·".join(k + ("^" + str(v) if v != 1 else "") for k, v in sorted(expr(tree(p["expression"]), get, True).items())) or "1"

def validate(rule, prev):
    import rdkit_worker
    f, p = rule["field"], rule.get("params", {})
    o = SPECS[f]
    if rule["source"] != o["source"] or set(p) != set(o["params"]): raise ValueError("请检查 " + o["name"] + " 的参数")
    for k, v in p.items():
        if k == "temp_c":
            if type(v) not in (int, float) or not -273.15 < v < 5000: raise ValueError("温度无效")
        elif type(o["params"][k]) in (int, float):
            if type(v) not in (int, float) or not math.isfinite(v) or abs(v) > 1e6: raise ValueError("参数无效 " + k)
        elif not isinstance(v, str) or not v.strip() or len(v) > 1000: raise ValueError("请填写 " + k)
    mat.validate(p)
    auto9.validate(p)
    if "reference" in p: reference(p["reference"])
    if f == "relative" and re.fullmatch(r"s[1-9][0-9]{0,2}", p["metric"]) and (i := int(p["metric"][1:]) - 1) < len(prev) and (prev[i]["source"] == "column" or prev[i]["field"] in {"calc_pair", "calc_bde"}):
        raise ValueError("参照分子没有可复用的同方法数据，请选结构指标、查表或支持缓存的量化指标")
    if f == "calc_bde" and rdkit_worker.query(p["bond"]).GetNumAtoms() != 2: raise ValueError("需要包含两个原子的 SMARTS，如 [C]-[Cl]")
    if f == "mass_pct" and p["element"] not in rdkit_worker.ELEMENTS: raise ValueError("元素符号无效")
    if f == "group_count": rdkit_worker.query(p["smarts"])
    if f == "ghs" and not re.fullmatch("H[0-9]{3}[A-Z]*", p["code"].upper()): raise ValueError("请填写 H 代码")
    if f in ("relative", "formula"): rule["unit"] = derived_unit(rule, prev)
    elif rule["unit"] != o["unit"]: raise ValueError("指标单位不匹配")
    for k in ("min", "max"):
        if k in rule: check_value(f, rule[k])
def resolve(db, rules, mid, attrs, mol, stage):
    import phase_properties, qc_vault, rdkit_worker
    r = rules[stage]
    f, p = r["field"], r.get("params", {})
    if f not in ("relative", "formula"):
        key = canon(mol)
        return lookup(f, p, attributes(db, rules, key, attrs), mol, key, str(mid) if rules.dataset == "pubchem" else "")
    vals = {"s" + str(i + 1): v for i, v in db.execute("SELECT stage,value FROM history WHERE mol=?", (mid,))}
    rd = lambda m, k: rdkit_worker.descriptor(m, dict(field=k, params={}))
    get = lambda k: vals[k] if k in vals else rd(mol, k)
    try:
        if f == "formula":
            if not math.isfinite(v := expr(tree(p["expression"]), get)): raise ValueError("公式结果无效")
            return v, "自定义公式 · " + p["expression"]
        ref, k = reference(p["reference"]), p["metric"]
        sm = canon(ref)
        if k not in vals: other = rd(ref, k)
        else:
            rule = rules[int(k[1:]) - 1]
            if rule["source"] == "rdkit": other = rdkit_worker.descriptor(ref, rule)
            elif rule["source"] == "external" and qc_vault.supports(rule): other = hit[0] if (hit := qc_vault.lookup(rule, {"smiles": sm})[0]) else None
            elif rule["source"] in ("phase", "local"):
                refattrs = attributes(db, rules, sm, {})
                other = phase_properties.resolve(rule, refattrs, ref)[0] if rule["source"] == "phase" else lookup(rule["field"], rule.get("params", {}), refattrs, ref, sm)[0]
            else: other = None
            if other is None: return None, "参照分子缺少同方法数值，请先计算或导入"
        is_diff = p["mode"] == "difference"
        return (get(k) - other if is_diff else get(k) / other), ("参照差值" if is_diff else "参照比值") + " · " + sm + " · " + str(other)
    except ZeroDivisionError: return None, "分母为零"
