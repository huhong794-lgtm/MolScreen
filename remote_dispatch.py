"""Local CPU compute queue and personal SSH / Slurm / PBS cluster dispatch."""
from collections import deque
from contextlib import closing
from contextvars import copy_context
from functools import partial
import hashlib, io, json, os, platform, re, shlex, shutil, socket, subprocess, tarfile, tempfile, threading, time, uuid
from pathlib import Path
import agent, dft_archive, dft_reference, fullsources, gaussian_worker, qc_vault, shared_dft, task_control, worker_node

BASE = Path(__file__).resolve().parent
DISPATCH_LOCK = threading.Lock()
DISPATCH_JOBS = {}
LIMIT = max(1, int(os.environ.get("MOLSCREEN_CPU_LIMIT") or (os.cpu_count() or 4)))
SSH_CONCURRENCY = 2
CPU_JOB = None
KEY_LOCK = threading.Lock()
DESKTOP = threading.Condition()
QUEUE = deque()
SETTINGS_LOCK = threading.RLock()
BUSY = ("running", "stopping", "cancel_failed")
CANCEL_LABELS = {
    "stopping": "正在取消，等待计算端确认",
    "cancelled": "任务已取消，已完成的结果已保留",
    "cancel_failed": "未确认远端作业已停止，请重试取消或在超算端核对",
}
_DEFAULT_CFG = dict(
    activeTarget="desktop", sshHost="", sshUser="", sshPort=22, sshMode="slurm",
    sshRemoteDir="~/molscreen-jobs", sshPython="python3", sshSchedulerArgs="",
    sshMultiwfnExe="", sshExternalWorker="", batchSize=10, autoAdvance=False,
    gaussianNproc=56, gaussianMemGB=160,
)
_SSH_STR_FIELDS = ("sshHost", "sshUser", "sshMode", "sshRemoteDir", "sshPython", "sshSchedulerArgs", "sshExternalWorker", "sshMultiwfnExe")
_SSH_INT_LIMITS = (("sshPort", 65535), ("gaussianNproc", 1024), ("gaussianMemGB", 8192), ("batchSize", 10000))
_BUNDLE_FILES = ("hpc_batch.py", "rdkit_worker.py", "dft_reference.py", "themol_worker.py", "gaussian_worker.py", "qc_vault.py", "dft_archive.py", "quantum_plus.py", "catalog.py", "materials8.py", "auto9.py")
_TAG_RE = re.compile(r"ms-[a-f0-9]{20}")
_ROUTE_RE = re.compile(r"(?:#[pnt]? +)?[A-Za-z0-9+-]{1,32}/[A-Za-z0-9+*(),-]{1,48}(?: +(?:opt|freq|sp|nosymm|empiricaldispersion=(?:gd3bj|gd3)|scf=(?:tight|xqc)|int=ultrafine))*", re.I | re.ASCII)


def _ssh_profile(cfg):
    return hashlib.sha256(
        json.dumps([cfg.get("sshHost", ""), cfg.get("sshUser", ""), int(cfg.get("sshPort") or 22), cfg.get("sshMode", "direct"), cfg.get("sshRemoteDir", "")], separators=(",", ":")).encode()
    ).hexdigest()[:16]


def apply_cpu_limit():
    """Optionally constrain CPU count if MOLSCREEN_CPU_LIMIT is set."""
    global LIMIT
    env_lim = os.environ.get("MOLSCREEN_CPU_LIMIT")
    if env_lim and env_lim.isdigit():
        LIMIT = max(1, min(int(env_lim), os.cpu_count() or int(env_lim)))


def cpu_quota():
    return None


def _settings_file(folder):
    return Path(folder) / ".compute.json"


def _key(folder):
    return Path(folder).parent / "hpc_ed25519"


def public_settings(cfg):
    return {k: v for k, v in cfg.items() if not k.startswith("_")}


def _atomic_json(path, data):
    temp = path.with_suffix("." + uuid.uuid4().hex)
    temp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf8")
    temp.replace(path)


def _run_ssh_tool(*args, **kwargs):
    if os.name == "nt":
        kwargs["creationflags"] = kwargs.get("creationflags", 0) | subprocess.CREATE_NO_WINDOW
    return subprocess.run(*args, **kwargs)


def _ssh(cfg, cmd, *, timeout=20.0, text=True, data=None, stdout=None, stderr=None):
    kw = dict(
        timeout=timeout,
        **({"stdin": subprocess.DEVNULL} if data is None else {"input": data}),
        **({"capture_output": True, **({"text": True, "encoding": "utf-8", "errors": "replace"} if text else {})} if stdout is None and stderr is None else {"stdout": stdout, "stderr": stderr}),
    )
    return _run_ssh_tool([*_ssh_base_cmd(cfg), cmd], **kw)


def _spawn(fn, *args, copy_ctx=True):
    th = threading.Thread(target=copy_context().run if copy_ctx else fn, args=(fn, *args) if copy_ctx else args, daemon=True)
    th.start()
    return th


def public_key(folder, create=False):
    key, pub = _key(folder), _key(folder).with_suffix(".pub")
    with KEY_LOCK:
        if create and not key.exists():
            exe = shutil.which("ssh-keygen") or str(Path(_ssh_exe()).with_name("ssh-keygen.exe" if os.name == "nt" else "ssh-keygen"))
            if _run_ssh_tool([exe, "-q", "-t", "ed25519", "-f", str(key), "-N", "", "-C", "MolScreen"],
                             stdin=subprocess.DEVNULL, capture_output=True, timeout=10).returncode:
                raise ValueError("无法生成 SSH 密钥，请确认已安装 OpenSSH 客户端")
        return pub.read_text(encoding="ascii").strip() if pub.is_file() else ""


def grant_status(folder):
    return dict(granted=False, ready=False, selected=False)


def _personal(folder):
    cfg = dict(_DEFAULT_CFG)
    if (path := _settings_file(folder)).is_file():
        saved = json.loads(path.read_text(encoding="utf8"))
        cfg.update({k: saved[k] for k in cfg if k in saved})
    if cfg["activeTarget"] not in ("desktop", "ssh"):
        cfg["activeTarget"] = "desktop"
    return {**cfg, "autoAdvance": False, "_folder": str(folder)}


def load_node_settings(folder):
    with SETTINGS_LOCK:
        return _personal(folder)


def _resolve(cfg):
    host = (cfg.get("sshHost") or "").strip()
    if not host or len(host) > 253 or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.:-]*", host):
        raise ValueError("请填写超算的 IPv4/IPv6 或域名")
    if not re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63}", cfg.get("sshUser") or ""):
        raise ValueError("请填写超算用户名")
    try:
        info = socket.getaddrinfo(host, None, socket.AF_UNSPEC, socket.SOCK_STREAM)
    except OSError:
        raise ValueError("无法解析超算主机名")
    if not info:
        raise ValueError("无法解析超算主机名")
    return host


def save_node_settings(folder, payload):
    if not isinstance(payload, dict) or payload.get("activeTarget") not in ("desktop", "ssh"):
        raise ValueError("请选择本机计算或自有超算 SSH")
    cfg = {**load_node_settings(folder), "activeTarget": payload["activeTarget"]}
    if cfg["activeTarget"] == "ssh":
        for name in _SSH_STR_FIELDS:
            if name in payload:
                val = str(payload[name]).strip()
                if len(val) > 512 or any(ord(c) < 32 for c in val):
                    raise ValueError("SSH 配置格式不正确")
                cfg[name] = val
        for name, hi in _SSH_INT_LIMITS:
            if name in payload:
                if not 1 <= (val := int(payload[name])) <= hi:
                    raise ValueError(f"{name} 应在 1 到 {hi} 之间")
                cfg[name] = val
        cfg["autoAdvance"] = False
        if cfg["sshMode"] not in ("direct", "slurm", "pbs"):
            raise ValueError("请选择超算调度模式")
        _safe_remote_dir(cfg["sshRemoteDir"])
        _build_ssh_bundle([], cfg)
        if not public_key(folder):
            raise ValueError("请先生成 SSH 公钥并添加到目标主机 authorized_keys")
    status = probe_worker(folder, cfg=cfg)
    if status["connected"] and not payload.get("testOnly"):
        with SETTINGS_LOCK:
            _atomic_json(_settings_file(folder), public_settings(cfg))
    return status


def _ssh_base_cmd(cfg):
    key = _key(cfg["_folder"])
    if not key.is_file():
        raise ValueError("请先生成 SSH 公钥")
    host = _resolve(cfg)
    opts = (
        "BatchMode=yes", "ConnectTimeout=6", "IdentitiesOnly=yes", "IdentityAgent=none", "ForwardAgent=no",
        "ClearAllForwardings=yes", "StrictHostKeyChecking=accept-new", "GlobalKnownHostsFile=none",
        "UserKnownHostsFile=" + key.with_name("hpc_known_hosts").as_posix(),
        f"HostKeyAlias={cfg['sshHost'].lower()}-{cfg['sshPort']}",
    )
    return [_ssh_exe(), "-T", "-F", "none", *[x for o in opts for x in ("-o", o)], "-i", str(key), "-p", str(cfg["sshPort"]), "-l", cfg["sshUser"], host]


def probe_worker(folder, project_path=None, cfg=None):
    cfg, g = cfg or load_node_settings(folder), gaussian_worker.find_gaussian()
    desktop = dict(
        configured=True, connected=True, error="",
        remote=dict(
            hostname="Local Machine", os=platform.system(), cpuCores=LIMIT, cpuRate=None,
            freeGB=round(shutil.disk_usage(folder).free / 1e9, 1),
            engines=dict(
                rdkit=dict(available=True, workers=min(LIMIT, 8)),
                gaussian=dict(available=g["available"], version=g["version"]),
                multiwfn=dict(available=gaussian_worker.find_multiwfn()["available"]),
            ),
        ),
    )
    ssh = probe_ssh(cfg) if cfg["activeTarget"] == "ssh" else dict(configured=bool(cfg["sshHost"]), connected=False, remote=None, error="")
    shared = grant_status(folder)
    return dict(
        **{"desktop": desktop, "ssh": ssh}[cfg["activeTarget"]],
        activeTarget=cfg["activeTarget"],
        desktop=desktop, ssh=ssh, shared=shared,
        settings=public_settings(cfg),
        dispatch=dispatch_status(project_path) if project_path else None,
    )


def _ssh_exe():
    if found := shutil.which("ssh"):
        return found
    if os.name == "nt" and (win_ssh := Path(r"C:\Windows\System32\OpenSSH\ssh.exe")).is_file():
        return str(win_ssh)
    raise ValueError("本机未检测到 OpenSSH 客户端 (ssh)")


def _safe_remote_dir(raw_dir):
    d = (raw_dir or "~/molscreen-jobs").strip()
    if d.startswith("-") or not re.fullmatch(r"[~\w./-]+", d):
        raise ValueError("远端工作目录路径仅支持字母、数字、~、/、_、-、.")
    return "$HOME/" + d[2:] if d.startswith("~/") else ("$HOME" if d == "~" else shlex.quote(d))


def probe_ssh(cfg):
    if not (host := (cfg.get("sshHost") or "").strip()):
        return {"configured": False, "connected": False, "remote": None, "error": ""}
    try:
        proc = _ssh(cfg, "hostname; uname -sr; (nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 1); df -Pk . 2>/dev/null | tail -1 | awk '{print int($4/1048576)}'; command -v sbatch >/dev/null 2>&1 && echo slurm || true; command -v qsub >/dev/null 2>&1 && echo pbs || true", timeout=20.0)
        if proc.returncode != 0:
            raise ValueError(((proc.stderr or proc.stdout or "SSH 免密认证失败").strip().splitlines()[-1])[:160])
        lines = [ln.strip() for ln in proc.stdout.splitlines() if ln.strip()]
        return {
            "configured": True, "connected": True, "error": "",
            "remote": {
                "app": "MolScreen-SSH",
                "hostname": lines[0] if lines else host,
                "os": lines[1] if len(lines) > 1 else "Linux",
                "cpuCores": int(lines[2]) if len(lines) > 2 and lines[2].isdigit() else 1,
                "freeGB": float(lines[3]) if len(lines) > 3 and lines[3].isdigit() else 0.0,
                "mode": cfg.get("sshMode", "direct"),
                "schedulers": [x for x in lines[4:] if x in {"slurm", "pbs"}],
            },
        }
    except subprocess.TimeoutExpired:
        return dict(configured=True, connected=False, remote=None, error="连接超时，请稍后重试")
    except Exception as exc:
        return {"configured": True, "connected": False, "remote": None, "error": str(exc)}


def _fetch_pending_batch(project_path, selected_stage, limit, exclude_ids=None):
    skip = set(exclude_ids) if exclude_ids else set()
    with closing(agent.connect(project_path)) as db:
        rules = agent.get_rules(db)
        rows = db.execute(
            "SELECT t.id, m.id, m.smiles, t.stage, m.attrs FROM task t CROSS JOIN mol m ON m.id=t.mol WHERE t.receipt IS NULL AND t.stage=? AND m.stage=t.stage AND m.state='waiting' ORDER BY t.rowid LIMIT ?",
            (selected_stage, limit + len(skip) if skip else limit),
        ).fetchall()
        batch = [
            dict(
                version=1, task_id=tid, molecule_id=mid, smiles=smiles, stage=stage,
                source=rules[stage]["source"], field=rules[stage]["field"], unit=rules[stage]["unit"],
                params=rules[stage].get("params", {}),
                **({"reference": ref} if (ref := dft_reference.file_reference(json.loads(attrs))) else {}),
            )
            for tid, mid, smiles, stage, attrs in rows
            if not (skip and tid in skip)
        ][:limit]
        return batch, db.execute("SELECT count(*) FROM task WHERE receipt IS NULL AND stage=?", (selected_stage,)).fetchone()[0]


def dispatch_status(project_path):
    if not project_path:
        return None
    key = Path(project_path).resolve()
    with DISPATCH_LOCK:
        if not (st := _restore(key)):
            return None
        res = {k: v for k, v in st.items() if k != "stop" and not k.startswith("_")}
        if lbl := CANCEL_LABELS.get(st["state"]):
            res.update(engine=lbl, note="", error="")
        return res


def _job(key, target, state="running"):
    return dict(state=state, target=target, batchesDone=0, dispatchedDone=0, batchTotal=0, batchCompleted=0, remainingWaiting=0, rate=0.0, engine="等待分子库筛选", note="", error="", stop=threading.Event(), runId=uuid.uuid4().hex, stage=None)


def _restore(key):
    if key not in DISPATCH_JOBS and (path := key.with_suffix(".dispatch.json")).is_file():
        rec = json.loads(path.read_text(encoding="utf8"))
        state = "cancelled" if rec["state"] == "cancelled" else "cancel_failed"
        st = {**_job(key, rec["target"], state), "stage": rec.get("stage"), **({"_remote": rec} if state == "cancel_failed" else {})}
        DISPATCH_JOBS[key] = st
    return DISPATCH_JOBS.get(key)


def _set_remotes(key, st, remotes, cfg):
    st["_remotes"], path = remotes, key.with_suffix(".dispatch.json")
    if not remotes:
        st["_remote"] = st["_cfg"] = None
        return path.unlink(missing_ok=True)
    jobs = list(remotes.values())
    st["_remote"] = dict(jobs[0], jobs=jobs)
    if cfg is not None:
        st["_cfg"] = cfg
    _atomic_json(path, st["_remote"])


def _remember(key, cfg, mode, tag, jobid=""):
    with DISPATCH_LOCK:
        st = DISPATCH_JOBS[key]
        info = dict(state="submitted", stage=st["stage"], target="ssh", owner=None, profile=_ssh_profile(cfg), root=cfg.get("sshRemoteDir"), mode=mode, tag=tag, jobid=jobid)
        _set_remotes(key, st, {**(st.get("_remotes") or {}), tag: info}, cfg)


def _forget(key, tag=None):
    with DISPATCH_LOCK:
        st = DISPATCH_JOBS[key]
        remotes = {} if tag is None else {k: v for k, v in (st.get("_remotes") or {}).items() if k != tag}
        _set_remotes(key, st, remotes, st.get("_cfg") if remotes else None)


def _cancel_single_remote(folder, info, cfg):
    if not cfg:
        cfg = _personal(folder)
    if _ssh_profile(cfg) != info["profile"]:
        raise ValueError("SSH 配置已变更")
    root, tag = _safe_remote_dir(info["root"]), info["tag"]
    if not _TAG_RE.fullmatch(tag):
        raise ValueError("作业标识不匹配")
    directory = f"{root}/{tag}"

    def remote(cmd):
        p = _ssh(cfg, cmd, timeout=20)
        if p.returncode or not p.stdout.strip():
            raise ValueError("未收到取消确认")
        return p.stdout.strip().splitlines()[-1]

    jid = info["jobid"] or remote(f"cat {directory}/.molscreen_id")
    if remote(task_control.cancel_command(info["mode"], tag, jid, directory)) != "STOPPED":
        raise ValueError("未收到取消确认")


def _cancel_remote(key, info, cfg):
    err = None
    for item in info.get("jobs") or [info]:
        try:
            _cancel_single_remote(key.parent, item, cfg)
        except Exception as exc:
            err = err or exc
    if err:
        raise err


def _finish_cancel(key, st):
    try:
        if st.get("_remote"):
            _cancel_remote(key, st["_remote"], st.get("_cfg"))
        while fullsources.scanning(key):
            time.sleep(0.1)
        _atomic_json(key.with_suffix(".dispatch.json"), dict(state="cancelled", target=st["target"], stage=st["stage"]))
        _update(key, state="cancelled", error="", note="", _remote=None, _remotes={}, _cfg=None)
    except Exception:
        _update(key, state="cancel_failed", error="", note="")


def stop_dispatch(folder, project_path, run_id=None):
    key = Path(project_path).resolve()
    with DISPATCH_LOCK:
        st = _restore(key)
        if run_id and (not st or st["runId"] != run_id):
            raise ValueError("任务已变化，请刷新后重试")
        if st and st["state"] == "stopping":
            return
        scanning, active = fullsources.request_stop(key), bool(st and st["state"] == "running")
        if not active and not (st and st.get("_remote")):
            if not scanning:
                return
            st = DISPATCH_JOBS[key] = _job(key, "desktop")
        st["stop"].set()
        st.update(state="stopping", **({} if active else {"_retrying": True}))
        if not active:
            _spawn(_finish_cancel, key, st, copy_ctx=False)
    with DESKTOP:
        DESKTOP.notify_all()


def validate_desktop(rules):
    for rule in rules:
        if rule["source"] != "external" or dft_reference.supports(rule):
            continue
        if rule["field"] not in gaussian_worker.SUPPORTED_FIELDS:
            raise ValueError("本机引擎不支持这个自定义指标，请在算力页接入自有超算")
        route = (rule.get("params") or {}).get("protocol") or qc_vault.DEFAULT_PROTOCOL
        if route != "DEMO_UNCONFIGURED" and (not isinstance(route, str) or not _ROUTE_RE.fullmatch(route)):
            raise ValueError("本机支持常规泛函/基组和预设协议，其他协议请使用自有超算")


def require_ssh(cfg):
    if cfg["activeTarget"] != "ssh" or not cfg["sshHost"] or not public_key(cfg["_folder"]):
        raise ValueError("请先在算力页面接入自己的超算并启用 SSH")


def _require_idle(key):
    if (cur := _restore(key)) and cur["state"] in BUSY:
        raise ValueError("已有任务正在处理，请等待本轮结束或确认取消")


def prepare_project(project, retry):
    key = Path(project).resolve()
    with DISPATCH_LOCK:
        _require_idle(key)
        if fullsources.scanning(key):
            raise ValueError("请等待分子库读取结束")
        (agent.retry if retry else fullsources.start)(key)
        DISPATCH_JOBS.pop(key, None)
        key.with_suffix(".dispatch.json").unlink(missing_ok=True)


def start_dispatch(folder, project_path, stage, target):
    key, cfg = Path(project_path).resolve(), load_node_settings(folder)
    if target not in ("desktop", "ssh") or cfg["activeTarget"] != target:
        raise ValueError("算力选择已变化，请刷新并重新确认计算资源")
    if target == "ssh":
        require_ssh(cfg)
    with closing(agent.connect(key)) as db:
        if (ing := fullsources.status(db)) and ing["state"] != "complete":
            raise ValueError("请先完成分子库读取，再开始计算")
        rules = agent.get_rules(db)
        if type(stage) is not int or not 0 <= stage < len(rules) or rules[stage]["source"] != "external":
            raise ValueError("请选择一个待计算的指标")
        if target == "desktop":
            validate_desktop([rules[stage]])
        db.execute("CREATE INDEX IF NOT EXISTS pending_by_stage ON task(stage) WHERE receipt IS NULL")
        with DISPATCH_LOCK:
            _require_idle(key)
            if db.execute("SELECT min(stage) FROM mol WHERE state='waiting'").fetchone()[0] != stage:
                raise ValueError("待算轮次已变化，请刷新后从第一个待算指标开始")
            key.with_suffix(".dispatch.json").unlink(missing_ok=True)
            st = DISPATCH_JOBS[key] = {**_job(key, target), "stage": stage, "engine": "本轮排队中"}
    _spawn(_run, Path(folder), key, st["stop"], target, cfg)


def _update(key, **values):
    with DISPATCH_LOCK:
        st = DISPATCH_JOBS[key]
        if st["state"] == "stopping" and values.get("state") not in ("cancelled", "cancel_failed"):
            values.pop("state", None)
        st.update(values)


def _run(folder, key, stop, target, cfg):
    st, token = DISPATCH_JOBS[key], gaussian_worker._tool_runner.set(partial(task_control.run_tool, stop))
    try:
        stage, done = st["stage"], 0
        if target == "ssh":
            return _dispatch_ssh_loop(folder, key, stop, cfg, stage)
        while not stop.is_set():
            batch, waiting = _fetch_pending_batch(key, stage, 1)
            if not batch:
                return _update(key, state="complete", remainingWaiting=0, engine="本轮本机任务已结束", note=f"已收回 {done:,} 条回执")
            task = batch[0]
            _update(key, batchTotal=waiting + done, batchCompleted=done, remainingWaiting=waiting, engine="本机排队中", _displayTask=None)
            with DESKTOP:
                QUEUE.append(key)
                DESKTOP.wait_for(lambda: stop.is_set() or QUEUE[0] == key)
            try:
                if stop.is_set():
                    break
                _update(key, _displayTask=task["task_id"], engine=f"本机计算 · 第 {task['stage']+1} 轮 · {task['field']}")
                if dft_reference.supports(task):
                    result = worker_node._execute_themol_task(task, {})
                else:
                    vault = folder.parent / "gaussian.sqlite3"
                    with dft_archive.capture(folder.parent / "archives", task["task_id"], shared_dft.keep(folder.parent)) as archive:
                        result = gaussian_worker.evaluate_task({**task, "molecule_id": task["task_id"]}, nproc=LIMIT, mem_gb=8, vault_db=vault)
                    if archive.get("size") and result.get("status") == "ok":
                        __import__("quantum_plus").remember(vault, task)
                    result = {**result, "molecule_id": task["molecule_id"], **({"archiveFailed": True} if archive.get("error") else {})}
                if stop.is_set() and result.get("status") != "ok":
                    break
                with closing(agent.connect(key)) as db, db:
                    db.execute("BEGIN IMMEDIATE")
                    agent.apply_result(db, agent.get_rules(db), result)
                shared_dft.publish(folder.parent, task, result)
                done += 1
                _update(key, _displayTask=None, batchesDone=done, dispatchedDone=done, batchCompleted=done)
            finally:
                with DESKTOP:
                    QUEUE.remove(key)
                    DESKTOP.notify_all()
    except Exception as exc:
        with DISPATCH_LOCK:
            if not stop.is_set():
                st.update(state="cancel_failed") if st.get("_remote") else st.update(state="error", error=str(exc)[:300])
    finally:
        gaussian_worker._tool_runner.reset(token)
        with DISPATCH_LOCK:
            cancelled = stop.is_set() and not st.get("_retrying")
        if cancelled:
            _finish_cancel(key, st)


def _build_ssh_bundle(batch, cfg):
    mode, py = cfg.get("sshMode", "direct"), (cfg.get("sshPython") or "python3").strip()
    sched_args, multiwfn, ext_worker = ((cfg.get(k) or "").strip() for k in ("sshSchedulerArgs", "sshMultiwfnExe", "sshExternalWorker"))
    if not re.fullmatch(r"[\w./+-]+", py):
        raise ValueError("远端 Python 路径包含非法字符")
    if any(ch in sched_args for ch in "\n\r;`$|&"):
        raise ValueError("调度器附加参数包含非法字符")
    if any(ch in multiwfn for ch in "\0\n\r"):
        raise ValueError("远端 Multiwfn 路径包含非法字符")
    ext_export = (
        f"export MOLSCREEN_EXTERNAL_WORKER={shlex.quote(ext_worker)}\n"
        if ext_worker
        else 'export MOLSCREEN_EXTERNAL_WORKER="${MOLSCREEN_EXTERNAL_WORKER:-$(pwd)/gaussian_worker.py}"\n'
    )
    hdr = {
        "slurm": "#!/bin/sh\n#SBATCH --job-name=MolScreen\n" + (f"#SBATCH {sched_args}\n" if sched_args else "") + 'set -eu\ncd "${SLURM_SUBMIT_DIR:?}"\n',
        "pbs": "#!/bin/sh\n#PBS -N MolScreen\n" + (f"#PBS {sched_args}\n" if sched_args else "") + 'set -eu\ncd "${PBS_O_WORKDIR:?}"\n',
    }.get(mode, "#!/bin/sh\nset -eu\n")
    mw = f"export MOLSCREEN_MULTIWFN_EXE={shlex.quote(multiwfn)}\n" if multiwfn else ""
    submit_sh = (
        f"{hdr}trap 'touch .molscreen_failed' EXIT\nexport MOLSCREEN_ARCHIVE=\"$(pwd)/archives\"\n"
        f"export MOLSCREEN_KEEP_CHECKPOINTS={int(bool(cfg.get('_keepFiles')))}\n{ext_export}{mw}"
        f"export MOLSCREEN_GAUSSIAN_NPROC={int(cfg.get('gaussianNproc') or 56)}\nexport MOLSCREEN_GAUSSIAN_MEM_GB={int(cfg.get('gaussianMemGB') or 160)}\n"
        f'"{py}" hpc_batch.py\ntouch .molscreen_done\ntrap - EXIT\n'
    )
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for name, data, perm in (("tasks.jsonl", "".join(json.dumps(t, ensure_ascii=False, allow_nan=False) + "\n" for t in batch).encode("utf-8"), None), ("submit.sh", submit_sh.encode("utf-8"), 0o755)):
            info = tarfile.TarInfo(name)
            info.size, info.mode = len(data), (perm if perm is not None else info.mode)
            tar.addfile(info, io.BytesIO(data))
        for fname in _BUNDLE_FILES:
            tar.add(BASE / fname, arcname=fname)
    return buf.getvalue()


def _submit_cmd(mode, job_tag):
    return (
        f"sbatch --parsable --job-name={job_tag} submit.sh"
        if mode == "slurm"
        else f"qsub -N {job_tag[:15]} submit.sh"
        if mode == "pbs"
        else "command -v setsid >/dev/null && (nohup setsid sh ./submit.sh > run.log 2>&1 < /dev/null & echo $!)"
    )


def _dispatch_ssh_loop(folder, project_path, stop_ev, cfg, stage):
    cfg, mode = dict(cfg, _keepFiles=shared_dft.keep(folder.parent)), cfg.get("sshMode", "direct")
    concurrency, state_lock, collect_lock = (SSH_CONCURRENCY if mode in ("slurm", "pbs") else 1), threading.Lock(), threading.Lock()
    done_cond, in_flight_ids, active_slots, worker_threads, errors = threading.Condition(state_lock), set(), {}, [], []

    def _refresh_engine():
        with state_lock:
            slots = list(active_slots.values())
        with DISPATCH_LOCK:
            st = DISPATCH_JOBS[project_path]
            st["batchTotal"] = sum(s["count"] for s in slots)
            if not slots:
                return
            prefix, ids = ("Slurm" if mode == "slurm" else "PBS"), [s["jobid"] for s in slots if s.get("jobid")]
            st["engine"] = (
                "SSH 直连运行中"
                if mode == "direct"
                else f"{prefix} 作业 {', '.join(ids)}（并发 {len(ids)} 队列）"
                if len(ids) > 1
                else f"{prefix} 作业 {ids[0]}"
                if ids
                else f"{prefix} 提交中（{len(slots)} 队列）"
            )

    def _start_receiver(batch, job_tag, remote_id, remote_job_dir):
        tids = [t["task_id"] for t in batch]
        with state_lock:
            active_slots[job_tag] = {"jobid": remote_id, "count": len(batch), "task_ids": tids}
        _refresh_engine()

        def worker():
            try:
                _receive_batch(folder, project_path, stop_ev, cfg, batch, job_tag, remote_id, remote_job_dir, collect_lock=collect_lock, on_progress=_refresh_engine)
            except Exception as exc:
                with state_lock:
                    if not stop_ev.is_set():
                        errors.append(exc)
            finally:
                with state_lock:
                    active_slots.pop(job_tag, None)
                    in_flight_ids.difference_update(tids)
                    done_cond.notify_all()
                _refresh_engine()

        worker_threads.append(_spawn(worker))

    try:
        while not stop_ev.is_set():
            with state_lock:
                while len(active_slots) >= concurrency and not stop_ev.is_set() and not errors:
                    done_cond.wait(timeout=1.0)
                if stop_ev.is_set() or errors:
                    break
                exclude_snapshot = set(in_flight_ids)
            batch, total_waiting = _fetch_pending_batch(project_path, stage, int(cfg.get("batchSize") or 10), exclude_ids=exclude_snapshot)
            if not batch:
                with state_lock:
                    if not active_slots:
                        break
                    done_cond.wait(timeout=1.0)
                continue
            job_tag, tids = "ms-" + uuid.uuid4().hex[:20], [t["task_id"] for t in batch]
            remote_job_dir = f"{_safe_remote_dir(cfg.get('sshRemoteDir'))}/{job_tag}"
            with state_lock:
                in_flight_ids.update(tids)
                display_ids, active_total = tuple(list(in_flight_ids)[:12]), sum(s["count"] for s in active_slots.values()) + len(batch)
            with DISPATCH_LOCK:
                DISPATCH_JOBS[project_path].update(remainingWaiting=total_waiting, _displayBatch=display_ids, batchTotal=active_total, engine=f"SSH 上传第 {batch[0]['stage'] + 1} 轮任务包 ({len(batch):,} 条)…")
            submitted_ok = False
            try:
                tar_payload = _build_ssh_bundle(batch, cfg)
                ssh_cmd = _ssh_base_cmd(cfg)
                if stop_ev.is_set():
                    break
                _remember(project_path, cfg, mode, job_tag)
                launch = f"umask 077 && mkdir -p {remote_job_dir} && cd {remote_job_dir} && tar -xzf - && ({_submit_cmd(mode, job_tag)}) > .molscreen_id || {{ echo MOLSCREEN_REJECTED >&2; exit 42; }}; cat .molscreen_id"
                sub = _run_ssh_tool([*ssh_cmd, launch], input=tar_payload, capture_output=True, timeout=60.0)
                if sub.returncode != 0:
                    err_txt = sub.stderr.decode("utf-8", errors="replace").strip()
                    if sub.returncode == 42 and "MOLSCREEN_REJECTED" in err_txt:
                        _forget(project_path, tag=job_tag)
                    raise ValueError(f"SSH 投递失败：{err_txt[:180]}")
                remote_id = task_control.valid_id(mode, sub.stdout.decode("utf-8", errors="replace").strip().splitlines()[-1] if sub.stdout else "")
                _remember(project_path, cfg, mode, job_tag, remote_id)
                _start_receiver(batch, job_tag, remote_id, remote_job_dir)
                submitted_ok = True
            finally:
                if not submitted_ok:
                    with state_lock:
                        in_flight_ids.difference_update(tids)
        for th in worker_threads:
            th.join(timeout=30 if stop_ev.is_set() else None)
        if errors and not stop_ev.is_set():
            raise errors[0]
        if not stop_ev.is_set():
            with DISPATCH_LOCK:
                st = DISPATCH_JOBS[project_path]
                st.update(state="complete", remainingWaiting=0, batchCompleted=st["batchTotal"], engine="本轮超算任务已结束", note=f"累计回收 {st['dispatchedDone']:,} 条结果")
    finally:
        for th in worker_threads:
            th.join(timeout=5)


def _receive_batch(folder, project_path, stop_ev, cfg, batch, job_tag, remote_id, remote_job_dir, collect_lock=None, on_progress=None):
    mode, t0 = cfg.get("sshMode", "direct"), time.monotonic()
    check_cmd = f"cd {remote_job_dir} && if [ -f results.jsonl ]; then echo READY; wc -l < results.jsonl; elif [ -f .molscreen_failed ]; then echo FAILED; elif [ -f run.log ]; then echo RUNNING; tail -n 1 run.log; else echo QUEUED; fi"
    while not stop_ev.is_set() and not stop_ev.wait(2.0):
        chk = _ssh(cfg, check_cmd, timeout=15.0)
        if stop_ev.is_set():
            break
        word = next((ln.strip() for ln in chk.stdout.splitlines() if ln.strip()), "QUEUED")
        if word == "FAILED" and not chk.returncode:
            _forget(project_path, tag=job_tag)
        if chk.returncode or word == "FAILED":
            raise ValueError(f"超算任务异常或连接中断，请核查远端目录 {job_tag}")
        if word == "READY":
            fetch_proc = _ssh(cfg, f"cat {remote_job_dir}/results.jsonl", timeout=60.0, text=False)
            if fetch_proc.returncode != 0:
                raise ValueError("无法拉回 SSH 远端 results.jsonl")
            rows = [json.loads(line) for line in fetch_proc.stdout.splitlines() if line.strip()]
            if sorted(r["task_id"] for r in rows) != sorted(t["task_id"] for t in batch):
                raise ValueError("SSH 回执与本批任务不匹配，请核查远端作业")
            for row in rows:
                if info := row.pop("archive", None):
                    tid = row["task_id"]
                    fetch = lambda out, _t=tid: _ssh(cfg, f"head -c {dft_archive.limit+1} {remote_job_dir}/archives/{_t}.zip", timeout=300, stdout=out, stderr=subprocess.DEVNULL).returncode
                    if not dft_archive.receive(folder.parent / "archives", tid, info, fetch):
                        row["archiveFailed"] = True
            with (collect_lock if collect_lock is not None else threading.Lock()):
                with tempfile.TemporaryDirectory(dir=folder) as td:
                    (rec_path := Path(td) / "results.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf8")
                    agent.collect(project_path, rec_path)
            _forget(project_path, tag=job_tag)
            with DISPATCH_LOCK:
                st = DISPATCH_JOBS[project_path]
                done = st["dispatchedDone"] + len(batch)
                st.update(batchesDone=st["batchesDone"] + 1, dispatchedDone=done, batchCompleted=done, remainingWaiting=max(0, st["remainingWaiting"] - len(batch)), rate=round(len(batch) / max(0.2, time.monotonic() - t0), 1))
            break
        if on_progress is not None:
            on_progress()
        else:
            with DISPATCH_LOCK:
                DISPATCH_JOBS[project_path]["engine"] = {"direct": "SSH 直连运行中", "slurm": f"Slurm 作业 {remote_id}", "pbs": f"PBS 作业 {remote_id}"}[mode]
