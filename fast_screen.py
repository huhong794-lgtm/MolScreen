"""Isolated, offline, low-fidelity single points. No access to Gaussian tables."""
import hashlib, json, math, os, shutil, sqlite3, subprocess, tempfile, threading, time
from contextlib import closing, suppress
from functools import lru_cache
from pathlib import Path
from rdkit import Chem, rdBase
from rdkit.Chem import AllChem
BASE = Path(__file__).resolve().parent
_DATA = lambda: Path(os.environ.get("MOLSCREEN_DATA_DIR") or (BASE / "data"))
ROOT = Path(os.environ.get("MOLSCREEN_FAST_DIR") or (_DATA() / "fast-v1"))
FIELDS = ("homo_eV", "lumo_eV", "gap_eV", "mu")
_NO_WIN = {"creationflags": 0x08000000} if os.name == "nt" else {}
PROFILE = "GFN2-xTB / gas SP / ETKDGv3-71 MMFF94s-UFF / " + rdBase.rdkitVersion
slot, fwd_slot, qslot = threading.BoundedSemaphore(2), threading.BoundedSemaphore(4), threading.BoundedSemaphore(1)
SHARED_CACHE, _cache_lock, _cache_ready = _DATA() / "xtb-cache.sqlite3", threading.Lock(), False
_SP_DDL = "CREATE TABLE IF NOT EXISTS sp (profile TEXT,smi TEXT,result TEXT,PRIMARY KEY(profile,smi))"
_SP_GET, _SP_PUT = "SELECT result FROM sp WHERE profile=? AND smi=?", "INSERT OR REPLACE INTO sp VALUES(?,?,?)"
_ALLOWED_Z = frozenset((1, 5, 6, 7, 8, 9, 14, 15, 16, 17, 35, 53))
_FAIL_EXC = (RuntimeError, ArithmeticError, KeyError, TypeError, IndexError, subprocess.SubprocessError, OSError)
def _shared_conn():
    global _cache_ready
    SHARED_CACHE.parent.mkdir(parents=True, exist_ok=True); db = sqlite3.connect(SHARED_CACHE, timeout=5)
    if not _cache_ready:
        with _cache_lock:
            if not _cache_ready: db.executescript(f"PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; {_SP_DDL};"); _cache_ready = True
    return db
_db_get = lambda db, smi: json.loads(rec[0]) if (rec := db.execute(_SP_GET, (PROFILE, smi)).fetchone()) else None
def _db_put(db, smi, row):
    with db: db.execute(_SP_PUT, (PROFILE, smi, json.dumps(row, allow_nan=False)))
def _shared_get(smi):
    try:
        with closing(_shared_conn()) as db: return _db_get(db, smi)
    except (sqlite3.Error, ValueError, OSError): return None
def _shared_put(smi, row):
    with suppress(sqlite3.Error, ValueError, OSError), _cache_lock, closing(_shared_conn()) as db: _db_put(db, smi, row)
def _run_safe(smi, fail_msg):
    try: return xtb(smi), True
    except ValueError as e: return dict(error=(s := str(e))[:90] if s and not s.isascii() else "构象或单点数据异常"), False
    except _FAIL_EXC: return dict(error=fail_msg), None
def lookup_single(smi):
    if (hit := _shared_get(smi)) is not None: return hit
    if not executable(): return dict(error="xTB 尚未就绪")
    if not fwd_slot.acquire(timeout=20): return dict(error="xTB 预筛队列繁忙，请稍后重试")
    try:
        if (hit := _shared_get(smi)) is not None: return hit
        row, ok = _run_safe(smi, "xTB 单点计算失败或超时")
        if ok is not None: _shared_put(smi, row)
        return row
    finally: fwd_slot.release()
def executable():
    if env_bin := os.environ.get("MOLSCREEN_XTB_BIN"):
        p = Path(env_bin)
        if p.is_file(): return p.resolve()
    for name in ("xtb.exe", "xtb"):
        p = ROOT / "stage" / "bin" / name
        if p.is_file(): return p.resolve()
    if found := shutil.which("xtb"): return Path(found).resolve()
    return None
def available(): import uma_bridge; return dict(xtb=bool(executable()), qet=(ROOT / "qet/valid.json").is_file(), uma=uma_bridge.status(), profile=PROFILE, fields=FIELDS)
def geometry(smi):
    m = Chem.MolFromSmiles(smi)
    if not m or len(Chem.GetMolFrags(m)) != 1 or not 1 <= m.GetNumHeavyAtoms() <= 36 or any(a.GetAtomicNum() not in _ALLOWED_Z or a.GetNumRadicalElectrons() for a in m.GetAtoms()) or abs(Chem.GetFormalCharge(m)) > 2:
        raise ValueError("仅限单一闭壳层主族小分子，最多 36 个重原子，总电荷 −2 到 +2")
    m = Chem.AddHs(m); p = AllChem.ETKDGv3(); p.randomSeed, p.numThreads, p.maxIterations = 71, 1, 30
    if AllChem.EmbedMolecule(m, p) < 0: raise ValueError("三维构象生成失败")
    if (AllChem.MMFFOptimizeMolecule(m, mmffVariant="MMFF94s", maxIters=500) if AllChem.MMFFHasAllMoleculeParams(m) else AllChem.UFFOptimizeMolecule(m, maxIters=500) if AllChem.UFFHasAllMoleculeParams(m) else -1):
        raise ValueError("构象预优化未收敛")
    return m
def extract(data, n, charge):
    if data.get("method") != "GFN2-xTB" or data["number of unpaired electrons"]: raise ValueError("xTB 方法或自旋不匹配")
    eps, occ, q, mu, j = data["orbital energies / eV"], data["fractional occupation"], data["partial charges"], data["dipole / a.u."], data["number of electrons"] // 2
    if (not 0 < j < len(eps) or len(eps) != len(occ) or len(q) != n or len(mu) != 3 or data["number of electrons"] != 2 * j or abs(sum(q) - charge) > 1e-4
            or any(abs(v - (2 if i < j else 0)) > .01 for i, v in enumerate(occ)) or not all(math.isfinite(v) for v in (*eps, *occ, *q, *mu, data["HOMO-LUMO gap / eV"]))):
        raise ValueError("轨道占据、电荷或偶极异常，需复核")
    h, l = eps[j - 1:j + 1]
    if l < h or abs(l - h - data["HOMO-LUMO gap / eV"]) > 1e-4: raise ValueError("能隙校验未通过")
    return dict(values=dict(homo_eV=h, lumo_eV=l, gap_eV=l - h, **({"mu": math.hypot(*mu) * 2.54174647} if charge == 0 else {})), charges=q, net=charge)
def xtb(smi):
    if not (exe := executable()): raise ValueError("xTB 尚未就绪")
    m = geometry(smi); charge = Chem.GetFormalCharge(m)
    with tempfile.TemporaryDirectory(prefix="ms-xtb-") as d:
        xyz = Chem.MolToXYZBlock(m).splitlines(); xyz[1] = "MolScreen"; Path(d, "m.xyz").write_text("\n".join(xyz) + "\n", encoding="ascii")
        env = dict(os.environ, OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="1", MKL_NUM_THREADS="1", XTBHOME=d, HOME=d, TEMP=d, TMP=d)
        xtb_share = exe.parents[1] / "share" / "xtb"
        if xtb_share.is_dir(): env["XTBPATH"] = str(xtb_share)
        r = subprocess.run([str(exe), "m.xyz", "--gfn", "2", "--sp", "--json", "--chrg", str(charge), "--uhf", "0"], stdin=subprocess.DEVNULL, capture_output=True, cwd=d, env=env, timeout=15, **_NO_WIN)
        if r.returncode or b"normal termination of xtb" not in r.stderr + r.stdout or Path(d, "NOT_CONVERGED").exists(): raise ValueError("xTB 单点未收敛")
        raw = Path(d, "xtbout.json").read_text(encoding="utf8", errors="replace")
        return extract(json.loads("\n".join(ln for ln in raw.splitlines() if not ln.strip().startswith('"program call"'))), m.GetNumAtoms(), charge)
def compute(home, smiles):
    if not executable(): raise ValueError("xTB 未就绪，请检查计算策略")
    if not slot.acquire(False): raise ValueError("快速计算忙，请稍后继续")
    try:
        rows, until = [], time.monotonic() + 8
        with closing(sqlite3.connect(home / "fast-v1.sqlite3", timeout=5)) as db:
            db.execute(_SP_DDL)
            for smi in smiles[:24]:
                if (row := _db_get(db, smi)) is None:
                    if (row := _shared_get(smi)) is not None:
                        if "error" not in row: _db_put(db, smi, row)
                    elif (res := _run_safe(smi, "单点计算失败或超时"))[1]: row = res[0]; _db_put(db, smi, row); _shared_put(smi, row)
                    else: row = res[0]
                rows.append(row)
                if time.monotonic() >= until: break
        return rows
    finally: slot.release()
