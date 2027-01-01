"""Standalone direct molecule computation queue (Web UI + MCP), decoupled from funnel projects."""
import csv, json, math, re, sqlite3, tempfile, time
from contextlib import closing
from pathlib import Path
from django.http import FileResponse, JsonResponse
import agent, assistant_plan, design_import, hpc, property_methods as methods, qc_vault, remote_dispatch, studio

JOB_ID_RE = re.compile(r"^[A-Za-z0-9_-]{3,80}$")
SAFE_ID_RE = re.compile(r"[^\w.-]+")
DEFAULT_PROTOCOL = "B3LYP/6-31G(d) Opt"

METRICS = [
    ("mol_wt", "分子量 (MW)", "g/mol", "rdkit"),
    ("crippen_logp", "脂水分配系数 (LogP)", "1", "rdkit"),
    ("tpsa", "极性表面积 (TPSA)", "A^2", "rdkit"),
    ("hba", "氢键受体数 (HBA)", "1", "rdkit"),
    ("hbd", "氢键供体数 (HBD)", "1", "rdkit"),
    ("rotatable_bonds", "可旋转键数", "1", "rdkit"),
    ("fraction_csp3", "sp³ 碳比例", "1", "rdkit"),
    ("sa_score", "合成难度 (SA)", "1", "rdkit"),
    ("xtb_homo_eV", "xTB HOMO", "eV", "xtb"),
    ("xtb_lumo_eV", "xTB LUMO", "eV", "xtb"),
    ("xtb_gap_eV", "xTB 能隙", "eV", "xtb"),
    ("xtb_mu", "xTB 偶极矩", "D", "xtb"),
    ("xtb_q_min", "xTB 最小原子电荷", "e", "xtb"),
    ("xtb_q_max", "xTB 最大原子电荷", "e", "xtb"),
    ("homo_eV", "DFT HOMO 能级", "eV", "dft"),
    ("lumo_eV", "DFT LUMO 能级", "eV", "dft"),
    ("gap_eV", "DFT 能隙", "eV", "dft"),
    ("mu", "DFT 偶极矩", "D", "dft"),
    ("esp_min", "DFT ESP 极小值", "kcal/mol", "dft"),
    ("esp_max", "DFT ESP 极大值", "kcal/mol", "dft"),
    ("binding_energy", "DFT 离子配位结合能", "kcal/mol", "dft"),
    ("mpi", "DFT 分子极性指数 MPI", "kcal/mol", "dft"),
    ("esp_neg_fraction", "DFT 负静电势面积占比", "1", "dft"),
    ("vip", "DFT 垂直电离能 VIP", "eV", "dft"),
    ("vea", "DFT 垂直电子亲和能 VEA", "eV", "dft"),
    ("est_oxidation", "DFT 氧化电位估算", "V", "dft"),
    ("est_reduction", "DFT 还原电位估算", "V", "dft"),
]
METRIC_MAP = {f: (label, unit, grp) for f, label, unit, grp in METRICS}
GROUP_ORDER = {"rdkit": 0, "xtb": 1, "dft": 2}


def jobs_dir(folder):
    d = Path(folder).parent / "direct_jobs"
    d.mkdir(parents=True, exist_ok=True)
    return d


def job_path(folder, job_id, *, must_exist=True):
    if not isinstance(job_id, str) or not JOB_ID_RE.fullmatch(job_id):
        raise ValueError("计算任务编号无效")
    p = jobs_dir(folder) / (job_id + ".sqlite")
    if p.is_reserved() or p.resolve().parent != jobs_dir(folder).resolve():
        raise ValueError("计算任务编号无效")
    if must_exist and not p.is_file():
        raise ValueError("找不到该独立计算任务")
    return p


def _meta_path(sqlite_path):
    return sqlite_path.with_suffix(".meta.json")


def _read_meta(sqlite_path):
    mp = _meta_path(sqlite_path)
    if mp.is_file():
        try:
            return json.loads(mp.read_text(encoding="utf8"))
        except Exception:
            pass
    return {}


def parse_molecules(raw, *, max_count=200):
    """Parse list or newline/CSV text of SMILES / CAS / EC / names into [(id, smiles, note)]."""
    if isinstance(raw, list):
        entries = raw
    elif isinstance(raw, str):
        entries = [ln.strip() for ln in raw.replace("\r\n", "\n").split("\n") if ln.strip()]
    else:
        raise ValueError("请提供分子列表（支持每行一个 SMILES、CAS 号或名称）")
    if not entries:
        raise ValueError("请至少输入 1 个分子")
    if len(entries) > max_count:
        raise ValueError(f"单次独立计算最多支持 {max_count} 个分子，当前提交了 {len(entries)} 条")

    rows, used_ids, errors = [], set(), []
    for idx, entry in enumerate(entries, 1):
        cid, query = "", ""
        if isinstance(entry, dict):
            cid = str(entry.get("id") or "").strip()
            query = str(entry.get("smiles") or entry.get("query") or entry.get("name") or "").strip()
        elif isinstance(entry, str):
            line = entry.strip()
            if idx == 1 and re.fullmatch(r"(?i)(?:id|name|mol_id)[,\t]\s*(?:smiles|query|structure)(?:[,\t].*)?", line):
                continue
            sep = "\t" if "\t" in line else ("," if "," in line else None)
            if sep:
                parts = [p.strip().strip('"') for p in line.split(sep)]
                if len(parts) >= 2 and parts[0] and parts[1]:
                    try:
                        design_import.lookup(parts[1])
                        cid, query = parts[0], parts[1]
                    except ValueError:
                        query = line
                else:
                    query = line
            else:
                query = line
        if not query:
            continue
        try:
            hits = design_import.lookup(query)
            hit = hits[0]
            smi = hit["smi"]
        except ValueError as exc:
            errors.append(f"第 {idx} 行 ({query[:32]}): {exc}")
            continue
        base_id = SAFE_ID_RE.sub("_", cid or hit.get("cas") or (query if len(query) <= 24 and re.fullmatch(r"[A-Za-z0-9._-]+", query) else f"M{len(rows)+1}")).strip("_") or f"M{len(rows)+1}"
        mid = base_id[:40]
        suf = 2
        while mid in used_ids:
            mid = f"{base_id[:34]}_{suf}"
            suf += 1
        used_ids.add(mid)
        rows.append((mid, smi, query, hit.get("source", "")))
    if errors:
        raise ValueError("部分分子无法解析：\n" + "\n".join(errors[:6]))
    if not rows:
        raise ValueError("未解析到有效分子，请检查输入格式")
    return rows


def build_rules(fields, *, protocol=DEFAULT_PROTOCOL, ion="Li+"):
    if not isinstance(fields, list) or not fields:
        raise ValueError("请至少选择 1 个计算指标")
    seen, ordered = set(), []
    for f in fields:
        if not isinstance(f, str) or f not in METRIC_MAP:
            raise ValueError(f"不支持的直算指标：{f}")
        if f not in seen:
            seen.add(f)
            ordered.append(f)
    ordered.sort(key=lambda f: GROUP_ORDER[METRIC_MAP[f][2]])

    opts = assistant_plan.common_options()
    proto = (protocol or DEFAULT_PROTOCOL).strip()
    if ion not in qc_vault.ION_SPECS:
        raise ValueError(f"不支持的配位离子：{ion}")
    rules = []
    for f in ordered:
        spec = opts.get(f)
        if not spec:
            raise ValueError(f"指标配置缺失：{f}")
        r = {k: (dict(spec[k]) if isinstance(spec[k], dict) else spec[k]) for k in ("name", "source", "field", "unit", "params") if k in spec}
        if r.get("source") == "external":
            r.setdefault("params", {})["protocol"] = proto
            if f == "binding_energy":
                r["params"]["ion"] = ion
                r["name"] = ion + " 配位结合能"
        bounds = spec.get("bounds")
        if bounds:
            r["min"], r["max"] = float(bounds[0]), float(bounds[1])
        elif spec.get("integer") or f in ("hba", "hbd", "rotatable_bonds"):
            r["min"], r["max"] = 0, 100000
        else:
            r["min"], r["max"] = -1e9, 1e9
        rules.append(r)
    return rules


def summarize_job(folder, sqlite_path, *, include_molecules=False):
    meta = _read_meta(sqlite_path)
    with closing(agent.connect(sqlite_path)) as db:
        db.execute("BEGIN")
        rules = list(agent.get_rules(db))
        counts = dict(db.execute("SELECT state, count(*) FROM mol GROUP BY state"))
        total = sum(counts.values())
        outcomes = {i: (n, u or 0) for i, n, u in db.execute(
            "SELECT stage, count(*), sum(origin LIKE 'QC-Vault@%' OR origin LIKE 'THEMol/MBIS@%') FROM history GROUP BY stage")}
        by_st = {(s, st): c for s, st, c in db.execute(
            "SELECT stage, state, count(*) FROM mol WHERE state IN ('waiting','failed','invalid','missing') GROUP BY stage, state")}
        tasks = {i: (t, d) for i, t, d in db.execute("SELECT stage, count(*), count(receipt) FROM task GROUP BY stage")}
        has_archive = bool(db.execute("SELECT 1 FROM task WHERE receipt IS NOT NULL LIMIT 1").fetchone())
        stages = []
        waiting_stage = -1
        for i, rule in enumerate(rules):
            done_n, reused = outcomes.get(i, (0, 0))
            wn, fn = by_st.get((i, "waiting"), 0), by_st.get((i, "failed"), 0)
            if wn > 0 and waiting_stage < 0:
                waiting_stage = i
            ct, cd = tasks.get(i, (0, 0))
            stages.append(dict(stage=i, field=rule["field"], name=rule["name"], unit=rule["unit"], source=rule["source"],
                               done=done_n, waiting=wn, failed=fn, reused=reused, computeTotal=ct, computeDone=cd))
        dispatch = remote_dispatch.dispatch_status(sqlite_path)
        running = bool(dispatch and dispatch.get("state") in ("running", "stopping", "cancel_failed"))
        if running:
            status = "running"
        elif waiting_stage >= 0:
            status = "waiting_dft"
        elif counts.get("failed", 0) > 0:
            status = "has_failed"
        else:
            status = "complete"
        out = dict(
            id=sqlite_path.stem,
            title=meta.get("title") or sqlite_path.stem,
            created=meta.get("created") or int(sqlite_path.stat().st_mtime),
            source=meta.get("source") or "web",
            protocol=meta.get("protocol") or DEFAULT_PROTOCOL,
            ion=meta.get("ion") or "Li+",
            status=status,
            total=total,
            accepted=counts.get("accepted", 0),
            waiting=counts.get("waiting", 0),
            failed=counts.get("failed", 0),
            reusedTotal=sum(s["reused"] for s in stages),
            waitingStage=waiting_stage,
            stages=stages,
            dispatch=dispatch,
            hasArchive=has_archive,
        )
        if include_molecules:
            mols = list(db.execute("SELECT id, smiles, state, stage, note FROM mol ORDER BY rowid"))
            hist = {}
            for mid, stg, val, orig in db.execute("SELECT mol, stage, value, origin FROM history ORDER BY stage"):
                if 0 <= stg < len(rules):
                    f = rules[stg]["field"]
                    hist.setdefault(mid, {})[f] = dict(
                        value=round(float(val), 4) if math.isfinite(float(val)) else None,
                        unit=rules[stg]["unit"],
                        origin=methods.display_origin(rules, stg, orig),
                        cached=bool(orig.startswith(("QC-Vault@", "THEMol/MBIS@"))),
                    )
            out["molecules"] = [dict(id=r["id"], smiles=r["smiles"], state=r["state"], stage=r["stage"], note=r["note"], values=hist.get(r["id"], {})) for r in mols]
        return out


def list_jobs(folder):
    d = jobs_dir(folder)
    paths = sorted(d.glob("*.sqlite"), key=lambda p: p.stat().st_mtime, reverse=True)
    items = []
    for p in paths[:60]:
        if JOB_ID_RE.fullmatch(p.stem):
            try:
                items.append(summarize_job(folder, p, include_molecules=False))
            except Exception:
                continue
    return items


def create_job(folder, *, title="", molecules="", fields=None, protocol=DEFAULT_PROTOCOL, ion="Li+", target=None, auto_dispatch=False, max_mols=200, source_tag="web"):
    parsed = parse_molecules(molecules, max_count=max_mols)
    rules = build_rules(fields or [], protocol=protocol, ion=ion)
    jid = f"dc-{time.strftime('%Y%m%d-%H%M%S')}-{int(time.time() * 1000) % 10000:04d}"
    dest = job_path(folder, jid, must_exist=False)
    clean_title = (title or "").strip()[:80] or f"直接计算 ({len(parsed)} 分子)"

    with tempfile.TemporaryDirectory(dir=jobs_dir(folder)) as td:
        td_p = Path(td)
        csv_p = td_p / "input.csv"
        with csv_p.open("w", encoding="utf8", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(["id", "smiles"])
            for mid, smi, _, _ in parsed:
                w.writerow([mid, smi])
        rules_p = td_p / "rules.json"
        rules_p.write_text(json.dumps(rules, ensure_ascii=False), encoding="utf8")
        staged = td_p / "job.sqlite"
        agent.create(staged, csv_p, rules_p)
        with closing(agent.connect(staged)) as db, db:
            hpc.configure(db, "worker")
            db.execute("UPDATE meta SET source=?", (f"直算任务 ({len(parsed)} 条)",))
        staged.rename(dest)

    _meta_path(dest).write_text(json.dumps(dict(
        title=clean_title, created=int(time.time()), source=source_tag, protocol=protocol or DEFAULT_PROTOCOL, ion=ion or "Li+"
    ), ensure_ascii=False), encoding="utf8")

    detail = summarize_job(folder, dest, include_molecules=True)
    if auto_dispatch and detail["waitingStage"] >= 0:
        cfg = remote_dispatch.load_node_settings(folder)
        eff_target = target or cfg.get("activeTarget") or "desktop"
        remote_dispatch.start_dispatch(folder, dest, detail["waitingStage"], eff_target)
        detail = summarize_job(folder, dest, include_molecules=True)
    return detail


def dispatch_job(folder, job_id, target=None):
    p = job_path(folder, job_id)
    summary = summarize_job(folder, p, include_molecules=False)
    if summary["waitingStage"] < 0:
        raise ValueError("该任务当前没有待计算的 DFT 指标")
    cfg = remote_dispatch.load_node_settings(folder)
    eff_target = target or cfg.get("activeTarget") or "desktop"
    remote_dispatch.start_dispatch(folder, p, summary["waitingStage"], eff_target)
    return summarize_job(folder, p, include_molecules=True)


def stop_job(folder, job_id):
    p = job_path(folder, job_id)
    remote_dispatch.stop_dispatch(folder, p)
    return summarize_job(folder, p, include_molecules=True)


def delete_job(folder, job_id):
    p = job_path(folder, job_id)
    st = remote_dispatch.dispatch_status(p)
    if st and st.get("state") in ("running", "stopping", "cancel_failed"):
        raise ValueError("该任务正在运行或取消中，请先停止后再删除")
    p.unlink(missing_ok=True)
    _meta_path(p).unlink(missing_ok=True)
    p.with_suffix(".dispatch.json").unlink(missing_ok=True)
    return {"deleted": job_id}


def api(request):
    folder = request.project_dir
    home = folder.parent
    try:
        if request.method == "GET":
            jid = (request.GET.get("job") or "").strip()
            if not jid:
                return JsonResponse(dict(
                    metrics=[dict(field=f, label=lbl, unit=u, group=grp) for f, lbl, u, grp in METRICS],
                    ions=list(qc_vault.ION_SPECS),
                    jobs=list_jobs(folder),
                ))
            p = job_path(folder, jid)
            exp = (request.GET.get("export") or "").strip()
            if exp == "csv":
                td = tempfile.TemporaryDirectory(dir=jobs_dir(folder))
                try:
                    out = Path(td.name) / f"{jid}.csv"
                    agent.report(p, out)
                    dl = FileResponse(out.open("rb"), as_attachment=True, filename=out.name)
                    dl._resource_closers.append(td.cleanup)
                    return dl
                except BaseException:
                    td.cleanup()
                    raise
            if exp == "dft_zip":
                mol = (request.GET.get("mol") or "").strip()
                with closing(agent.connect(p)) as db:
                    return studio.batch_zip_response(db, home, jid, mol)
            return JsonResponse(summarize_job(folder, p, include_molecules=True))

        if request.method != "POST":
            return JsonResponse({"error": "请求方法不正确"}, status=405)
        if request.content_type != "application/json" or len(request.body) > 512 * 1024:
            return JsonResponse({"error": "请求格式无效或数据过大"}, status=400)
        data = json.loads(request.body)
        action = data.get("action")
        if action == "submit":
            res = create_job(
                folder,
                title=str(data.get("title") or ""),
                molecules=data.get("molecules", ""),
                fields=data.get("fields"),
                protocol=str(data.get("protocol") or DEFAULT_PROTOCOL),
                ion=str(data.get("ion") or "Li+"),
                target=data.get("target"),
                auto_dispatch=bool(data.get("autoDispatch", True)),
                max_mols=200,
                source_tag="web",
            )
            return JsonResponse(res)
        if action == "dispatch":
            return JsonResponse(dispatch_job(folder, str(data.get("job") or ""), target=data.get("target")))
        if action == "stop":
            return JsonResponse(stop_job(folder, str(data.get("job") or "")))
        if action == "delete":
            return JsonResponse(delete_job(folder, str(data.get("job") or "")))
        return JsonResponse({"error": "不支持的操作"}, status=400)
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)
    except (sqlite3.Error, OSError) as exc:
        return JsonResponse({"error": f"任务读写失败：{exc}"}, status=503)
