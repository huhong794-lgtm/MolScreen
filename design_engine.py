"""One design is one standard MolScreen SQLite project plus its design state."""
import json, math, re, sqlite3, sys, tempfile
from contextlib import closing
from pathlib import Path
from time import monotonic
import agent, catalog, design_chem as chem, design_learning as learn, fast_design as fast
import hpc, project_views, qc_vault, rdkit_worker, shared_dft

APP_ID = 0x4D534944
MODES = ("range", "ge", "le", "near", "up", "down", "keep", "max", "min", "pctUp", "pctDown")
QUANTUM = dict(homo_eV=("HOMO", "eV"), lumo_eV=("LUMO", "eV"), gap_eV=("HOMO–LUMO 能隙", "eV"), mu=("偶极矩", "D"), esp_min=("ESP 极小值", "kcal/mol"), esp_max=("ESP 极大值", "kcal/mol"), binding_energy=("离子结合能", "kcal/mol"))
_EXTRA_RDKIT = set("sa_score fraction_csp3 stereo_count hetero_count pfas molar_refractivity bertz labute_area".split())
_BOUNDS = (("depth", 2, 1, 4), ("chain", 1, 1, 5), ("limit", 360, 1, 2000), ("parents", 3, 1, 12), ("rate", 20, 10, 30), ("generations", 3, 1, 10), ("rounds", 3, 1, 30), ("target", 10, 0, 10000), ("budget", 1000, 1, 10000), ("patience", 2, 1, 30))

def metrics():
    fields = {o["field"]: dict(field=o["field"], name=o["name"], source="rdkit", unit=o["unit"]) for o in rdkit_worker.OPTIONS if not o.get("params") and rdkit_worker.DESCRIPTORS[o["field"]][-1]}
    fields.update({f: dict(field=f, name=n, source="external", unit=u, params=dict(protocol=qc_vault.DEFAULT_PROTOCOL)) for f, (n, u) in QUANTUM.items()})
    fields.update({f: {k: o[k] for k in ("field", "name", "unit", "source", "params")} for f, o in catalog.SPECS.items() if (o["source"] == "rdkit" and not o["params"] and f in _EXTRA_RDKIT) or (qc_vault.supports(o) and set(o["params"]) == {"protocol"})})
    return fields
def bounded(x, low, high):
    if type(x) != int or not low <= x <= high: raise ValueError(f"参数应为 {low}–{high} 的整数")
    return x
def local(m, c): return {r["field"]: float(rdkit_worker.descriptor(m, r)) for r in c["rules"] if r["source"] == "rdkit"}
def batch_size(count, rate, full=False): return count if full or count <= 120 else math.ceil(count * rate / 100)
def blocked(n, nodes):
    while n:
        if n.get("skip"): return True
        n = nodes.get(n["parent"])
    return False
def validate(data):
    c = {k: bounded(data.get(k, v), lo, hi) for k, v, lo, hi in _BOUNDS} | {k: bool(data.get(k, True)) for k in ("intermediate", "repeat", "core", "adaptive")}
    for k, d in (("groups", chem.GROUPS), ("frags", chem.FRAGS), ("sides", chem.SIDE)): c[k] = data.get(k, d); chem.fragments(c[k])
    c.update(elements=data.get("elements", ["C", "N", "O", "S"]), ops=data.get("ops", "ABCDEF"), order=data.get("order", "AB"), mode=data.get("mode", "free"), **{k: data.get(k, []) for k in ("allow", "lock", "sites")})
    if "selected" in data: c["selected"] = data["selected"]
    for bad, msg in ((not isinstance(c["elements"], list) or len(c["elements"]) > 4 or bool(set(c["elements"]) - set("CNOS")), "杂原子无效"),
                     ("selected" in c and (type(c["selected"]) != list or not 1 <= len(c["selected"]) <= 80), "请在母体结构上点选要修改的原子"),
                     (any(not isinstance(c[k], list) or len(c[k]) > 80 for k in ("allow", "lock", "sites")), "母体位点无效"),
                     (c["mode"] not in ("free", "single", "order") or not re.fullmatch("[A-F]{1,6}", c["ops"]), "请选择分子编程策略")):
        if bad: raise ValueError(msg)
    c["ops"] = "".join(dict.fromkeys(c["ops"]))
    if c["mode"] == "order":
        if not re.fullmatch("[A-F]{1,6}", c["order"]) or set(c["order"]) - set(c["ops"]): raise ValueError("顺序请填写 1–6 个已勾选的操作代号，例如 BAF")
        if not c["repeat"] and len(set(c["order"])) < len(c["order"]): raise ValueError("请允许重复操作")
    else: c["order"] = "AB"
    c["goals"], options, rules = [], metrics(), {}
    if not isinstance(data["goals"], list) or not 1 <= len(data["goals"]) <= 10: raise ValueError("请设置 1–10 项设计目标")
    for g in data["goals"]:
        if (f := g["field"]) not in options or f in rules or g["mode"] not in MODES: raise ValueError("请检查目标是否重复或不支持")
        v, h = agent.finite(g.get("value", 0)), agent.finite(g.get("hi", 0))
        if max(abs(v), abs(h)) > 1e7 or (g["mode"] == "range" and h < v) or (g["mode"] == "near" and h < 0) or (g["mode"] in MODES[4:] and v < 0): raise ValueError("请检查目标上下限及变化幅度")
        rule = dict(options[f])
        if f == "binding_energy":
            if (ion := qc_vault.normalize_ion(g.get("ion", "Zn2+"))) not in qc_vault.ION_SPECS: raise ValueError("不支持的离子")
            rule["params"], rule["name"] = dict(rule["params"], ion=ion), ion + " " + rule["name"]
        rule["min"] = catalog.RANGES.get(f, (-1e15, None))[0] if f not in catalog.INT else 0; rules[f] = rule
        c["goals"].append(dict(field=f, mode=g["mode"], value=v, hi=h, weight=bounded(g.get("weight", 1), 1, 10), hard=bool(g.get("hard")), ion=rule.get("params", {}).get("ion")))
    c["rules"] = sorted(rules.values(), key=lambda r: r["source"] == "external"); c["external"] = [r["field"] for r in c["rules"] if r["source"] == "external"]
    fast.configure(c, data); return c
def preview_cache(nodes, c):
    if not c["external"]: return
    home, proto = Path(qc_vault.user_database.get() or qc_vault.DATABASE).parent, qc_vault.normalize_protocol(qc_vault.DEFAULT_PROTOCOL)[0]
    q1 = lambda conn, sql, args: (r[0] if (r := conn.execute(sql, args).fetchone()) else None)
    with closing(qc_vault.connect()) as vault, shared_dft.connection(home) as shared:
        for n in nodes:
            smi = qc_vault.canonical_smiles(n["smi"])
            mol = vault.execute("SELECT homo_h,lumo_h,gap_h,mu_debye,esp_min_kcal,esp_max_kcal FROM qc_molecule WHERE smiles_key=? AND proto_key=?", (smi, proto)).fetchone()
            for r in c["rules"]:
                if r["source"] != "external": continue
                f, ion, col = r["field"], r["params"].get("ion", ""), shared_dft.FIELDS.get(r["field"].removesuffix("_eV"))
                val = (q1(vault, "SELECT value FROM extra_qc WHERE smiles=? AND proto=? AND field=?", (smi, proto, f)) if not col else q1(vault, "SELECT bind_kcal FROM qc_binding WHERE smiles_key=? AND proto_key=? AND ion=?", (smi, proto, ion)) if ion else (mol[col] if mol else None))
                if val is None and col and shared: val = q1(shared, "SELECT value FROM results WHERE k=? AND field=? AND owner<>? AND NOT EXISTS(SELECT 1 FROM preferences WHERE owner=? AND reuse=0) ORDER BY rowid DESC LIMIT 1", (shared_dft.key(smi, proto, ion), col, home.name, home.name))
                if val is not None and math.isfinite(val):
                    if col and col.endswith("_h"): val = qc_vault._convert_energy_from_hartree(val, r["unit"])
                    if col and col.endswith("_kcal"): val = qc_vault._convert_from_kcal(val, r["unit"])
                    n["values"][f] = val
            n["cached"] = all(f in n["values"] for f in c["external"])
def generate(s, parents):
    c, nodes = s["cfg"], s["nodes"]
    if len(nodes) >= 10001: raise ValueError("项目已达到 10000 个候选的上限")
    idx, ref = {n["smi"]: n for n in nodes.values()}, nodes["M0"]["values"]
    s["gen"] += 1; s.update(batch=0, stale=0, pool=[], model={}, historyBest=None, filters=0, truncated=False); lcfg = dict(c, _limits={})
    if c["adaptive"] and s["gen"] > 1 and c["mode"] == "free":
        gains = {k: [] for k in c["ops"]}
        for x in nodes.values():
            if x["parent"] and "score" in x and not blocked(x, nodes) and len(x["op"]) == 1: gains[x["op"]].append(x["score"] - nodes[x["parent"]]["score"])
        lcfg["ops"] = "".join(sorted(gains, key=lambda k: -sum(gains[k]) / (len(gains[k]) + 3)))
    s["priority"], deadline = lcfg["ops"], monotonic() + 18; streams, made, attempts = [(p, chem.variants(p, lcfg, deadline)) for p in parents], 0, 0
    while streams and made < c["limit"] and len(nodes) < 10001 and attempts < max(1500, c["limit"] * 10):
        p, it = streams.pop(0)
        if (res := next(it, None)) is None: continue
        streams.append((p, it)); attempts += 1; smi, ids, op, log, changed = res; path = [p["id"], op, log]
        if smi in idx:
            if (other := idx[smi])["gen"] == s["gen"]:
                if op not in other.get("orders", []): other.setdefault("orders", [other["op"]]).append(op)
                if path not in other["paths"]:
                    if len(other["paths"]) < 32: other["paths"].append(path)
                    else: other["more"] = True
            continue
        try: values = local(chem.parse(smi), c)
        except (ValueError, RuntimeError, ArithmeticError): s["filters"] += 1; continue
        if any(g["hard"] and g["field"] in values and not learn.contribution(g, values[g["field"]], ref[g["field"]])[1] for g in c["goals"]): s["filters"] += 1; continue
        mid = f"M{len(nodes):04d}"
        idx[smi] = nodes[mid] = dict(id=mid, smi=smi, changed=changed, lineage=ids, op=op, orders=[op], paths=[path], parent=p["id"], gen=s["gen"], values=values, status="pool", cached=False)
        s["pool"].append(mid); made += 1
    s["truncated"] = bool(streams or lcfg["_limits"])
    preview_cache(([nodes["M0"]] if s["gen"] == 1 else []) + [nodes[i] for i in s["pool"]], c)
    if not made:
        if s["gen"] == 1: raise ValueError("没有符合条件的新结构。请增加可修改的相邻原子，或调整操作与硬约束。")
        s["gen"] -= 1; s.update(done="没有新的合规结构", next="done", proposal=[])
def enqueue(db, nodes):
    rules = agent.get_rules(db)
    for x in nodes: attrs = dict(id=x["id"], smiles=x["smi"]); db.execute("INSERT INTO mol(id,smiles,attrs) VALUES (?,?,?)", (x["id"], x["smi"], agent.encode(attrs))); agent.advance(db, rules, x["id"], attrs, 0)
def sync(db, s):
    c, nodes, fields = s["cfg"], s["nodes"], [r["field"] for r in s["cfg"]["rules"]]
    for mid, i, val, src in db.execute("SELECT mol,stage,value,origin FROM history"): nodes[mid]["values"][fields[i]] = val; nodes[mid].setdefault("sources", {})[fields[i]] = src
    for mid, status, note in db.execute("SELECT id,state,note FROM mol"):
        x = nodes[mid]; x.update(status=status, note=note); x.pop("preliminary", None)
        if status == "accepted": x.update(learn.score(c["goals"], x["values"], nodes["M0"]["values"]))
    s["waiting"], s["spent"], s["hits"] = sum(n["status"] == "waiting" for n in nodes.values()), sum(bool(n.get("charged")) for n in nodes.values()), sum(bool(n.get("hit")) and n["gen"] > 0 and not blocked(n, nodes) for n in nodes.values())
def recommend(s, completed=False):
    if s.get("verify"): return fast.finish(s)
    c, nodes = s["cfg"], s["nodes"]; s.update(proposal=[], next="batch", done="")
    if s["waiting"]: s["next"] = "wait"; return
    if (seed := nodes["M0"])["status"] not in ("accepted", "pool"): s.update(next="error", done="母体计算未完成，请在算力页重试"); return
    observed = [x for x in nodes.values() if x["status"] == "accepted" and "score" in x]; valid = [x for x in observed if x["gen"] == s["gen"] and not blocked(x, nodes)]
    if completed:
        best = max((x["score"] for x in valid), default=-1)
        if s["historyBest"] is None or best > s["historyBest"] + 0.001: s.update(historyBest=best, stale=0)
        else: s["stale"] += 1
    rem, spare, done = [nodes[i] for i in s["pool"] if nodes[i]["status"] == "pool" and not blocked(nodes[i], nodes)], c["budget"] - s["spent"], lambda msg: s.update(next="done", done=msg)
    if c["target"] and s["hits"] >= c["target"]: return done("已达到目标分子数")
    if spare <= 0 and any(not n["cached"] for n in rem) and c["external"]: return done("已达到计算预算")
    if s["batch"] and (not rem or s["batch"] >= c["rounds"] or (valid and s["stale"] >= c["patience"])):
        for cond, msg in ((not valid, "本代暂无可用父代"), (len(nodes) >= 10001, "已达项目候选上限"), (s["gen"] >= c["generations"], "已达到最大代数"), (c["external"] and spare <= 0, "已达到计算预算")):
            if cond: return done(msg)
        return s.update(next="evolve", proposal=[n["id"] for n in learn.parents(valid, c["parents"])])
    cached, pool = [n for n in rem if n["cached"]], [n for n in rem if not n["cached"]]
    if s["batch"] == 0: s["initial"], s["batchSize"] = len(pool), batch_size(len(pool), c["rate"], not c["external"] or s["full"])
    n = min(len(pool), s["batchSize"], spare if c["external"] else len(pool))
    if len(pool) > n and n: chosen, s["model"] = fast.shortlist(pool, observed, seed, c, n) if fast.enabled(s) else learn.shortlist(pool, observed, seed["values"], c, n)
    else: chosen = pool[:n]
    s["proposal"] = [x["id"] for x in cached + chosen]
    if not s["proposal"]: done("没有待算候选")
def new_project(path, payload):
    if path.exists(): raise ValueError("项目名已存在")
    cfg, smi = validate(payload["cfg"]), chem.resolve(payload["smi"]); m = chem.parse(smi)
    seed = dict(id="M0", smi=smi, lineage=chem.setup(m, cfg), parent="", op="", paths=[], gen=0, status="pool", values=local(m, cfg), cached=False)
    state = dict(cfg=cfg, gen=0, nodes={"M0": seed}, full=False, rev=1, paused=False); generate(state, [seed])
    with tempfile.TemporaryDirectory(dir=path.parent) as td:
        stage = Path(td) / "design.sqlite"
        with closing(sqlite3.connect(stage)) as db, db:
            db.executescript(agent.DDL); db.execute(f"PRAGMA application_id={APP_ID}"); db.execute("CREATE TABLE design (state TEXT NOT NULL)")
            db.execute("INSERT INTO meta VALUES (?,?,?)", (agent.encode(cfg["rules"]), "逆向设计", "MolScreen-ID"))
            catalog.supplement(db, None); hpc.configure(db, "worker"); sync(db, state); recommend(state); db.execute("INSERT INTO design VALUES (?)", (agent.encode(state),))
        project_views.publish_project(stage, path)
    return state
def mutate(db, s, p):
    act, nodes, c = p["action"], s["nodes"], s["cfg"]
    if s.get("verify"): raise ValueError("已进入终验，请在算力页管理任务")
    if act in ("pause", "resume"): s["paused"] = act == "pause"; return
    if act == "stop": s.update(stopped=True, paused=False, next="done", done="已终止进化", proposal=[]); return
    if s["paused"] or s["waiting"]: raise ValueError("请先恢复进化或等待计算完成")
    if fast.enabled(s):
        if act == "verify": return fast.verify(db, s, p, sys.modules[__name__])
        if s.get("pending"):
            if act != "screen": raise ValueError("请先完成本批预筛")
            fast.apply(s); sync(db, s)
            if not s.get("pending"): recommend(s, True)
            return
    if act == "skip":
        if not (node := nodes[p["id"]])["gen"]: raise ValueError("母体不可排除")
        node["skip"] = not node.get("skip", False); sync(db, s); recommend(s); return
    if act == "evolve":
        parents = [nodes[i] for i in dict.fromkeys(p.get("ids", s["proposal"]))]
        for bad, msg in ((s["next"] != "evolve", "本代尚未完成"), (not 1 <= len(parents) <= 12 or any(x["status"] != "accepted" or x["gen"] != s["gen"] or blocked(x, nodes) for x in parents), "请从本代已计算分子中选择 1–12 个父代"), (s["gen"] >= c["generations"], "已到达最大代数，可从该节点新建设计")):
            if bad: raise ValueError(msg)
        prev = dict(s); generate(s, parents)
        if s["next"] == "done": s.update(prev, next="done", done="没有新的合规结构", proposal=[])
        else: recommend(s)
        return
    if act != "batch" or s["next"] != "batch": raise ValueError("当前阶段无法执行此操作")
    if full := p.get("full") is True: s["full"] = True
    ids = set(p.get("ids", s["proposal"]))
    if not (chosen := [x for x in (nodes[i] for i in s["pool"]) if x["status"] == "pool" and not blocked(x, nodes) and (full or x["id"] in ids or x["cached"])]): raise ValueError("请至少选择一个候选分子")
    if (sum(not x["cached"] for x in chosen) if c["external"] else 0) + s["spent"] > c["budget"]: raise ValueError("超出当前项目计算预算，请减少本批分子数")
    s["batch"] += 1
    for x in chosen: x.update(batch=s["batch"], charged=bool(c["external"] and not x["cached"])); x.pop("pred", None)
    if nodes["M0"]["status"] == "pool": chosen.insert(0, nodes["M0"])
    if fast.enabled(s): s["pending"] = [n["id"] for n in chosen]; fast.apply(s)
    else: enqueue(db, chosen)
    sync(db, s)
    if not s.get("pending"): recommend(s, not s["waiting"])
def project(path, p):
    if p["action"] == "create": return new_project(path, p)
    if not path.is_file(): raise ValueError("项目不存在")
    with closing(agent.connect(path)) as db, db:
        if db.execute("PRAGMA application_id").fetchone()[0] != APP_ID: raise ValueError("请选择逆向设计项目")
        db.execute("BEGIN IMMEDIATE"); s = json.loads(db.execute("SELECT state FROM design").fetchone()[0]); old_next, prev = s["next"], s["waiting"]; sync(db, s)
        if p["action"] != "read":
            if p.get("rev") != s["rev"] or prev != s["waiting"]: raise ValueError("项目进度已更新，请刷新后重试")
            if s.get("stopped"): raise ValueError("进化已终止")
            mutate(db, s, p)
        elif prev != s["waiting"] and not s.get("stopped"): recommend(s, prev > 0 and not s["waiting"])
        elif s["next"] == "error" and s["nodes"]["M0"]["status"] == "accepted": recommend(s)
        if p["action"] != "read" or prev != s["waiting"] or s["next"] != old_next: s["rev"] += 1; db.execute("UPDATE design SET state=?", (agent.encode(s),))
    return s
