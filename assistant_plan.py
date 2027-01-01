"""Translate model suggestions into allowlisted MolScreen rules. No access to projects or compute."""
import copy, json, math, re
import catalog, dft_reference as mbis, phase_properties as phase, property_methods as pm, qc_vault as qc, rdkit_worker as rd

LIBS = {
    "full:pubchem": "PubChem", "full:qm9": "QM9", "full:pcqm": "PCQM4Mv2", "full:coconut": "COCONUT", "full:moses": "MOSES", "upload": "自有 CSV",
    "full:solquest_egp": "SolQuest EGP", "full:solquest_gdb17": "SolQuest GDB17", "full:solquest_qm9ipea": "SolQuest QM9 IP/EA", "full:tmqm": "tmQM", "full:zinc20": "ZINC-20",
}
_STATIC_COLS = {
    "full:solquest_qm9ipea": [("ip_eV", "电离能 IP", "eV"), ("ea_eV", "电子亲和能 EA", "eV"), ("homo_eV", "HOMO 能级", "eV"), ("lumo_eV", "LUMO 能级", "eV")],
    "full:tmqm": [("gap_eV", "HOMO–LUMO 能隙", "eV"), ("homo_eV", "HOMO 能级", "eV"), ("lumo_eV", "LUMO 能级", "eV"), ("mu", "偶极矩", "D"), ("metal_q", "金属自然电荷", "e"), ("polarizability", "极化率", "a.u."), ("electronic_E", "电子能", "Hartree"), ("dispersion_E", "色散能", "Hartree")],
    "full:zinc20": [("mwt", "分子量", "g/mol"), ("logp", "logP", "1"), ("reactive", "反应性标记", "1"), ("purchasable", "可采购性等级", "1")],
    "full:pcqm": [("gap_eV", "HOMO–LUMO 能隙", "eV")], "full:coconut": [("MolWt", "分子量", "g/mol"), ("topological_polar_surface_area", "TPSA", "A^2")],
}
_EXT_FIELDS = (("homo_eV", "HOMO 轨道能级", "eV"), ("lumo_eV", "LUMO 轨道能级", "eV"), ("gap_eV", "HOMO–LUMO 能隙", "eV"), ("mu", "偶极矩", "D"),
               ("esp_min", "ESP 极小值", "kcal/mol"), ("esp_max", "ESP 极大值", "kcal/mol"), ("binding_energy", "离子配位结合能", "kcal/mol"), (mbis.FIELD, "氧原子 MBIS 电荷", "e"))
_COL_LABELS = {"full:qm9": pm.QM9_METHOD, "full:pcqm": "PCQM4Mv2 DFT", "full:coconut": "COCONUT 原始列", "full:zinc20": "ZINC-20 原始列"}
_XTB_PROXIES = (("homo_eV", "xtb_homo_eV"), ("lumo_eV", "xtb_lumo_eV"), ("gap_eV", "xtb_gap_eV"), ("mu", "xtb_mu"), ("esp_min", "xtb_q_min"), ("esp_max", "xtb_q_max"))
_ML_PROXIES = (("homo_eV", "ml_homo"), ("lumo_eV", "ml_lumo"), ("gap_eV", "ml_gap"))

def sources(key):
    if isinstance(key, str):
        if key in LIBS: return [key]
        if key.startswith("multi:") and len(key) <= 200:
            keys = ["full:" + s for s in key[6:].split(",")]
            if 2 <= len(keys) <= 8 and len(set(keys)) == len(keys) and all(k in LIBS for k in keys): return keys
    raise ValueError("请重新选择分子库")
def columns(key):
    if key == "full:qm9": return {r["field"]: r for r in pm.OPTIONS}
    if key in ("full:solquest_egp", "full:solquest_gdb17"):
        import solquest
        rows = [("energy_Ha", "总能量", "Hartree")] + [(f, "溶剂化自由能 · " + s, "kcal/mol") for s, f in solquest.SOLV_FIELDS.items()]
    else: rows = _STATIC_COLS.get(key, [])
    return {f: dict(field=f, name=n, unit=u, source="column") for f, n, u in rows}
def common_options():
    out = {r["field"]: r for r in [*rd.OPTIONS, *phase.OPTIONS, *catalog.options()]}
    for f, name, u in _EXT_FIELDS:
        out[f] = dict(field=f, name=name, source="external", unit=u, params={"protocol": mbis.PROTOCOL if f == mbis.FIELD else "B3LYP/6-31G(d) Opt", **({"ion": "Li+"} if f == "binding_energy" else {})})
    return out
def options(key):
    keys, out, by_field = sources(key), common_options(), {}
    if keys == ["full:solquest_qm9ipea"]:
        for f in ("gap_eV", "mu"): out.pop(f, None)
    for k in keys:
        for field, spec in columns(k).items():
            by_field.setdefault(field, []).append(k)
            out[field] = dict(spec, origins=by_field[field])
    return out
def available(spec, key, extra):
    if key != "upload":
        if spec["field"] == "transfer_dg": return all(k in ("full:solquest_egp", "full:solquest_gdb17") for k in sources(key))
        if spec["field"] == "dipole_density": return extra or all(k in ("full:qm9", "full:tmqm") for k in sources(key))
    return extra or key == "upload" or not (spec.get("method", "").startswith("需导入") or spec["field"] == "has_url")

def method(key, r):
    f = r["field"]
    if r["source"] == "column":
        keys, origins = sources(key), r.get("origins", sources(key))
        def label(k):
            if k in _COL_LABELS: return _COL_LABELS[k]
            if k.startswith("full:solquest_") and k != "full:solquest_qm9ipea":
                import solquest
                return LIBS[k] + " · " + ("BP-TZVPD 总能量" if f == "energy_Ha" else solquest.SOLQUEST_METHOD)
            lbl = pm.column_method(k[5:], r)
            return lbl if lbl.startswith(LIBS[k]) else LIBS[k] + " · " + lbl
        return " / ".join(label(k) for k in origins) + "，直接读列" + ("，其余库缺列" if len(origins) < len(keys) else "")
    if f == mbis.FIELD: return "THEMol 已有 MBIS 电荷，按结构查库"
    if r["source"] == "phase": return "已有实测表或 CSV，估算需用户手动开启"
    if r["source"] == "external": return r.get("method", "Gaussian") + "，先查缓存，缺值待算"
    return "ESOL 模型预测" if f == "esol_log_s" else r.get("method", "RDKit 结构计算")
def metadata(r):
    f = r["field"]
    params = {"smarts": ""} if f == "smarts_match" else {k: v for k, v in r.get("params", {}).items() if k != "protocol"}
    attrs = ["params=" + json.dumps(params, ensure_ascii=False, separators=(",", ":"))] if params else []
    if f in rd.DESCRIPTORS and f not in ("mol_wt", "tpsa", "crippen_logp", "esol_log_s"): attrs.append("整数" if f == "formal_charge" else "非负整数")
    elif r.get("integer"): attrs.append("非负整数")
    if r.get("bounds"): attrs.append("[%s,%s]" % tuple(r["bounds"]))
    elif f in ("ld50", "price_cny_g", "density", "viscosity", "vapor_pressure", "surface_tension"): attrs.append("≥0")
    elif r["source"] == "phase": attrs.append("≥−273.15")
    attrs.extend(s for cond, s in ((r.get("coverage"), f"表={r.get('coverage')}"), (r.get("pubCount"), f"CID={r.get('pubCount')}"),
                                   (r["source"] == "phase", f"表={phase.counts()[f]}" if r["source"] == "phase" else "")) if cond)
    return attrs
def field_row(r): return " | ".join([r["field"], r["name"], {"relative": "差值同原指标单位，比值无量纲", "formula": "按表达式推导"}.get(r["field"], r["unit"]), *metadata(r)])
def catalog_sections(key, extra, opts, *, design=False):
    selected, groups = sources(key), {}
    add = lambda label, row: groups.setdefault(label, []).append(field_row(row))
    for r in opts.values():
        enabled = available(r, key, extra)
        if design and not enabled: continue
        add(("【可选】" if enabled else "【仅说明】") + " · ".join(filter(None, (r.get("category"), method(key, r)))), r)
    if design: return groups
    for f, r in common_options().items():
        if f not in opts or opts[f]["source"] != r["source"]: add("【仅说明】其他库可用的通用方法 · " + method(key, r), r)
    by_origin = {}
    for lib in LIBS:
        if lib not in selected:
            for f, r in columns(lib).items(): by_origin.setdefault((f, r["name"], r["unit"], method(lib, r)), []).append(LIBS[lib])
    for (f, name, unit, how), origins in by_origin.items(): add("【仅说明】" + " / ".join(origins) + " · " + how, dict(field=f, name=name, unit=unit, source="column"))
    return groups

def acceleration(opts):
    direct, models = [], []
    for field, proxy in _ML_PROXIES:
        r = opts.get(field)
        if r and r["source"] == "column": direct.append(field)
        elif proxy in opts: models.append(proxy + (" → " + field if r else "（当前库无对应复核字段）"))
    import fast_screen, uma_bridge
    xtb_models = ([p + (" → " + f if (r := opts.get(f)) else "") for f, p in _XTB_PROXIES if not ((r := opts.get(f)) and r["source"] == "column") and p in opts] if fast_screen.executable() else [])
    lines = [
        "默认优先用适用的预测模型缩小需做新 DFT 的候选范围。用户指定方法、禁用预测或要求仅用 DFT 时服从用户。",
        "本机 Meta UMA-S-1.2.1 已通过自检。适用时优先用于构象复筛和本机 Gaussian 常规几何优化前的初始几何预优化。仅适用于单一无形式电荷闭壳层分子、重原子数≤32，元素 H/C/N/O/F/Si/P/S/Cl/Br/I。超算不自动使用。" if uma_bridge.status() == "ready" else "Meta UMA 当前未通过本机激活验证，暂不可用。不得承诺 UMA 加速，仍按当前可用模型和常规 Gaussian 路径设计。",
    ]
    if direct: lines.append("当前库已有列优先读取：" + ", ".join(direct) + "。注意来源方法和缺列，不用代理值覆盖原始数据。")
    if xtb_models: lines.append("本机 GFN2-xTB 6.8.0 已就绪（覆盖 ≤36 重原子主族分子含 S/P/Cl/Br/I/Si/B，单分子约 0.1 秒，与逆向设计共享缓存）：" + "；".join(xtb_models) + "。建议先用 RDKit/物性把候选缩到数千以内，再用 xtb_* 宽松预筛后交 Gaussian DFT 终验。")
    if models: lines.append("QM9 小分子神经网络预筛（仅 ≤9 重原子 CHONF 中性分子，箭头左侧宽松预筛，右侧按需复核，绝不能把箭头作为字段）：" + "；".join(models) + "。仅在目标相关且符合适用域时采用。")
    return lines

JSON_GUIDE = """JSON 设计输出约定
只返回一个完整 JSON 对象。第一字符为 {，最后字符为 }。禁止 Markdown、表格、代码围栏、标题、额外正文和工具调用。先写 PLAN 数组，最后写 summary。不要把 JSON 当字符串。
PLAN 为 1 至 24 轮，按目标选择最少的有效轮次，通常 4 至 7 轮即可。每轮只写 field、数值 min 和/或 max、必要的 params、why_en、why_zh。无边界就省略相应键（或填 null）。绝不提供 protocol 或开启 estimate。
每轮 why_en 和 why_zh 各用一到两句话，分别用英文和中文说明：① 指标方法、阈值方向与单位；② 阈值如何确定——务必给出常见参比分子的典型范围或电化学/文献经验依据（例如电解液可用 EC/EMC/DME/TTE/FEC，有机正极可用 1,4-苯醌/9,10-蒽醌作为锚点），并说明可用参照分子或数据分布校准；③ 局限性。
针对弱溶剂化添加剂或局部高浓稀释剂，优先包含 hbd ≤ 0 排除含 -OH/-NH2 等强配位质子性分子，收紧廉价二维条件并在昂贵 Gaussian DFT 前优先使用 xtb_* 预筛，避免遗留数千条待算分子。
summary 用 [EN] 指定的英文或 [ZH] 指定的中文概括假设、未覆盖目标和验证方法，不复述语言标记。只有明确要求精选时才加 PICK 对象，mode 选 diverse、scaffold、cluster、all 或 weighted，count 为 1 至 500 的整数，cutoff 在 0 到 1 之间，goals 是至多 8 个不同轮次的数组，每项有 stage（从 1 编号）、direction（min、max 或 target，后者需数值 target），weighted 时附正数 weight。
示例仅示范格式，不要照搬条件。{"PLAN":[{"field":"hbd","max":0,"why_en":"Set HBD=0 (like DME, TTE, EC) to exclude protic -OH/-NH2 strong Li+ donors; verify actual coordination via binding energy.","why_zh":"参考 DME/TTE/EC 均无氢键供体，设 HBD≤0 排除含 -OH/-NH2 的强配位质子分子，实际配位强度仍需量化核验。"}],"summary":"初筛假设建议结合已知参比分子（如 DME/TTE）与漏斗分布进一步校准。"}
若全部轮次都依赖缺失的必要信息，唯一允许的替代格式为 {"question":"一句简短追问"}。只返回 JSON。"""

SCHEMA_GUIDE = """本次由接口约束 JSON。只输出匹配格式的一个对象，先写 PLAN，后写 summary、PICK、question。不要写独立的说明段落、表格或代码围栏。
按目标选最少的有效轮次，通常 3 至 6 轮，最多 24 轮。每轮 field 必须来自本次目录。min 和 max 至少一个为数字，未设的边界填 null。params 用键值对数组，仅可填写本指标列出的参数，按目录类型填写，不能更改计算协议或估算开关。无参数填 []。例如 binding_energy 可用 [{"key":"ion","value":"Li+"}]。每轮 why_en 和 why_zh 分别用一句英文和中文说明来源、阈值与单位、选择依据和局限。
summary 按 [ZH] 或 [EN] 选中文或英文，简述假设、目标缺口与验证方法。目标涉及配方时先给可执行的分子层面筛选，注明配方验证边界。用户没有明确要求精选时 PICK 填 null。精选 count 在 1 到 500，cutoff 在 0 到 1，goals 至多 8 个不同轮次，stage 从 1 开始，只有 target 方向才填写数值 target，仅 weighted 需要正数 weight，其余填 null。
正常方案的 question 填 null。仅当所有有意义的轮次都缺少必要信息时 PLAN 填 []，question 只问一项必要信息。"""

def response_format(key, extra):
    opts = [row for row in options(key).values() if available(row, key, extra)]
    keys = ({k for row in opts for k in row.get("params", {})} | {"smarts"}) - {"estimate", "protocol"}
    rec = lambda **fields: dict(type="object", properties=fields, required=list(fields), additionalProperties=False)
    arr, ch = (lambda item: dict(type="array", items=item)), (lambda vals: dict(type="string", enum=sorted(vals)))
    text, num, lim = dict(type="string"), dict(type="number"), dict(type=["number", "null"])
    rule = rec(field=ch(row["field"] for row in opts), min=lim, max=lim, params=arr(rec(key=ch(keys), value=dict(type=["string", "number"]))), why_en=text, why_zh=text)
    sel = rec(mode=ch(["all", "diverse", "scaffold", "cluster", "weighted"]), count=dict(type="integer"), cutoff=num, goals=arr(rec(stage=dict(type="integer"), direction=ch(["min", "max", "target"]), target=lim, weight=lim)))
    return dict(type="json_schema", name="molscreen_plan", strict=True, schema=rec(PLAN=arr(rule), summary=text, PICK=dict(anyOf=[sel, dict(type="null")]), question=dict(type=["string", "null"])))

def instruction(key, extra, design=True, *, structured=False, native=False):
    opts, src_keys = options(key), sources(key)
    groups, fields, lib_label = catalog_sections(key, extra, opts, design=design), [f for f, r in opts.items() if available(r, key, extra)], " + ".join(LIBS[k] for k in src_keys)
    mode = ("AI 设计方案。输出一个 JSON 对象，先写 PLAN，再写 summary。" if structured else
            "AI 设计方案。先简述选择理由和假设，随后输出一行 PLAN，按需再输出一行 PICK。仅当所有有效轮次都依赖缺失信息时才只提问，问题控制在 300 字符内。" if design else
            "仅提问。直接回答问题，只有明确要求筛选方案时才附 PLAN。可以解释其他库的指标，但方案须适用于当前库。")
    lines = [
        "七、本次设计的可用指标目录" if design else "七、全平台动态指标目录",
        "【可选】是本次唯一允许写入 PLAN 的来源。【仅说明】供解释和比较，不得从其他库借列。若同一 field 重名，仅采用【可选】对应的方法和单位。",
        "当前库可用字段数：" + str(len(fields)) + "。可选不代表每条分子都有数值。",
        "优先推荐自动计算、自动查表或手动提交的量化指标。禁止默认建议用户准备数据文件。只有用户主动表明有实验表时才推荐仅支持导入的列。",
        "热管理用 auto_hfus、auto_cp、auto_k 等；高分子用 tg_auto、poly_enthalpy、chi_h，已给出负聚合熵假设时可用 est_dgp、est_ceiling。配体用 geom_vbur、geom_cone、geom_l、geom_b1、geom_b5、geom_bite。电子性质可用 calc_exciton、est_oxidation、est_reduction。每项明确估算边界。",
        "geom 系列默认选择 [P;X3]，按体系改 site_pattern 和 bond_length，不可用不匹配的配位点。tg_auto 只适用两个 * 连接点的重复单元或单一末端烯基假设加成均聚，不能直接外推到任意小分子。",
        "PICK 还可以用 weighted，各目标加 weight（0 到 1000，不含零），按加权平均分排序，不取 Pareto 前沿。至少一个目标。",
        ("transfer_dg 的溶剂可选 " + ", ".join(__import__("solquest").SOLVENTS) + "。" if "transfer_dg" in fields else ""),
        "当前分子库 " + lib_label + "。" + mode, *acceleration(opts),
        ("合并筛选优先各库共有的可比指标。部分库缺列时，只有目标明确需要且已说明哪些库会缺失，才使用该列。跨库同名列可能方法不同，禁止假定数据等价。" if len(src_keys) > 1 else ""),
        "以本节所列库名和字段为准。库中已有列优先，不能把已有列说成需要重新计算。",
        ("用户选择了 CSV 或补充表。模型看不到文件内容，仅在用户确认有对应列时使用导入指标。" if (key == "upload" or extra) else "未选补充表。标明【仅说明】的指标可解释、可建议导入，禁止写进当前 PLAN。"),
        "下面按方法分组，每行依次为 field、名称、单位、可选参数与限制。字段区分大小写。params 中的空字符串必须填写。其余是默认值，不是推荐阈值。单位 1 表示无量纲，0/1 只能取整数 0 或 1。表为离线结构数，CID 为 PubChem 注释标识符数，覆盖有重叠，温度另需匹配，不能相加或当作实际命中量。",
        "非 PubChem 库只匹配已核验的结构映射。稀疏数据用作硬门槛时先提醒会产生大量缺失。",
        "binding_energy 的 ion 可选 " + ", ".join(qc.ION_SPECS) + "。公式可直接引用的字段有 " + ", ".join(sorted(catalog.base_units([]))) + "，其他值用前序 s1、s2 等。",
    ]
    for label, rows in sorted(groups.items(), key=lambda item: item[0].startswith("【可选】")): lines.extend([label, *rows])
    lines.extend([
        "以上为全部目录。自定义 CSV 数值列、自定义量化指标由用户手动定义，不能猜测列名、方法或参数。",
        "最终核对：本次使用 " + lib_label + "。仅从【可选】逐字复制 field，保持大小写，单位不写入数值。每轮必须有 min 或 max 数字。params 只写该字段列出的参数。不得输出 protocol、单位、注释或额外键。",
        "在相同目标下优先复用已有数据，再用适用模型预筛，最后才安排新 DFT。先确保 PLAN 完整，正文简明，全部回复控制在 7000 字符内。" + ("" if structured else "若有 PLAN，单独一行写 PLAN 空格加 JSON 数组，PICK 另起一行。"),
    ])
    if design:
        lines.extend([
            "本次 PLAN 的 field 完整白名单（精确匹配，不含仅供讨论的字段）", json.dumps(fields, separators=(",", ":")),
            "输出前逐轮核对。以此白名单和上面的对应行为准，任何示例都不能覆盖它。先选当前库可用的直接指标，再考虑可解释的代理，逐条说明局限。不要将库中已有计算列替换成预测。",
            "检查单位和方向。HOMO 的 eV 值对应 homo_eV，HOMO 预测对应 ml_homo，二者不可互换。ESP 必须区分极小值和极大值。确认阈值按该行单位表示，使用 JSON 数字，例如 -5.2。整数、范围和 min ≤ max 必须满足。参数只取该行 params 中的键，类型与示例一致。没有参数就省略 params。",
            "若参数或字段无法核实，说明缺口，不输出虚假值。保留其余有效轮次，按最终顺序重编号，s1 等只引用已存在的前序轮次。每轮理由与 field 一一对应。",
            SCHEMA_GUIDE if native else JSON_GUIDE if structured else "理由、单位和来源只在正文里写。最后另起一行写 PLAN 加 JSON 数组，仅一次，不加粗、无代码围栏。除非需要精选，否则省略 PICK。只有提问时不写机器行。",
        ])
    return "\n".join(lines)

def number(v):
    if type(v) not in (int, float) or not math.isfinite(v): raise ValueError("数值无效")
    return v
def pick(x, n):
    if x is None: return None
    if not isinstance(x, dict) or x.keys() - {"mode", "cutoff", "count", "goals"}: raise ValueError("精选格式错误")
    mode, count, cutoff, goals = x.get("mode", "diverse"), x.get("count", 20), number(x.get("cutoff", 0.75)), x.get("goals", [])
    if mode not in ("all", "scaffold", "diverse", "cluster", "weighted") or type(count) != int or not 1 <= count <= 500 or not 0 <= cutoff <= 1 or not isinstance(goals, list) or len(goals) > 8: raise ValueError("精选范围错误")
    if mode == "weighted" and not goals: raise ValueError("请选择加权目标")
    result, seen = [], set()
    for goal in goals:
        stage, direction = goal["stage"], goal["direction"]
        if type(stage) != int or stage in seen or not 1 <= stage <= n or direction not in ("min", "max", "target"): raise ValueError("精选目标错误")
        seen.add(stage)
        row = dict(stage=stage, direction=direction, **({"target": number(goal["target"])} if direction == "target" else {}))
        if mode == "weighted":
            if not 0 < (w := number(goal.get("weight", 1))) <= 1000: raise ValueError("权重应大于 0 且不超过 1000")
            row["weight"] = w
        result.append(row)
    return dict(mode=mode, count=count, cutoff=cutoff, goals=result)

class Clarification(ValueError):
    def __init__(self, question):
        self.question = question
        super().__init__("需要补充信息")
class PlanError(ValueError):
    """Only structured diagnostics cross the API boundary, never parser exceptions."""
    def __init__(self, issues):
        self.issues = issues
        super().__init__("没有完整的筛选方案")
class RuleError(ValueError):
    def __init__(self, code, *, dependency=None):
        self.code, self.dependency = code, dependency
        super().__init__(code)
def unique_object(pairs): return obj if len(obj := dict(pairs)) == len(pairs) else False
def envelope(obj):
    if isinstance(obj, list): return {"PLAN": obj}, ""
    if not isinstance(obj, dict): raise ValueError("无效的方案对象")
    if "question" in obj and (question := obj.pop("question")) is not None:
        if not obj.get("PLAN") and not obj.get("plan") and isinstance(question, str) and 0 < len(question.strip()) <= 500: raise Clarification(question.strip())
        if question != "": raise PlanError([dict(code="shape")])
    keys = obj.keys() & {"plan", "PLAN", "rules"}
    if len(keys) != 1 or len(obj.keys() & {"pick", "PICK"}) > 1: raise PlanError([dict(code="shape")])
    summary = obj.get("summary") or obj.get("explanation") or obj.get("notes") or ""
    if not isinstance(summary, str): summary = ""
    return {"PLAN": obj[next(iter(keys))], "PICK": obj.get("PICK", obj.get("pick"))}, summary

def sections(text):
    decoder, text = json.JSONDecoder(object_pairs_hook=unique_object), text.lstrip("\ufeff \t\r\n")
    prefix = r"(?im)^[ \t]*(?:(?:#{1,4}|[-*•])[ \t]+)?(?:\*\*|\x60)?(PLAN|PICK)\b(?:\*\*|\x60)?[ \t]*[:：=]?(?:\*\*|\x60)?\s*(?:\x60{3}(?:json)?\s*|\x60)?"
    parts, notes, end = {}, [], 0
    for match in re.finditer(prefix, text):
        name = match[1].upper()
        if match.start() < end or (text[match.end():match.end() + 1] not in ("[", "{") and (match[1] != name or name == "PLAN")): continue
        if name in parts:
            if name == "PLAN": raise PlanError([dict(code="ambiguous")])
            parts[name] = False
            break
        notes.append(text[end:match.start()])
        try:
            obj, end = decoder.raw_decode(text, match.end())
            if text[end:].split("\n", 1)[0].strip().strip("\x60"): raise ValueError("方案行含额外内容")
            parts[name] = obj
        except (ValueError, RecursionError):
            if name != "PICK": raise
            parts[name], end = False, len(text)
    if not parts:
        if len(fences := list(re.finditer(r"\x60{3}(?:json)?\s*([\[{].*?)\s*\x60{3}", text, re.I | re.S))) > 1: raise PlanError([dict(code="ambiguous")])
        if fences:
            block = fences[0]
            parts, summary = envelope(decoder.decode(block[1]))
            rest = (text[:block.start()] + "\n" + text[block.end():]).strip()
            if re.search(r'(?m)^\s*(?:\[\s*\{|\{\s*")', rest): raise PlanError([dict(code="ambiguous")])
            return parts, (summary + "\n" + rest).strip()
        if start := re.search(r'(?m)(?:^|[：:])[ \t]*(?P<json>\{(?=\s*["}])|\[(?=\s*[\[{]))', text):
            pos = start.start("json")
            if any(tok in text[:pos] for tok in ("{", "[")) and not re.fullmatch(r"(?:[^\[{]|\[[^\[\]{}\n]+\])*", text[:pos]): raise PlanError([dict(code="format")])
            obj, end = decoder.raw_decode(text, pos)
            if re.search(r'[\[{]\s*["\[{]', text[end:]): raise PlanError([dict(code="ambiguous")])
            parts, summary = envelope(obj)
            return parts, "\n".join(s.strip() for s in (summary, text[:pos], text[end:]) if s.strip())
        if text.startswith(("[", "{")): return envelope(decoder.decode(text))
        raise PlanError([dict(code="no_plan")])
    return parts, re.sub(r"\x60{3}(?:json)?", "", "\n".join([*notes, text[end:]]), flags=re.I).strip()

def bound(value, unit):
    if isinstance(value, str):
        match = re.fullmatch(r"([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?)\s*(.*)", value.strip().replace("−", "-"), re.ASCII)
        if not match or (match[2] and (unit in ("1", "0/1") or match[2] != unit)): raise RuleError("unit")
        value = float(match[1])
    try: return number(value)
    except (ValueError, OverflowError): raise RuleError("bounds") from None
def remap(params, field, kept):
    if not (key := {"formula": "expression", "relative": "metric"}.get(field)): return
    if not isinstance(value := params[key], str) or not value.isascii() or len(value) > 180: raise RuleError("derived")
    def stage(match):
        if (idx := int(match[1])) not in kept: raise RuleError("dependency", dependency=idx if idx <= 24 else None)
        return "s" + str(kept[idx])
    params[key] = re.sub(r"\bs([1-9]\d*)\b", stage, value)

_FIELD_ALIASES = {
    "mw": "mol_wt", "molecular_weight": "mol_wt", "molwt": "mol_wt", "logp": "crippen_logp", "mollogp": "crippen_logp",
    "hba": "hba", "hbd": "hbd", "tpsa": "tpsa", "fsp3": "fraction_csp3", "csp3": "fraction_csp3",
    "rotatable": "rotatable_bonds", "rot_bonds": "rotatable_bonds", "dipole": "mu", "dipole_moment": "mu",
    "homo": "homo_eV", "lumo": "lumo_eV", "gap": "gap_eV", "homo_lumo_gap": "gap_eV", "li_binding_energy": "binding_energy",
    "log_s": "esol_log_s", "esol": "esol_log_s", "sa": "sa_score", "sascore": "sa_score", "tanimoto": "similarity",
}
_IGNORED_ITEM_KEYS = {"field", "min", "max", "params", "unit", "reason", "name", "source", "method", "why", "description", "note", "stage"}

def validate_item(item, opts, key, extra, rules, kept):
    if not isinstance(item, dict) or not isinstance(item.get("field"), str): raise RuleError("field")
    f = item["field"].strip()
    if f not in opts:
        fl = f.lower().replace("-", "_").replace(" ", "_")
        if item.get("unit") == "eV" and f in ("HOMO", "LUMO"): f = f.lower() + "_eV"
        elif (mapped := _FIELD_ALIASES.get(fl)) and mapped in opts: f = mapped
        else:
            unique = [n for n in opts if n.lower() == fl]
            if len(unique) == 1: f = unique[0]
    if f not in opts: raise RuleError("field")
    spec = opts[f]
    if not available(spec, key, extra): raise RuleError("source")
    if item.keys() - _IGNORED_ITEM_KEYS: raise RuleError("keys")
    r = {k: copy.deepcopy(spec[k]) for k in ("name", "source", "field", "unit", "params") if k in spec}
    if f == "smarts_match": r["params"] = {"smarts": ""}
    p = item.get("params")
    if p is None or p == []: p = {}
    if isinstance(p, list) and p:
        if any(not isinstance(pair, dict) or set(pair) != {"key", "value"} or not isinstance(pair["key"], str) for pair in p): raise RuleError("params")
        values = {pair["key"]: pair["value"] for pair in p}
        if len(values) != len(p): raise RuleError("params")
        p = values
    if not isinstance(p, dict): raise RuleError("params")
    p = {k: v for k, v in p.items() if k != "protocol" and v is not None}
    if p.get("estimate", False) is not False: raise RuleError("estimate")
    allowed_p = r.get("params", {})
    if p.keys() - allowed_p.keys(): raise RuleError("params")
    for k, v in p.items():
        if k == "estimate": continue
        if type(allowed_p[k]) in (int, float): v = bound(v, "1")
        elif not isinstance(v, str) or not v.strip(): raise RuleError("params")
        else:
            v = v.strip()
            if k == "reference":
                try:
                    import design_import
                    rows = design_import.lookup(v)
                    if rows and rows[0].get("smi"): v = rows[0]["smi"]
                except Exception: pass
        r["params"][k] = v
    remap(r.get("params", {}), f, kept)
    if f in ("relative", "formula"):
        try: r["unit"] = catalog.derived_unit(r, rules)
        except (TypeError, ValueError, KeyError, IndexError): raise RuleError("derived") from None
    for k in ("min", "max"):
        if item.get(k) is not None and item.get(k) != "": r[k] = bound(item[k], r["unit"])
    if not r.keys() & {"min", "max"} or r.get("min", -math.inf) > r.get("max", math.inf): raise RuleError("bounds")
    for v in (r[k] for k in ("min", "max") if k in r):
        if spec.get("integer") and (v < 0 or not float(v).is_integer()): raise RuleError("integer")
        if (spec.get("bounds") and not spec["bounds"][0] <= v <= spec["bounds"][1]) or (r["unit"] == "0/1" and v not in (0, 1)): raise RuleError("bounds")
    try:
        if f in catalog.SPECS: catalog.validate(r, rules)
        elif r["source"] == "rdkit": rd.validate_rule(r)
        elif r["source"] == "phase": phase.validate(r)
        elif f == "binding_energy":
            if (ion := r["params"]["ion"]) not in qc.ION_SPECS: raise ValueError("不支持的离子")
            r["name"] = ion + " 配位结合能"
    except (ValueError, TypeError, KeyError, IndexError, OverflowError, RuntimeError) as exc:
        code = ("reference" if "reference" in r.get("params", {}) else
                "smarts" if "SMARTS" in str(exc) or f in ("smarts_match", "group_count") else
                "integer" if "整数" in str(exc) else
                "params" if r.get("params") and r["source"] != "phase" else "bounds")
        raise RuleError(code) from None
    return r

def parse(text, key, extra, *, review=False, native=False):
    try:
        if not isinstance(text, str) or len(text) > 16000: raise ValueError("无有效方案")
        parts, reply = sections(text)
    except (PlanError, Clarification): raise
    except (ValueError, RecursionError): raise PlanError([dict(code="format")]) from None
    if not isinstance(items := parts.get("PLAN"), list) or not 1 <= len(items) <= 24: raise PlanError([dict(code="length")])
    opts, rules, issues, kept, reasons = options(key), [], [], {}, []
    for index, item in enumerate(items, 1):
        why = []
        if isinstance(item, dict):
            item = item.copy()
            if native and item.get("params") == []: del item["params"]
            why = [" ".join(val.split()).replace("||", "/") for lang in ("why_en", "why_zh") if isinstance(val := item.pop(lang, None), str) and val.strip()]
            if not why and isinstance(item.get("reason"), str): why = [" ".join(item["reason"].split())]
        try: rule = validate_item(item, opts, key, extra, rules, kept)
        except (ValueError, TypeError, KeyError, IndexError, OverflowError, RecursionError) as exc:
            field = item.get("field") if isinstance(item, dict) else None
            issues.append({
                "stage": index, "code": getattr(exc, "code", "params"),
                **({"dependency": exc.dependency} if getattr(exc, "dependency", None) else {}),
                **({"field": field} if isinstance(field, str) and re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{0,59}", field) else {}),
            })
            continue
        rules.append(rule)
        kept[index] = len(rules)
        if why: reasons.append("Stage %d [%s] %s" % (index, rule["field"], " || ".join(why)))
    if not rules: raise PlanError(issues)
    chosen = None
    try:
        if chosen := pick(parts.get("PICK"), len(items)):
            for goal in chosen["goals"]: goal["stage"] = kept[goal["stage"]]
    except (ValueError, TypeError, KeyError, IndexError, OverflowError): chosen, issues = None, [*issues, dict(code="pick")]
    if issues and not review: raise PlanError(issues)
    result = dict(rules=rules, pick=chosen, reply="\n".join([reply, *reasons]).strip())
    return {**result, "issues": issues, "originalStages": list(kept)} if review else result
