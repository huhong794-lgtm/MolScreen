"""Full releases. All iterators read to EOF; row counts are never sampling limits."""
import csv, gzip, hashlib, io, json, math, os, re, shutil, sqlite3, sys, tarfile, tempfile, threading, time, zipfile
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack, closing, contextmanager
from contextvars import copy_context
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import ProxyHandler, Request, build_opener, urlopen
import agent, dft_reference, native_core, property_methods as methods, rdkit_worker, solquest

csv.field_size_limit(64 * 1024 * 1024)
ZINC_HOSTS = ("https://files.docking.org", "https://irwinlab2.ucsf.edu")
HARTREE_EV = 27.211386245988
BASE = Path(__file__).resolve().parent
HF = "https://huggingface.co/datasets/ByteDance-Seed/THEMol/resolve/e029fa677b2638b29efa5930a1173d4e41abcab8/"
THEMOL = ["Hessian/hessian_dataset.csv", "HessianRelax/relax_dataset.csv", "MBIS/mbis_dataset.csv", "TorsionScan/torsion_dataset.csv", "TorsionScanRelax/torsion_relax_dataset.csv"]
ANI_BASE = "https://zenodo.org/records/10108942/files/"
ANI = ["B973c-def2mTZVP", "wB97MD3BJ-def2TZVPP", "wB97MV-def2TZVPP", "wB97X-631Gd", "wB97X-def2TZVPP"]
def _releases_dir(): return Path(os.environ.get("MOLSCREEN_DATA_DIR") or (BASE / "data")) / "releases"
def _pubchem_cache_path(): return _releases_dir() / "CID-SMILES.gz"
def _sha256_file(inp):
    if hasattr(hashlib, "file_digest"): return hashlib.file_digest(inp, "sha256").hexdigest()
    h = hashlib.sha256()
    for chunk in iter(lambda: inp.read(1024 * 1024), b""): h.update(chunk)
    return h.hexdigest()
PUBCHEM_CACHE = _pubchem_cache_path()
PUBCHEM_DL_LOCK = threading.Lock()
LOCK = threading.Lock()
RUNNING = {}
_PUBCHEM_DL = {"running": False, "stop": None, "done_bytes": 0, "total_bytes": 0, "speed_mb": 0.0, "phase": "idle", "error": None}
_HEADERS = {"User-Agent": "MolScreen/1.0", "Accept-Encoding": "identity"}
_MIN_DISK = 512 * 1024**2
_MBIS_SIZES = (4135202860, 4145984100, 3556407192, 3549593228, 3553728336, 3550420692, 3548145724, 3549135012)
_STREAM_DDL = "CREATE TABLE IF NOT EXISTS stream_stats (stage INTEGER PRIMARY KEY, passed INTEGER DEFAULT 0, rejected INTEGER DEFAULT 0, invalid INTEGER DEFAULT 0)"
_DEDUP_DDL = "CREATE TABLE IF NOT EXISTS dedup (structure TEXT PRIMARY KEY, mid TEXT NOT NULL)"
_TMQM_FIELDS = (("gap_eV", "HL_Gap", HARTREE_EV), ("homo_eV", "HOMO_Energy", HARTREE_EV), ("lumo_eV", "LUMO_Energy", HARTREE_EV), ("mu", "Dipole_M", 1.0),
                ("metal_q", "Metal_q", 1.0), ("polarizability", "Polarizability", 1.0), ("electronic_E", "Electronic_E", 1.0), ("dispersion_E", "Dispersion_E", 1.0))
_DIRECT_OPENER = build_opener(ProxyHandler({}))
_DIRECT_HOSTS = ("zenodo.org", "raw.githubusercontent.com", "files.docking.org", "irwinlab2.ucsf.edu", "ndownloader.figshare.com", "media.githubusercontent.com", "ftp.ncbi.nlm.nih.gov", "deepchemdata.s3-us-west-1.amazonaws.com", "dgl-data.s3-accelerate.amazonaws.com")

def spec(name, note, preset, urls, source=None): return dict(name=name, scope="全库", note=note, preset=preset, urls=urls, source=source or urls[0])
def zinc20_urls():
    for root in (_releases_dir(), BASE / "releases"):
        if (index := root / "zinc20_tranches.json").is_file():
            urls = json.loads(index.read_text(encoding="utf8"))
            if isinstance(urls, list) and urls and all(isinstance(u, str) and u.startswith("https://") for u in urls): return urls
    return ["https://files.docking.org/2D/AA/AAAA.txt"]
_QM9_URL = "https://deepchemdata.s3-us-west-1.amazonaws.com/datasets/qm9.csv"
_LOCAL_CACHE_NAMES = {
    _QM9_URL: ("qm9.csv.gz", "qm9.csv"),
    "https://dgl-data.s3-accelerate.amazonaws.com/dataset/OGB-LSC/pcqm4m-v2.zip": ("pcqm.zip", "pcqm4m-v2.zip"),
    "https://zenodo.org/records/15252439/files/EGP.json.zip?download=1": ("EGP.compact.json", "EGP.json.zip"),
    "https://zenodo.org/records/15252439/files/GDB17.json.zip?download=1": ("GDB17.compact.json", "GDB17.json.zip"),
    "https://zenodo.org/records/15252439/files/QM9IPEA.json.zip?download=1": ("QM9IPEA.json", "QM9IPEA.json.zip"),
    "https://raw.githubusercontent.com/uiocompcat/tmQM/master/tmQM/tmQM_y.csv": ("tmQM_y.csv",),
}
def _local_release(url):
    for name in _LOCAL_CACHE_NAMES.get(url, ()):
        for root in (_releases_dir(), BASE / "releases"):
            if (p := root / name).is_file(): return p
    return None
SOURCES = {
    "pubchem": spec("PubChem Compound", "NCBI 完整 CID–SMILES 导出，联网逐条读取。包含 CID 和结构，描述符可交给 HPC。", "ether_tpsa", ["https://ftp.ncbi.nlm.nih.gov/pubchem/Compound/Extras/CID-SMILES.gz"]),
    "freesolv": spec("FreeSolv", "本机 v0.52 全部记录。", "hydration", ["libraries/freesolv.csv"], "https://github.com/MobleyLab/FreeSolv"),
    "aqsoldb": spec("AqSolDB", "本机 V1 全部记录。", "molwt", ["libraries/aqsoldb.csv"], "https://doi.org/10.7910/DVN/OVHAW8"),
    "qm9": spec("QM9", "QM9 已有 DFT 数据 · B3LYP/6-31G(2df,p)。HOMO、LUMO 和能隙支持 eV 和 Hartree。联网读取 DeepChem 官方全表。", "gap", [_QM9_URL], "https://github.com/deepchem/deepchem/blob/master/deepchem/molnet/load_function/qm9_datasets.py"),
    "pcqm": spec("PCQM4Mv2", "OGB 完整结构表，联网读取官方发布压缩包。保留所有无标签测试行；用能隙预设时缺失值记为输入无效。", "gap", ["https://dgl-data.s3-accelerate.amazonaws.com/dataset/OGB-LSC/pcqm4m-v2.zip"], "https://ogb.stanford.edu/docs/lsc/pcqm4mv2/"),
    "moses": spec("MOSES", "完整 dataset_v1 的所有 split。", "ether_tpsa", ["https://media.githubusercontent.com/media/molecularsets/moses/master/data/dataset_v1.csv"]),
    "guacamol": spec("GuacaMol", "Figshare 的 All SMILES，覆盖全部划分。", "ether_tpsa", ["https://ndownloader.figshare.com/files/13612745"]),
    "coconut": spec("COCONUT", "2024-10 固定发布版的 complete CSV，含活跃和非活跃记录。", "molwt", ["https://zenodo.org/records/13897048/files/coconut_complete-10-2024.csv.zip?download=1"], "https://zenodo.org/records/13897048"),
    "themol": spec("THEMol", "固定版本五个分集的完整结构索引。每条保留分集、UUID、文件引用；跨分集记录分别保留。CC BY-NC 4.0。", "ether_tpsa", [HF + p for p in THEMOL], "https://huggingface.co/datasets/ByteDance-Seed/THEMol"),
    "themol_mbis": spec("THEMol · MBIS 已有 DFT 电荷", "完整 MBIS 分集，3,082,151 条结构记录，8 个 HDF5 文件约 29.6 GB。逐卷下载、校验并读取；含氧分子电荷可供其他项目复用。CC BY-NC 4.0。", "mbis", [HF + f"MBIS/mbis_{i}.h5" for i in range(len(dft_reference.SHARDS))], "https://huggingface.co/datasets/ByteDance-Seed/THEMol/tree/e029fa677b2638b29efa5930a1173d4e41abcab8/MBIS"),
    "ani": spec("ANI-2x · 全部构象记录", "五种理论水平的全部归档。按方法、原子数组、行号计构象记录，可按 atom_count 筛选。需 HDF5 依赖及大型临时盘。", "atoms", [ANI_BASE + "ANI-2x-" + x + ".tar.gz" for x in ANI], "https://zenodo.org/records/10108942"),
    "solquest_egp": spec("SolQuest · EGP", "电解液基因组（EGP）分子 · COSMO-RS 在 39 种溶剂中的溶剂化自由能（kcal/mol, 300 K）。在线读取 Zenodo 官方发布包（CC BY 4.0）。", "solv_h2o", ["https://zenodo.org/records/15252439/files/EGP.json.zip?download=1"], "https://doi.org/10.5281/zenodo.15252439"),
    "solquest_gdb17": spec("SolQuest · GDB17", "GDB17 随机 30.9 万分子 · COSMO-RS 在 39 种溶剂中的溶剂化自由能（kcal/mol, 300 K）。在线读取 Zenodo 官方发布包（CC BY 4.0）。", "solv_h2o", ["https://zenodo.org/records/15252439/files/GDB17.json.zip?download=1"], "https://doi.org/10.5281/zenodo.15252439"),
    "solquest_qm9ipea": spec("SolQuest · QM9 IP/EA", "QM9 的 7,000 个分子 · PNO-LCCSD(T)-F12B/aug-cc-pVTZ 电离能 IP 与电子亲和能 EA（eV），另含 DF-HF 前线轨道能。在线读取 Zenodo 官方发布包（CC BY 4.0）。", "ip_eV", ["https://zenodo.org/records/15252439/files/QM9IPEA.json.zip?download=1"], "https://doi.org/10.5281/zenodo.15252439"),
    "tmqm": spec("tmQM", "10.8 万个过渡金属配合物（含 7,000 余个 Zn 配合物）· TPSSh-D3BJ/def2-SVP 的 HOMO/LUMO、能隙、偶极矩、金属电荷；在线读取官方 GitHub 发布表（MIT 许可）。", "gap_eV", ["https://raw.githubusercontent.com/uiocompcat/tmQM/master/tmQM/tmQM_y.csv"], "https://github.com/uiocompcat/tmQM"),
    "zinc20": spec("ZINC-20 · 2D", "官方 2D tranche 在线读取（自动重试 UCSF 镜像），含 ZINC ID、InChIKey、分子量和 logP。默认每库最多读取 5 万条，不镜像大型数据库。", "molwt", zinc20_urls(), "https://files.docking.org/2D/"),
}
EXPECTED = {"qm9": 133885, "pcqm": 3746620, "moses": 1936962, "freesolv": 642, "aqsoldb": 9982,
            "themol_mbis": 3082151, "solquest_egp": 18362, "solquest_gdb17": 309468, "solquest_qm9ipea": 7000, "tmqm": 108541}

class Paused(Exception): pass
def selected_keys(key):
    keys = (key[6:].split(",") if key.startswith("multi:") else json.loads(key) if key.startswith("[") else [key]) if isinstance(key, str) else list(key)
    if not 1 <= len(keys) <= 8 or len(set(keys)) != len(keys) or any(k not in SOURCES for k in keys): raise ValueError("分子库选择无效：请选择 1–8 个不同的已知分子库")
    return keys
def project_key(key):
    keys = selected_keys(key)
    return keys[0] if len(keys) == 1 else "multi:" + ",".join(keys)
def part_source_keys(key): return [k for k in selected_keys(key) for _ in SOURCES[k]["urls"]]
def expected_for(key, row_limit=0):
    total = 0
    for k in selected_keys(key):
        exp = EXPECTED.get(k)
        if row_limit: total += min(exp, row_limit) if exp else row_limit
        elif exp is None: return None
        else: total += exp
    return total
def structure_key(smiles, source, mid):
    if not smiles: return "id:" + source + ":" + mid
    try: return "smi:" + rdkit_worker.Chem.MolToSmiles(rdkit_worker.parse_molecule(smiles), canonical=True, isomericSmiles=True)
    except (ValueError, RuntimeError): return "raw:" + smiles
def duplicate(db, smiles, source, mid):
    try:
        db.execute("INSERT INTO dedup(structure,mid) VALUES (?,?)", (structure_key(smiles, source, mid), source + ":" + mid))
        return False
    except sqlite3.IntegrityError: return True
def _check_disk(folder, need, msg):
    if shutil.disk_usage(folder).free < need: raise ValueError(msg)
def _pubchem_ready():
    p = _pubchem_cache_path()
    return p.is_file() and p.stat().st_size > 10 * 1024 * 1024
def _note(db, msg):
    with db: db.execute("UPDATE ingestion SET note=?", (msg,))
def _set_dl(**kw):
    with PUBCHEM_DL_LOCK: _PUBCHEM_DL.update(**kw)

def initialize(path, key, rules, row_limit=0):
    keys = selected_keys(key)
    pkey, row_limit = project_key(keys), max(0, int(row_limit or 0))
    methods.validate_library(rules, pkey)
    if pkey == "ani" and any(r["source"] != "column" or r["field"] != "atom_count" for r in rules):
        raise ValueError("ANI-2x 构象模式支持 atom_count 数值筛选，结构匹配需要键连接信息。")
    if (expected := expected_for(pkey, 0)) is not None: EXPECTED[pkey] = expected
    source_name = SOURCES[pkey]["name"] if len(keys) == 1 else "多库合并 · " + " + ".join(SOURCES[k]["name"] for k in keys)
    urls = [url for k in keys for url in SOURCES[k]["urls"]]
    with closing(agent.connect(path)) as db, db:
        db.execute("PRAGMA journal_mode=WAL")
        db.executescript(agent.DDL + "\nCREATE TABLE ingestion (key TEXT, part INTEGER, offset INTEGER, total INTEGER, state TEXT, note TEXT, signatures TEXT, urls TEXT, row_limit INTEGER DEFAULT 0, duplicates INTEGER DEFAULT 0);\n" + _STREAM_DDL + ";\n" + _DEDUP_DDL + ";")
        db.execute("INSERT INTO meta VALUES (?,?,?)", (agent.encode(rules), source_name, "全库"))
        db.execute("INSERT INTO ingestion(key,part,offset,total,state,note,signatures,urls,row_limit) VALUES (?,0,0,0,'ready','',?,?,?)", (pkey, "{}", agent.encode(urls), row_limit))
def status(db):
    if not db.execute("SELECT 1 FROM sqlite_master WHERE name='ingestion'").fetchone(): return None
    rec = dict(db.execute("SELECT * FROM ingestion").fetchone())
    rec.pop("signatures")
    return {**rec, "parts": len(json.loads(rec.pop("urls"))), "row_limit": rec.get("row_limit", 0), "duplicates": rec.get("duplicates", 0)}
def pubchem_cache_info():
    p = _pubchem_cache_path()
    if _pubchem_ready(): return {"cached": True, "sizeMB": round(p.stat().st_size / 1e6, 1), "path": str(p)}
    return {"cached": False, "caching": bool(_PUBCHEM_DL["running"]), "doneMB": round(_PUBCHEM_DL["done_bytes"] / 1e6, 1),
            "totalMB": round(_PUBCHEM_DL["total_bytes"] / 1e6, 1), "sizeMB": 0, "path": str(p)}
def _stream_chunks(resp, out, stop_ev, on_chunk=None, chunk_size=512 * 1024):
    while chunk := resp.read(chunk_size):
        if stop_ev.is_set(): raise Paused()
        out.write(chunk)
        if on_chunk: on_chunk(len(chunk))
def _pubchem_download_worker(url, stop_ev, delay=0.0):
    try:
        if delay > 0 and stop_ev.wait(delay): raise Paused()
        if _pubchem_ready(): return _set_dl(running=False, phase="done", error=None)
        cache_path = _pubchem_cache_path()
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        total_size, supports_range = None, False
        try:
            with _urlopen(Request(url, headers=_HEADERS, method="HEAD"), timeout=30) as hr:
                cl = hr.headers.get("Content-Length")
                total_size, supports_range = (int(cl) if cl and cl.isdigit() else None), "bytes" in (hr.headers.get("Accept-Ranges") or "").lower()
        except Exception: pass
        if total_size: _check_disk(cache_path.parent, total_size + _MIN_DISK, "本地磁盘空间不足以缓存 PubChem 完整压缩包（约 2 GB）")
        _set_dl(total_bytes=total_size or 0, phase="downloading", error=None)
        t0, lock, multi = time.monotonic(), threading.Lock(), bool(supports_range and total_size and total_size > 32 * 1024 * 1024)
        n_parts, part_size = (4, (total_size + 3) // 4) if multi else (1, 0)
        pfiles = [cache_path.with_name(f"CID-SMILES.gz.part{i}") for i in range(n_parts)] if multi else [cache_path.with_suffix(".partial")]
        done = [pf.stat().st_size if pf.is_file() else 0 for pf in pfiles]
        start_b = sum(done)
        _set_dl(done_bytes=start_b)
        def fetch_part(idx):
            nonlocal start_b
            pf, have = pfiles[idx], pfiles[idx].stat().st_size if pfiles[idx].is_file() else 0
            if multi:
                lo, hi = idx * part_size, min(total_size - 1, (idx + 1) * part_size - 1)
                if have > hi - lo + 1:
                    pf.unlink(missing_ok=True)
                    have = done[idx] = 0
                if have == hi - lo + 1: return
                hdrs = {**_HEADERS, "Range": f"bytes={lo + have}-{hi}"}
            else: hdrs = {**_HEADERS, **({"Range": f"bytes={have}-"} if have else {})}
            def on_chunk(n):
                with lock:
                    done[idx] += n
                    cur = sum(done)
                    _PUBCHEM_DL.update(done_bytes=cur, speed_mb=max(0.0, (cur - start_b) / max(0.2, time.monotonic() - t0) / 1e6))
            with _urlopen(Request(url, headers=hdrs), timeout=60) as resp:
                if multi and resp.status not in (200, 206): raise ValueError(f"PubChem 分片响应异常 HTTP {resp.status}")
                mode = "ab" if (have and (multi or resp.status == 206)) else "wb"
                if mode == "wb" and not multi: done[0] = start_b = 0
                with pf.open(mode) as out: _stream_chunks(resp, out, stop_ev, on_chunk)
        with ThreadPoolExecutor(max_workers=n_parts) as pool:
            try: [f.result() for f in [pool.submit(fetch_part, i) for i in range(n_parts)]]
            except Exception:
                stop_ev.set()
                raise
        if multi:
            _set_dl(phase="merging")
            merged = cache_path.with_suffix(".merged")
            with merged.open("wb") as out:
                for pf in pfiles:
                    with pf.open("rb") as inp: shutil.copyfileobj(inp, out, 4 * 1024 * 1024)
            if merged.stat().st_size != total_size:
                merged.unlink(missing_ok=True)
                raise EOFError("PubChem 缓存文件大小不完整，请继续读取重试")
            os.replace(merged, cache_path)
            for pf in pfiles: pf.unlink(missing_ok=True)
        else: os.replace(pfiles[0], cache_path)
        _set_dl(running=False, phase="done", error=None)
    except Paused: _set_dl(running=False, phase="idle")
    except Exception as exc: _set_dl(running=False, phase="error", error=str(exc))
def _start_background_pubchem_cache(url, delay=0.0):
    if _pubchem_ready(): return
    with PUBCHEM_DL_LOCK:
        if _PUBCHEM_DL["running"]: return
        stop_ev = threading.Event()
        _PUBCHEM_DL.update(running=True, stop=stop_ev, phase="downloading", error=None, speed_mb=0.0)
    threading.Thread(target=_pubchem_download_worker, args=(url, stop_ev, delay), daemon=True).start()

@contextmanager
def pubchem_cached(db, url, event):
    if not _pubchem_ready():
        _start_background_pubchem_cache(url, delay=0.0)
        while True:
            if event.is_set(): raise Paused()
            with PUBCHEM_DL_LOCK: st = dict(_PUBCHEM_DL)
            if st["phase"] == "downloading":
                tot = f" / {st['total_bytes']/1e6:.1f} MB" if st["total_bytes"] else " MB"
                _note(db, f"多路缓存 PubChem 至本地 · {st['done_bytes']/1e6:.1f}{tot} ({st['speed_mb']:.1f} MB/s)")
            elif st["phase"] == "merging": _note(db, "合并 PubChem 本地缓存中…")
            if not st["running"]: break
            event.wait(1.0)
        if not _pubchem_ready(): raise RuntimeError(st["error"] or "PubChem 本地缓存未完成，请点击继续重试")
    _note(db, "本地高速缓存读取中")
    with _pubchem_cache_path().open("rb") as f: yield f
@contextmanager
def pubchem_stream_or_cache(db, url, event, allow_early_close=False):
    if _pubchem_ready() or not allow_early_close:
        with pubchem_cached(db, url, event) as f: yield f
        return
    _note(db, "在线高速流式边读边筛中…")
    try:
        with _urlopen(Request(url, headers=_HEADERS), timeout=60) as resp:
            if resp.status != 200: raise ValueError(f"PubChem 响应异常 HTTP {resp.status}")
            yield resp
    finally:
        if not event.is_set(): _start_background_pubchem_cache(url, delay=1.5)
@contextmanager
def mbis_shard(project, db, url, part, event):
    expected, archive = _MBIS_SIZES[part], project.with_suffix(f".source-{part}.cache")
    partial = archive.with_suffix(".partial")
    if not archive.exists():
        offset = partial.stat().st_size if partial.exists() else 0
        if offset > expected: raise ValueError("已下载的分卷超过官方文件长度")
        _check_disk(project.parent, expected - offset + _MIN_DISK, "项目盘空间不足以读取当前 THEMol 分卷")
        if offset < expected:
            with _urlopen(Request(f"{url}?download=true&offset={offset}", headers={**_HEADERS, **({"Range": f"bytes={offset}-"} if offset else {})}), timeout=90) as resp:
                if resp.status == 200: offset = 0
                elif resp.status != 206 or resp.headers.get("Content-Range") != f"bytes {offset}-{expected-1}/{expected}": raise ValueError("THEMol 分卷续传范围异常")
                with partial.open("ab" if offset else "wb") as out:
                    updated = [0]
                    def _tick(_):
                        if time.monotonic() - updated[0] > 5:
                            updated[0] = time.monotonic()
                            _note(db, f"下载第 {part+1}/8 卷 · {out.tell()/1e9:.2f} / {expected/1e9:.2f} GB")
                    _stream_chunks(resp, out, event, _tick, chunk_size=1024 * 1024)
        if partial.stat().st_size != expected: raise EOFError("分卷尚未下载完整，可继续读取")
        with partial.open("rb") as inp:
            if _sha256_file(inp) != dft_reference.SHARDS[part]:
                partial.unlink()
                raise ValueError("THEMol 分卷 SHA-256 未通过校验，可重试下载")
        os.replace(partial, archive)
    _note(db, f"正在读取第 {part+1}/8 卷已有 DFT 电荷")
    with archive.open("rb") as f: yield f
def _urlopen(request, timeout=60): return (_DIRECT_OPENER.open if (h := (urlsplit(request.full_url).hostname or "").lower()) in _DIRECT_HOSTS or any(h.endswith("." + d) for d in _DIRECT_HOSTS) else urlopen)(request, timeout=timeout)
def _record_signature(db, response, part, mismatch_msg, note=None):
    sig, signatures = [response.headers.get(h) for h in ("ETag", "Last-Modified", "Content-Length")], json.loads(db.execute("SELECT signatures FROM ingestion").fetchone()[0])
    if str(part) in signatures and sig != signatures[str(part)]: raise ValueError(mismatch_msg)
    signatures[str(part)] = sig
    with db: db.execute("UPDATE ingestion SET signatures=?,note=?" if note is not None else "UPDATE ingestion SET signatures=?", (agent.encode(signatures), note) if note is not None else (agent.encode(signatures),))
    return sig
@contextmanager
def zinc_stream(db, url, part, event):
    path, last = urlsplit(url).path, None
    for _ in range(3):
        for host in ZINC_HOSTS:
            if event.is_set(): raise Paused()
            try:
                with _urlopen(Request(host + path, headers=_HEADERS), timeout=45) as resp:
                    if resp.status != 200: raise ValueError(f"ZINC 镜像响应异常 HTTP {resp.status}")
                    if "text/html" in resp.headers.get("Content-Type", ""): raise ValueError("ZINC 镜像返回网页而非 tranche 数据")
                    _record_signature(db, resp, part, "ZINC tranche 已更新，请新建项目避免混合版本", f"ZINC 在线读取 · {host}")
                    yield resp
                    return
            except Exception as exc: last = exc
        event.wait(1.5)
    raise RuntimeError(f"ZINC 官方站点及 UCSF 镜像暂时不可达，请稍后继续：{last}")
@contextmanager
def source(project, db, url, part, event, allow_early_close=False):
    local_hit = _local_release(url) if url.startswith("https://") else None
    cm = (local_hit.open("rb") if local_hit is not None else
          zinc_stream(db, url, part, event) if urlsplit(url).hostname in ("files.docking.org", "irwinlab2.ucsf.edu") else
          pubchem_stream_or_cache(db, url, event, allow_early_close=allow_early_close) if url == SOURCES["pubchem"]["urls"][0] else
          mbis_shard(project, db, url, part, event) if url in SOURCES["themol_mbis"]["urls"] else
          (BASE / url).open("rb") if not url.startswith("https://") else None)
    if cm is not None:
        with cm as f: yield f
        return
    with _urlopen(Request(url, headers=_HEADERS), timeout=60) as resp:
        if resp.status != 200 or resp.headers.get("Content-Range"): raise ValueError("数据源未返回完整文件响应")
        sig = _record_signature(db, resp, part, "发布文件已变更。请新建项目，以免混合不同版本。")
        if "text/html" in resp.headers.get("Content-Type", ""): raise ValueError("服务器返回了网页，未返回发布数据")
        if url == SOURCES["solquest_gdb17"]["urls"][0]: yield resp
        elif ".zip" in url or ".tar.gz" in url:
            archive = project.with_suffix(f".source-{part}.cache")
            if not archive.exists():
                if sig[2]: _check_disk(archive.parent, int(sig[2]) + _MIN_DISK, "项目盘空间不足以缓存此归档，请选择容量更大的项目盘。")
                partial = archive.with_suffix(".partial")
                try:
                    with partial.open("wb") as out:
                        _stream_chunks(resp, out, event, lambda _: _check_disk(archive.parent, _MIN_DISK, "项目盘空间不足，下载已停止。"), chunk_size=1024 * 1024)
                    if sig[2] and partial.stat().st_size != int(sig[2]): raise EOFError("归档下载中断")
                    os.replace(partial, archive)
                finally: partial.unlink(missing_ok=True)
            with archive.open("rb") as f: yield f
        elif url == SOURCES["guacamol"]["urls"][0]:
            digest = hashlib.md5()
            class VerifiedReader(io.RawIOBase):
                readable = lambda self: True
                def readinto(self, buf):
                    digest.update(memoryview(buf)[:(n := resp.readinto(buf))])
                    return n
            with io.BufferedReader(VerifiedReader(), buffer_size=256 * 1024) as verified: yield verified
            if not allow_early_close and digest.hexdigest() != "7d45bc95c33c10cb96ef5e78c38ac0b6": raise ValueError("GuacaMol All 文件校验值与作者发布值不符")
        else:
            yield resp
            if not allow_early_close and resp.length not in (0, None): raise EOFError("数据源提前中断")

class PrefixedStream:
    def __init__(self, stream, buf): self.stream, self.buf = stream, buf
    def read(self, size):
        if not self.buf: return self.stream.read(size)
        part, self.buf = self.buf[:size], self.buf[size:]
        return part
def skip_pubchem(stream, offset, event):
    if not offset: return stream
    drop, buf = bytes(n for n in range(256) if n not in (9, 10)), b""
    while offset > 0:
        if event is not None and event.is_set(): raise Paused()
        data = stream.read(2**21)
        block = buf + data
        if not data:
            if block and b"\t" in block and offset == 1: return PrefixedStream(stream, b"")
            raise ValueError("PubChem 文件短于已保存位置")
        if not (last := block.rfind(b"\n") + 1):
            if len(block) > 2**23: raise ValueError("PubChem 行长度异常")
            buf = block
        elif (n := (whole := block[:last]).count(b"\n")) <= offset and whole.translate(None, drop) == b"\t\n" * n:
            offset, buf = offset - n, block[last:]
        else:
            buf = block[last:]
            for line in re.finditer(b"[^\n]*\n", whole):
                if b"\t" in line.group():
                    offset -= 1
                    if not offset: return PrefixedStream(stream, block[line.end():])
    return PrefixedStream(stream, buf)
def _delimited_rows(binary, sep=b",", quoted=True, err="CSV 表头缺失或重复"):
    rows = native_core.rows(binary, sep, quoted) if sep != b"," or not quoted else native_core.rows(binary)
    names = next(rows, [])
    if not names or len(names) != len(set(names)): raise ValueError(err)
    for i, fields in enumerate(rows): yield i, dict(zip(names, fields, strict=True))
def _to_float(val, scale=1.0):
    try: v = float(val)
    except (TypeError, ValueError): return None
    return v * scale if math.isfinite(v) else None
def _ensure_qm9_table():
    if (local := _local_release(_QM9_URL)) is not None: return local
    dest = _releases_dir() / "qm9.csv"
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".partial")
    with _urlopen(Request(_QM9_URL, headers=_HEADERS), timeout=90) as resp, tmp.open("wb") as out:
        shutil.copyfileobj(resp, out, 1024 * 1024)
    os.replace(tmp, dest)
    return dest
def records(key, part, binary, tmpdir, skip=0, event=None):
    direct = {"themol_mbis": lambda: dft_reference.records(binary, part), "ani": lambda: conformers(binary, part, tmpdir),
              "solquest_egp": lambda: solquest.solquest_records_auto(binary, "egp"), "solquest_gdb17": lambda: solquest.solquest_records_auto(binary, "gdb17"),
              "solquest_qm9ipea": lambda: solquest.qm9ipea_records(binary, _ensure_qm9_table())}
    if key in direct:
        yield from direct[key]()
        return
    if key == "zinc20":
        for _, row in _delimited_rows(binary, b"\t", False, "ZINC 表头缺失或重复"):
            if zinc_id := (row.get("zinc_id") or "").strip():
                yield {**row, **{f: _to_float(row.get(f)) for f in ("mwt", "logp", "reactive", "purchasable")},
                       "id": "zinc20-" + zinc_id, "smiles": (row.get("smiles") or "").strip()}
        return
    if key == "tmqm":
        for _, row in _delimited_rows(binary, b";"):
            if code := (row.get("CSD_code") or "").strip():
                yield {"id": code, "smiles": (row.get("SMILES") or "").strip(), **{k: _to_float(row.get(c), s) for k, c, s in _TMQM_FIELDS}}
        return
    with ExitStack() as stack:
        if key in ("coconut", "pcqm"):
            zipf = stack.enter_context(zipfile.ZipFile(binary))
            members = [n for n in zipf.namelist() if (n == "pcqm4m-v2/raw/data.csv.gz" if key == "pcqm" else n.endswith(".csv") and not n.startswith("__MACOSX"))]
            if len(members) != 1: raise ValueError("归档中的性质表不唯一或缺失")
            binary = stack.enter_context(zipf.open(members[0]))
        if key in ("pubchem", "qm9", "pcqm"):
            head = binary.read(2)
            binary = solquest._PrefixReader(head, binary)
            if head == b"\x1f\x8b": binary = stack.enter_context(gzip.GzipFile(fileobj=binary))
        if key == "pubchem" and skip: binary = skip_pubchem(binary, skip, event)
        if key in ("pubchem", "guacamol"):
            for n, fields in enumerate(native_core.rows(binary, b"\t", False), 1):
                if key == "guacamol":
                    smiles, = fields
                    yield {"id": f"guaca-all-{n}", "smiles": smiles.strip()}
                elif len(fields) >= 2:
                    cid, smiles = fields[0].strip(), fields[1].strip()
                    if not cid.isdigit(): raise ValueError("PubChem CID 格式异常")
                    yield {"id": cid, "smiles": smiles}
            return
        subset = THEMOL[part].split("/")[0] if key == "themol" else ""
        for i, row in _delimited_rows(binary):
            if key == "themol": row.update(id=f"{subset}/{row['uuid']}/{i}", smiles=row["mapped_isomeric_smiles"], subset=subset)
            elif key == "qm9":
                row["id"] = row["mol_id"]
                methods.add_qm9_ev(row)
            elif key == "pcqm": row.update(id=f"pcqm4mv2-{i}", gap_eV=row["homolumogap"], ogb_index=i)
            elif key == "moses": row.update(id=f"moses-{i+1}", smiles=row["SMILES"])
            elif key == "coconut": row.update(id=f"{row['identifier']}/{i}", smiles=row["canonical_smiles"], MolWt=row["molecular_weight"])
            yield row
def conformers(binary, part, tmpdir):
    if (deps := BASE / "runtime").is_dir() and str(deps) not in sys.path: sys.path.insert(0, str(deps))
    try: import h5py
    except ImportError as exc: raise ValueError("ANI-2x 需要 h5py，请执行 pip install h5py") from exc
    with tarfile.open(fileobj=binary, mode="r|gz") as archive, tempfile.TemporaryDirectory(dir=tmpdir) as td:
        found = False
        for member in archive:
            if not member.isfile() or not member.name.endswith((".h5", ".hdf5")): continue
            found, path = True, Path(td) / "part.h5"
            _check_disk(td, member.size + _MIN_DISK, "当前项目盘空间不足以解包 HDF5，请在更大的磁盘建立项目。")
            with archive.extractfile(member) as src, path.open("wb") as dst: shutil.copyfileobj(src, dst, 1024 * 1024)
            with h5py.File(path, "r") as h:
                for group, props in h.items():
                    n, atoms, _ = props["coordinates"].shape
                    yield from (dict(id=f"{ANI[part]}/{member.name}/{group}/{i}", smiles="", atom_count=atoms, method=ANI[part], member=member.name, group=group, conformer=i) for i in range(n))
            path.unlink()
        if not found: raise ValueError("归档中没有 HDF5")

def start(path):
    path = path.resolve()
    with LOCK:
        if path in RUNNING: return
        with closing(agent.connect(path)) as db, db:
            if not (s := status(db)) or s["state"] == "complete": return
            db.execute("UPDATE ingestion SET state='running',note=''")
        RUNNING[path] = event = threading.Event()
        threading.Thread(target=copy_context().run, args=(run, path, event), daemon=True).start()
def scanning(path):
    with LOCK: return path.resolve() in RUNNING
def request_stop(path):
    with LOCK:
        if event := RUNNING.get(path.resolve()): event.set()
        return event is not None
def pause(path):
    if request_stop(path):
        with closing(agent.connect(path)) as db, db: db.execute("UPDATE ingestion SET state='paused',note='' WHERE state='running'")
def _commit_progress(db, count, delta, duplicates=None, note=None):
    db.execute("UPDATE ingestion SET offset=?,total=total+?,note=?" if note is not None else "UPDATE ingestion SET offset=?,total=total+?", (count, delta, note) if note is not None else (count, delta))
    if duplicates is not None: db.execute("UPDATE ingestion SET duplicates=?", (duplicates,))
    db.commit()
def _commit_stream_batch(db, rules, leading_n, batch, pool, count, scanned_delta, new_total=None, row_limit=0, duplicates=None):
    leading_rules = [dict(rules[i]) for i in range(leading_n)]
    if hasattr(pool, "filter"):
        survivors, passed, rejected, invalid, issues = pool.filter(batch, leading_rules)
        for mid, smiles, attrs, why in issues:
            db.execute("INSERT INTO mol(id,smiles,attrs,stage,state,note) VALUES (?,?,?,0,'invalid',?)", (mid, smiles, agent.encode(attrs), f"RDKit · {why}，独立重试仍未完成，保留结构供复核"))
    else: survivors, passed, rejected, invalid = rdkit_worker.stream_filter_batch(batch, leading_rules, pool=pool)
    db.executemany("INSERT INTO stream_stats(stage, passed, rejected, invalid) VALUES (?,?,?,?) ON CONFLICT(stage) DO UPDATE SET passed=passed+excluded.passed, rejected=rejected+excluded.rejected, invalid=invalid+excluded.invalid",
                   [(i, passed[i], rejected[i], invalid[i]) for i in range(leading_n) if passed[i] or rejected[i] or invalid[i]])
    if survivors:
        db.executemany("INSERT OR IGNORE INTO mol(id,smiles,attrs) VALUES (?,?,?)", [(m, s, agent.encode(a)) for m, s, a, _ in survivors])
        db.executemany("INSERT OR IGNORE INTO history VALUES (?,?,?,?,?)", [(m, si, v, o, 1) for m, _, _, h in survivors for si, v, o in h])
        if leading_n == len(rules): db.executemany("UPDATE mol SET stage=?,state='accepted',note='' WHERE id=?", [(leading_n, m) for m, *_ in survivors])
        else:
            for mid, _, attrs, _ in survivors: agent.advance(db, rules, mid, attrs, leading_n)
    note = (f"多核流式筛选 · {new_total:,} / {row_limit:,} 条" if row_limit else f"多核流式筛选 · 已扫描 {new_total:,} 条") if new_total is not None else None
    _commit_progress(db, count, scanned_delta, duplicates=duplicates, note=note)
def run(path, event):
    try:
        with closing(agent.connect(path)) as db:
            for p in ("journal_mode=WAL", "synchronous=NORMAL", "cache_size=-65536", "temp_store=MEMORY"): db.execute("PRAGMA " + p)
            db.execute(_STREAM_DDL)
            rules, s = agent.get_rules(db), status(db)
            key, row_limit, duplicates = s["key"], int(s.get("row_limit") or 0), int(s.get("duplicates") or 0)
            urls, multi, source_keys = json.loads(db.execute("SELECT urls FROM ingestion").fetchone()[0]), key.startswith("multi:"), part_source_keys(key)
            if len(urls) != len(source_keys): raise ValueError("多库来源映射不完整，请新建项目")
            if multi: db.execute(_DEDUP_DDL)
            leading_rdkit = next((i for i, r in enumerate(rules) if r["source"] != "rdkit"), len(rules))
            use_stream = leading_rdkit > 0 and key != "ani"
            use_guard = use_stream and key == "pubchem" and bool(os.environ.get("MOLSCREEN_SCAN_GUARD"))
            pool = __import__("scan_guard").Guard(event) if use_guard else (ThreadPoolExecutor(max_workers=min(8, max(2, os.cpu_count() or 2))) if use_stream else None)
            try:
                reached_limit, base_total = False, int(db.execute("SELECT total FROM ingestion").fetchone()[0] or 0)
                for part in range(s["part"], len(urls)):
                    part_key, offset, batch, scanned = source_keys[part], (s["offset"] if part == s["part"] else 0), [], 0
                    methods.bind(rules, part_key)
                    def flush(count_now, check_disk=False):
                        nonlocal base_total, offset, scanned
                        if check_disk: _check_disk(path.parent, _MIN_DISK, "磁盘剩余空间低于 512 MiB。可关闭服务后迁移项目到更大的磁盘。")
                        base_total, dup = base_total + scanned, (duplicates if multi else None)
                        if use_stream and batch:
                            _commit_stream_batch(db, rules, leading_rdkit, batch, pool, count_now, scanned, new_total=base_total, row_limit=row_limit, duplicates=dup)
                            batch.clear()
                        else: _commit_progress(db, count_now, scanned, duplicates=dup)
                        offset, scanned = count_now, 0
                    with source(path, db, urls[part], part, event, allow_early_close=(row_limit > 0)) as f:
                        skip = count = offset if part_key == "pubchem" else 0
                        with closing(records(part_key, part, f, path.parent, skip=skip, event=event)) as rec_iter:
                            for count, attrs in enumerate(rec_iter, skip + 1):
                                if event.is_set(): raise Paused()
                                if count <= offset: continue
                                mid, smiles = attrs["id"].strip(), attrs["smiles"].strip()
                                if not mid: raise ValueError("缺少来源 ID")
                                scanned += 1
                                if multi and duplicate(db, smiles, part_key, mid):
                                    duplicates += 1
                                    if row_limit > 0 and count >= row_limit:
                                        reached_limit = True
                                        break
                                    continue
                                if multi: mid = part_key + ":" + mid
                                if use_stream:
                                    batch.append((mid, smiles, attrs))
                                    if len(batch) >= 4000: flush(count, check_disk=True)
                                else:
                                    db.execute("INSERT OR IGNORE INTO mol(id,smiles,attrs) VALUES (?,?,?)", (mid, smiles, agent.encode(attrs)))
                                    if smiles or key == "ani": agent.advance(db, rules, mid, attrs, 0)
                                    else: db.execute("UPDATE mol SET state='invalid',note='缺少结构' WHERE id=?", (mid,))
                                    if scanned >= 5000: flush(count, check_disk=True)
                                if row_limit > 0 and ((multi and count >= row_limit) or (not multi and (base_total + scanned) >= row_limit)):
                                    reached_limit = True
                                    break
                    if scanned > 0: flush(count)
                    if reached_limit:
                        if not multi: break
                        reached_limit = False
                    if count < offset or not count: raise ValueError("源文件记录数异常")
                    with db: db.execute("UPDATE ingestion SET part=?,offset=0", (part + 1,))
                    path.with_suffix(f".source-{part}.cache").unlink(missing_ok=True)
                if event.is_set(): raise Paused()
                total = db.execute("SELECT total FROM ingestion").fetchone()[0]
                if not row_limit and key in EXPECTED and total != EXPECTED[key]: raise ValueError(f"完整性核对失败：应为 {EXPECTED[key]} 条，实际 {total} 条")
                note_done = (f"已按{'每库' if multi else ''}上限完成 {total:,} 条流式筛选" if row_limit else "")
                if multi: note_done = (note_done + " · " if note_done else "") + f"跨库去重 {duplicates:,} 条"
                with db: db.execute("UPDATE ingestion SET state='complete',note=?", (note_done,))
            finally:
                if pool is not None: pool.shutdown(wait=False)
    except Exception as exc:
        with closing(agent.connect(path)) as db, db:
            paused = event.is_set() or isinstance(exc, Paused)
            db.execute("UPDATE ingestion SET state=?,note=?", ("paused" if paused else "error", "" if paused else str(exc)))
    finally:
        with LOCK: RUNNING.pop(path, None)
