"""Authenticated prescreen and independent DFT selection for forward projects."""
import atexit, json, os, queue, re, sqlite3, subprocess, sys, tempfile, threading, time
from contextlib import closing
from pathlib import Path
from django.http import JsonResponse
import agent, catalog, fast_screen as fast, hpc, project_views, qc_vault

_qet_proc, _qet_q, _qet_last = None, None, 0.0
_QET_IDLE_SEC = 1800

def _stop_qet():
    global _qet_proc, _qet_q
    p, _qet_proc, _qet_q = _qet_proc, None, None
    if p and p.poll() is None:
        try: p.terminate(); p.wait(timeout=3)
        except Exception:
            try: p.kill()
            except Exception: pass
atexit.register(_stop_qet)

def _qet_call(req, timeout=170):
    global _qet_proc, _qet_q, _qet_last
    import fast_qet
    if _qet_proc is not None and (_qet_proc.poll() is not None or (time.monotonic() - _qet_last > _QET_IDLE_SEC)):
        _stop_qet()
    if _qet_proc is None:
        p = subprocess.Popen(
            [sys.executable, "-I", "-B", str(Path(fast_qet.__file__).resolve()), "--serve"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            text=True, encoding="utf8", errors="replace", bufsize=1, cwd=fast.ROOT, **({"creationflags": 0x08000000} if os.name == "nt" else {}),
        )
        q = queue.Queue()
        def _reader(stream, out_q):
            try:
                for ln in stream: out_q.put(ln)
            finally: out_q.put(None)
        threading.Thread(target=_reader, args=(p.stdout, q), daemon=True).start()
        try:
            hello = q.get(timeout=timeout)
            if not hello or not json.loads(hello).get("ready"): raise ValueError("QET worker init failed")
        except Exception:
            try: p.kill()
            except Exception: pass
            raise
        _qet_proc, _qet_q = p, q
    try:
        _qet_proc.stdin.write(json.dumps(req, allow_nan=False) + "\n")
        _qet_proc.stdin.flush()
        raw = _qet_q.get(timeout=timeout)
        if not raw: raise ValueError("QET worker closed")
        msg = json.loads(raw)
        if not msg.get("ok"): raise ValueError(msg.get("error") or "QET error")
        _qet_last = time.monotonic()
        return msg["result"]
    except Exception:
        _stop_qet()
        raise

def qet(home, items):
    if not items or len(items) > 30: raise ValueError("QET 每次分析 1–30 个分子")
    if not fast.available()["qet"]: raise ValueError("QET 自检未通过")
    if not fast.qslot.acquire(False): raise ValueError("QET 正忙，请稍后再试")
    try:
        import fast_qet; key, rows, req, ids = fast_qet.REV + "/" + fast.PROFILE, {}, [], []
        with closing(sqlite3.connect(home / "fast-v1.sqlite3", timeout=5)) as db:
            db.execute("CREATE TABLE IF NOT EXISTS qet (profile TEXT,smi TEXT,result TEXT,PRIMARY KEY(profile,smi))")
            for mid, smi in items:
                if hit := db.execute("SELECT result FROM qet WHERE profile=? AND smi=?", (key, smi)).fetchone(): rows[mid] = json.loads(hit[0]); continue
                try: m = fast.geometry(smi)
                except (ValueError, RuntimeError): rows[mid] = None; continue
                ids.append((mid, smi)); req.append(([a.GetSymbol() for a in m.GetAtoms()], m.GetConformer().GetPositions().tolist(), fast.Chem.GetFormalCharge(m)))
            if req:
                try:
                    vals = _qet_call(req, timeout=170)
                    if not isinstance(vals, list) or len(vals) != len(req): raise ValueError()
                except (subprocess.SubprocessError, OSError, ValueError, IndexError, queue.Empty): raise ValueError("QET 推理失败或超时，未写入 DFT 结果") from None
                with db:
                    for (mid, smi), val in zip(ids, vals):
                        rows[mid] = val
                        if val: db.execute("INSERT OR REPLACE INTO qet VALUES(?,?,?)", (key, smi, json.dumps(val, allow_nan=False)))
        return JsonResponse({"rows": rows})
    finally: fast.qslot.release()
def endpoint(path, data):
    if not path.is_file(): raise ValueError("项目不存在")
    action, home = data["action"], path.parent.parent
    with closing(agent.connect(path)) as db:
        db.execute("BEGIN"); design, ids = db.execute("PRAGMA application_id").fetchone()[0] == 0x4D534944, data.get("ids", [])
        if type(ids) != list or len(ids) > 2000 or any(type(i) != str or len(i) > 256 for i in ids) or len(set(ids)) != len(ids): raise ValueError("请检查候选名单")
        if design:
            if action not in ("qet", "uma"): raise ValueError("请选择正向项目")
            nodes = json.loads(db.execute("SELECT state FROM design").fetchone()[0])["nodes"]; items = [(i, nodes[i]["smi"]) for i in ids]
        else:
            stage, rules = data["stage"], json.loads(db.execute("SELECT rules FROM meta").fetchone()[0])
            if type(stage) != int or not 0 <= stage < len(rules) or not qc_vault.supports(rules[stage]): raise ValueError("请先选择待算 DFT 阶段")
            rule = rules[stage]
            if action == "fastPage":
                if type(offset := data["offset"]) != int or not 0 <= offset <= 100000000: raise ValueError("无效页码")
                items = db.execute("SELECT id,smiles FROM mol WHERE state='waiting' AND stage=? ORDER BY rowid LIMIT 24 OFFSET ?", (stage, offset)).fetchall()
            else:
                items = [db.execute("SELECT id,smiles FROM mol WHERE id=? AND state='waiting' AND stage=?", (mid, stage)).fetchone() for mid in ids]
                if not items or not all(items): raise ValueError("待算列表有变化，请刷新")
        items = [tuple(x) for x in items]
    if action == "qet": return qet(home, items)
    if action == "uma":
        if len(items) != 1: raise ValueError("UMA 构象复筛每次请选择 1 个分子")
        import uma_bridge; mid, smi = items[0]; return JsonResponse(dict(rows=uma_bridge.screen(smi), model="uma-s-1p2p1", task="omol", mol=mid, smi=smi))
    if action == "fastPage":
        rows = fast.compute(home, [s for _, s in items]) if items else []
        return JsonResponse(dict(rows=[dict(id=i, smi=s, values=r.get("values", {}), error=r.get("error", "")) for (i, s), r in zip(items, rows)]))
    if action != "fastFork": raise ValueError("未知操作")
    new = data["new"]
    if not re.fullmatch(r"[\w -]{1,80}", new) or new.strip() != new or Path(new + ".sqlite").is_reserved(): raise ValueError("新项目名无效")
    if (dest := path.with_name(new + ".sqlite")).exists(): raise ValueError("项目名已存在")
    with tempfile.TemporaryDirectory(dir=path.parent) as d:
        stagefile = Path(d) / "selection.sqlite"
        with closing(sqlite3.connect(stagefile)) as out, out:
            out.executescript(agent.DDL); out.execute("INSERT INTO meta VALUES (?,?,?)", (agent.encode([rule]), "终验 · " + path.stem, "csv"))
            catalog.supplement(out, None); hpc.configure(out, "worker"); rules = agent.get_rules(out)
            for mid, smi in items:
                attrs = dict(id=mid, smiles=smi); out.execute("INSERT INTO mol(id,smiles,attrs) VALUES (?,?,?)", (mid, smi, agent.encode(attrs))); agent.advance(out, rules, mid, attrs, 0)
        project_views.publish_project(stagefile, dest)
    return JsonResponse(dict(name=new))
