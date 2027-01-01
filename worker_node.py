"""MolScreen Remote Compute Worker Node (Multi-core RDKit + ByteDance THEMol + Gaussian + Plugins)."""
import argparse, hmac, json, os, platform, secrets, shutil, socket, subprocess, sys, tempfile, threading, time, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

BASE = Path(__file__).resolve().parent
if str(BASE / "runtime") not in sys.path: sys.path.insert(0, str(BASE / "runtime"))
import dft_reference, gaussian_worker, qc_vault, rdkit_worker, themol_worker

CONFIG_FILE = Path(os.environ.get("MOLSCREEN_DATA_DIR") or (BASE / "data")) / "worker-node-config.json"
STATE_LOCK, JOBS, ACTIVE_JOB_ID = threading.Lock(), {}, None
_CFG_KEYS = ("rdkitWorkers", "gaussianExe", "multiwfnExe", "gaussianNproc", "gaussianMemGB", "externalWorker", "themolDir")

def local_ipv4_addresses():
    ips = set()
    try: ips.update(ip for ip in socket.gethostbyname_ex(socket.gethostname())[2] if not ip.startswith("127."))
    except OSError: pass
    for probe in (("192.168.1.1", 80), ("10.0.0.1", 80), ("100.100.100.100", 80)):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                s.connect(probe)
                if not (ip := s.getsockname()[0]).startswith("127."): ips.add(ip)
        except OSError: pass
    return sorted(ips)

def _persist_config(cfg): CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True); CONFIG_FILE.write_text(json.dumps(cfg, indent=2, ensure_ascii=False), encoding="utf-8")
def load_worker_config(port_override=None, token_override=None):
    default_cores = max(1, os.cpu_count() or 4)
    cfg = {"port": 18770, "token": secrets.token_hex(16), "rdkitWorkers": default_cores, "gaussianExe": "",
           "multiwfnExe": os.environ.get("MOLSCREEN_MULTIWFN_EXE", ""), "gaussianNproc": max(1, min(8, default_cores // 2 or 1)),
           "gaussianMemGB": 8, "externalWorker": os.environ.get("MOLSCREEN_EXTERNAL_WORKER", ""), "themolDir": os.environ.get("MOLSCREEN_THEMOL_DIR", str(BASE / "themol-cache"))}
    if CONFIG_FILE.is_file():
        try:
            if isinstance(saved := json.loads(CONFIG_FILE.read_text(encoding="utf-8")), dict): cfg.update(saved)
        except (OSError, ValueError): pass
    if port_override: cfg["port"] = int(port_override)
    if token_override: cfg["token"] = str(token_override)
    _persist_config(cfg)
    return cfg
def save_worker_config(current_cfg, updates, persist=True):
    cfg = {**current_cfg, **{k: updates[k] for k in _CFG_KEYS if k in updates and updates[k] is not None}}
    if persist: _persist_config(cfg)
    return cfg

def _job_summary(job, full=False):
    out = {**{k: job[k] for k in ("jobId", "project", "state", "total", "completed", "engine")}, "rate": round(job["completed"] / max(0.1, time.monotonic() - job["startedMono"]), 1)}
    if full:
        out["error"] = job["error"]
        if job["state"] == "done": out["results"] = job["results"]
    return out
def capabilities_snapshot(cfg):
    cores = os.cpu_count() or 1
    try:
        from rdkit import rdBase
        rk_info = {"available": True, "version": rdBase.rdkitVersion, "workers": int(cfg.get("rdkitWorkers") or cores)}
    except ImportError: rk_info = {"available": False, "version": None, "workers": 0}
    try: ref_count = dft_reference.reference_count()
    except Exception: ref_count = 0
    themol_dir, ext_path = Path(cfg.get("themolDir") or (BASE / "themol-cache")), (cfg.get("externalWorker") or "").strip()
    g_info = {**gaussian_worker.find_gaussian(cfg.get("gaussianExe") or None), "nproc": int(cfg.get("gaussianNproc") or 4), "memGB": int(cfg.get("gaussianMemGB") or 8)}
    with STATE_LOCK: active = JOBS.get(ACTIVE_JOB_ID) if ACTIVE_JOB_ID else None
    return {"app": "MolScreen-Worker", "hostname": socket.gethostname(), "os": f"{platform.system()} {platform.release()}", "cpuCores": cores, "freeGB": round(shutil.disk_usage(BASE).free / 1e9, 1),
            "engines": {"rdkit": rk_info, "gaussian": g_info, "multiwfn": gaussian_worker.find_multiwfn(cfg.get("multiwfnExe") or None),
                        "themol": {"available": True, "referenceCount": ref_count, "cachedShards": len(list(themol_dir.glob("mbis_*.h5"))) if themol_dir.is_dir() else 0, "totalShards": len(dft_reference.SHARDS)},
                        "qcVault": qc_vault.vault_summary(gaussian_worker._worker_vault_path()),
                        "externalPlugin": {"configured": bool(ext_path), "path": ext_path, "exists": Path(ext_path).is_file() if ext_path else False}},
            "activeJob": _job_summary(active) if active else None}

def _run_jsonl_batch(prefix, tasks, runner):
    with tempfile.TemporaryDirectory(prefix=prefix) as td:
        inp, out = Path(td) / "tasks.jsonl", Path(td) / "results.jsonl"
        inp.write_text("\n".join(json.dumps(t, ensure_ascii=False) for t in tasks) + "\n", encoding="utf-8")
        runner(inp, out)
        return [json.loads(line) for line in out.read_text(encoding="utf-8-sig").splitlines() if line.strip()]
def _execute_themol_task(task, cfg):
    receipt, attrs, ref_meta = {k: task[k] for k in ("version", "task_id", "molecule_id", "field", "unit")}, {"smiles": task["smiles"]}, task.get("reference")
    if isinstance(ref_meta, dict): attrs.update(uuid=ref_meta.get("uuid"), h5_file=ref_meta.get("file"), subset=ref_meta.get("subset"))
    hit, problem = dft_reference.lookup(attrs)
    if problem: return {**receipt, "method": dft_reference.PROTOCOL, "status": "error", "error": problem}
    if hit is not None: return {**receipt, "method": hit[1], "status": "ok", "value": hit[0]}
    if isinstance(ref_meta, dict) and ref_meta.get("subset") == "MBIS":
        old_dir = os.environ.get("MOLSCREEN_THEMOL_DIR")
        os.environ["MOLSCREEN_THEMOL_DIR"] = str(cfg.get("themolDir") or (BASE / "themol-cache"))
        try: return _run_jsonl_batch("molscreen-tm-", [task], themol_worker.run)[0]
        except Exception as exc: return {**receipt, "method": dft_reference.PROTOCOL, "status": "error", "error": str(exc)}
        finally:
            if old_dir is None: os.environ.pop("MOLSCREEN_THEMOL_DIR", None)
            else: os.environ["MOLSCREEN_THEMOL_DIR"] = old_dir
    return {**receipt, "method": dft_reference.PROTOCOL, "status": "error", "error": "字节 THEMol MBIS 索引未收录该结构（可在算力节点运行 THEMol · MBIS 全库扩充索引，或改用 Gaussian 实算）"}
def _execute_external_script(tasks, script_path):
    return _run_jsonl_batch("molscreen-ext-", tasks, lambda inp, out: subprocess.run([sys.executable, script_path, str(inp), str(out)], check=True))
def _cancelled(job_id):
    with STATE_LOCK:
        if JOBS[job_id]["cancel"].is_set():
            JOBS[job_id]["state"] = "cancelled"
            return True
    return False

def _run_job(job_id, tasks, cfg):
    global ACTIVE_JOB_ID
    try:
        n, results_by_idx, done_so_far = len(tasks), [None] * len(tasks), 0
        rdkit_indices, themol_indices, external_indices = [], [], []
        for idx, t in enumerate(tasks): (rdkit_indices if t.get("source") == "rdkit" else (themol_indices if dft_reference.supports(t) else external_indices)).append(idx)
        def set_progress(cur_done, engine_name):
            with STATE_LOCK:
                if job := JOBS.get(job_id): job["completed"], job["engine"] = cur_done, engine_name
        def run_seq(indices, label, fn):
            nonlocal done_so_far
            set_progress(done_so_far, label)
            for pos in indices:
                if _cancelled(job_id): return False
                results_by_idx[pos] = fn(tasks[pos])
                done_so_far += 1
                set_progress(done_so_far, label)
            return True
        if rdkit_indices:
            set_progress(done_so_far, "RDKit 多核池")
            workers = int(cfg.get("rdkitWorkers") or (os.cpu_count() or 1))
            for pos, rec in zip(rdkit_indices, rdkit_worker.evaluate_batch([tasks[i] for i in rdkit_indices], workers=workers, progress_cb=lambda k: set_progress(done_so_far + k, f"RDKit ({workers} 核并行)"))):
                results_by_idx[pos] = rec
            done_so_far += len(rdkit_indices)
        if themol_indices and not run_seq(themol_indices, "字节 THEMol 电荷库", lambda t: _execute_themol_task(t, cfg)): return
        if external_indices:
            ext_script = (cfg.get("externalWorker") or "").strip()
            ext_exists, ext_tasks = bool(ext_script) and Path(ext_script).is_file(), [tasks[i] for i in external_indices]
            if ext_exists and (any(t.get("field") not in gaussian_worker.SUPPORTED_FIELDS for t in ext_tasks) or not gaussian_worker.find_gaussian(cfg.get("gaussianExe") or None)["available"]):
                set_progress(done_so_far, "外部计算插件")
                for pos, rec in zip(external_indices, _execute_external_script(ext_tasks, ext_script)): results_by_idx[pos] = rec
                done_so_far += len(external_indices)
                set_progress(done_so_far, "外部计算插件")
            elif not run_seq(external_indices, "Gaussian 量化计算", lambda t: (_execute_external_script([t], ext_script)[0] if t.get("field") not in gaussian_worker.SUPPORTED_FIELDS and ext_exists else gaussian_worker.evaluate_task(t, gaussian_exe=cfg.get("gaussianExe") or None, multiwfn_exe=cfg.get("multiwfnExe") or None, nproc=int(cfg.get("gaussianNproc") or 4), mem_gb=int(cfg.get("gaussianMemGB") or 8)))): return
        with STATE_LOCK: JOBS[job_id].update(completed=n, results=results_by_idx, state="done")
    except Exception as exc:
        with STATE_LOCK:
            if job_id in JOBS: JOBS[job_id].update(state="error", error=str(exc))
    finally:
        with STATE_LOCK:
            if ACTIVE_JOB_ID == job_id: ACTIVE_JOB_ID = None
            if len(JOBS) > 12:
                for old_id in [jid for jid, j in JOBS.items() if j["state"] in {"done", "error", "cancelled"} and jid != job_id][:-6]: JOBS.pop(old_id, None)

class WorkerHandler(BaseHTTPRequestHandler):
    server_version = "MolScreenWorker/1.0"
    def log_message(self, fmt, *args): pass
    def _send_json(self, code, payload):
        raw = json.dumps(payload, ensure_ascii=False, allow_nan=False).encode("utf-8")
        self.send_response(code)
        for k, v in (("Content-Type", "application/json; charset=utf-8"), ("Content-Length", str(len(raw))), ("Cache-Control", "no-store")): self.send_header(k, v)
        self.end_headers()
        self.wfile.write(raw)
    def _authorized(self):
        got = self.headers.get("X-Worker-Token", "") or (self.headers.get("Authorization", "")[7:] if self.headers.get("Authorization", "").startswith("Bearer ") else "")
        return bool(got) and hmac.compare_digest(got, self.server.worker_cfg["token"])
    def _read_json(self):
        if not 0 < (length := int(self.headers.get("Content-Length") or 0)) <= 128 * 1024 * 1024: raise ValueError("Invalid payload length")
        return json.loads(self.rfile.read(length).decode("utf-8"))
    def do_GET(self):
        if not self._authorized(): return self._send_json(401, {"error": "Worker 访问密钥 (Token) 不匹配"})
        parsed = urlparse(self.path)
        if parsed.path == "/api/worker/status": return self._send_json(200, capabilities_snapshot(self.server.worker_cfg))
        if parsed.path == "/api/worker/job":
            with STATE_LOCK:
                if not (job := JOBS.get((parse_qs(parsed.query).get("id") or [""])[0])): return self._send_json(404, {"error": "计算批次不存在"})
                resp = _job_summary(job, full=True)
            return self._send_json(200, resp)
        return self._send_json(404, {"error": "未知接口"})
    def do_POST(self):
        global ACTIVE_JOB_ID
        if not self._authorized(): return self._send_json(401, {"error": "Worker 访问密钥 (Token) 不匹配"})
        path = urlparse(self.path).path
        try:
            if path == "/api/worker/config":
                self.server.worker_cfg = save_worker_config(self.server.worker_cfg, self._read_json(), persist=getattr(self.server, "persist_cfg", True))
                return self._send_json(200, capabilities_snapshot(self.server.worker_cfg))
            if path == "/api/worker/cancel":
                with STATE_LOCK:
                    if ACTIVE_JOB_ID and ACTIVE_JOB_ID in JOBS:
                        JOBS[ACTIVE_JOB_ID]["cancel"].set()
                        return self._send_json(200, {"cancelled": ACTIVE_JOB_ID})
                return self._send_json(200, {"cancelled": None})
            if path == "/api/worker/execute":
                body = self._read_json()
                if not isinstance(tasks := body.get("tasks") or [], list) or not tasks: return self._send_json(400, {"error": "任务列表为空"})
                with STATE_LOCK:
                    if ACTIVE_JOB_ID and JOBS.get(ACTIVE_JOB_ID, {}).get("state") == "running": return self._send_json(409, {"error": "算力节点当前正在执行另一批任务，请稍候"})
                    job_id = uuid.uuid4().hex
                    JOBS[job_id] = {"jobId": job_id, "project": body.get("project", ""), "state": "running", "total": len(tasks),
                                    "completed": 0, "engine": "准备中", "startedMono": time.monotonic(), "cancel": threading.Event(), "results": None, "error": None}
                    ACTIVE_JOB_ID = job_id
                cfg_copy = {**self.server.worker_cfg, **({k: v for k, v in body["options"].items() if v not in (None, "")} if isinstance(body.get("options"), dict) else {})}
                threading.Thread(target=_run_job, args=(job_id, tasks, cfg_copy), daemon=True).start()
                return self._send_json(200, {"jobId": job_id, "total": len(tasks)})
            return self._send_json(404, {"error": "未知接口"})
        except Exception as exc: return self._send_json(400, {"error": str(exc)})

def main():
    parser = argparse.ArgumentParser(description="MolScreen 台式机主力算力守护节点")
    for name, kw in (("--host", dict(default="0.0.0.0")), ("--port", dict(type=int, default=None)), ("--token", dict(default=None))): parser.add_argument(name, **kw)
    args = parser.parse_args()
    cfg = load_worker_config(port_override=args.port, token_override=args.token)
    snap, port = capabilities_snapshot(cfg), int(cfg["port"])
    eng, m, g = snap["engines"], snap["engines"]["multiwfn"], snap["engines"]["gaussian"]
    print("\n".join([
        "=" * 66, "  MolScreen · 台式机远程主力算力节点 (Worker Node) 已启动", "=" * 66,
        f"  主机名 / 系统 : {snap['hostname']} ({snap['os']})", f"  CPU 逻辑核心  : {snap['cpuCores']} 核 (RDKit 并行进程: {eng['rdkit']['workers']})",
        f"  字节 THEMol 库: 已缓存 {eng['themol']['referenceCount']:,} 条氧电荷索引", f"  Multiwfn      : {m['exe'] if m['available'] else '未检测到'}",
        f"  QC Vault      : 已缓存 {eng['qcVault']['moleculeCount']:,} 个分子",
        f"  Gaussian 引擎 : {'已就绪 -> ' + g['exe'] if g['available'] else '未自动检出 (可在配置中指定 g16 / g09 可执行文件路径)'}",
        "-" * 66, "  请在本地调度电脑的「远程算力节点配置」中填入以下任一可达地址与密钥：",
        *(f"    节点地址 : http://{ip}:{port}{' (Tailscale 跨网段)' if ip.startswith('100.') else ' (局域网)'}" for ip in local_ipv4_addresses()),
        f"    本机测试 : http://127.0.0.1:{port}", f"    访问密钥 : {cfg['token']}", "=" * 66,
    ]), flush=True)
    with ThreadingHTTPServer((args.host, port), WorkerHandler) as httpd:
        httpd.worker_cfg = cfg
        httpd.serve_forever()

if __name__ == "__main__": main()
