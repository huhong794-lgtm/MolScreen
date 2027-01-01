"""Local UMA only (persistent warm worker + conformer cache). Never publish MLIP outputs as quantum results."""
import atexit, json, math, os, queue, sqlite3, subprocess, sys, threading, time
from contextlib import closing, suppress
from pathlib import Path
from rdkit import Chem
from rdkit.Chem import AllChem

_DATA_DIR = Path(os.environ.get("MOLSCREEN_DATA_DIR") or (Path(__file__).resolve().parent / "data"))
ROOT = Path(os.environ.get("MOLSCREEN_UMA_DIR") or (_DATA_DIR / "uma"))
_NO_WIN = {"creationflags": 0x08000000} if os.name == "nt" else {}
MODEL = ROOT / "uma-s-1p2p1.pt"
HASH = "b2673b85037b075674c25f55c34ffe1ff1e15db924be977b10a184765df0d5ce"
CACHE_DB = _DATA_DIR / "uma-cache.sqlite3"
slot = threading.BoundedSemaphore(1)
_cache_lock, _cache_ready = threading.Lock(), False
_uma_proc, _uma_q, _uma_last = None, None, 0.0
_UMA_IDLE_SEC = 1800

def _stop_uma():
    global _uma_proc, _uma_q
    p, _uma_proc, _uma_q = _uma_proc, None, None
    if p and p.poll() is None:
        try: p.terminate(); p.wait(timeout=3)
        except Exception:
            try: p.kill()
            except Exception: pass
atexit.register(_stop_uma)

def _uma_warm_call(payload_str, timeout):
    global _uma_proc, _uma_q, _uma_last
    if _uma_proc is not None and (_uma_proc.poll() is not None or (time.monotonic() - _uma_last > _UMA_IDLE_SEC)):
        _stop_uma()
    if _uma_proc is None:
        p = subprocess.Popen(
            [sys.executable, "-I", "-B", str(ROOT / "runtime.py"), "--serve"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            text=True, encoding="utf8", errors="replace", bufsize=1, cwd=str(ROOT), **_NO_WIN,
        )
        q = queue.Queue()
        def _reader(stream, out_q):
            try:
                for ln in stream: out_q.put(ln)
            finally: out_q.put(None)
        threading.Thread(target=_reader, args=(p.stdout, q), daemon=True).start()
        try:
            hello = q.get(timeout=timeout)
            if not hello or not json.loads(hello).get("ready"): raise ValueError("UMA worker init failed")
        except Exception:
            try: p.kill()
            except Exception: pass
            raise
        _uma_proc, _uma_q = p, q
    try:
        _uma_proc.stdin.write(payload_str + "\n")
        _uma_proc.stdin.flush()
        raw = _uma_q.get(timeout=timeout)
        if not raw: raise ValueError("UMA worker closed")
        msg = json.loads(raw)
        if not msg.get("ok"): raise ValueError(msg.get("error") or "UMA error")
        _uma_last = time.monotonic()
        return msg["result"]
    except Exception:
        _stop_uma()
        raise

def _cache_conn():
    global _cache_ready
    CACHE_DB.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(CACHE_DB, timeout=5)
    if not _cache_ready:
        with _cache_lock:
            if not _cache_ready:
                db.executescript("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS screen (hash TEXT, smi TEXT, result TEXT, PRIMARY KEY(hash, smi));")
                _cache_ready = True
    return db

def _cache_get(smi):
    try:
        with closing(_cache_conn()) as db:
            row = db.execute("SELECT result FROM screen WHERE hash=? AND smi=?", (HASH, smi)).fetchone()
            return json.loads(row[0]) if row else None
    except (sqlite3.Error, ValueError, OSError): return None

def _cache_put(smi, rows):
    with suppress(sqlite3.Error, ValueError, OSError), _cache_lock, closing(_cache_conn()) as db:
        with db: db.execute("INSERT OR REPLACE INTO screen VALUES(?,?,?)", (HASH, smi, json.dumps(rows, allow_nan=False)))

def status():
    try:
        if not MODEL.is_file(): return "pending"
        if not (ROOT / "runtime.py").is_file(): return "unverified"
        stat = MODEL.stat()
        mark = json.loads((ROOT / "ready.json").read_text(encoding="utf-8"))
        if mark["identity"] == [stat.st_size, stat.st_mtime_ns, HASH] and mark["task"] == "omol" and mark["test"] == "H2O":
            return "ready"
    except (OSError, ValueError, KeyError, TypeError): pass
    return "unverified"

def molecule(smiles):
    mol = Chem.MolFromSmiles(smiles)
    if (not mol or not 1 <= mol.GetNumHeavyAtoms() <= 32 or len(Chem.GetMolFrags(mol)) != 1
        or any(a.GetFormalCharge() or a.GetNumRadicalElectrons() or a.GetAtomicNum() not in (1, 6, 7, 8, 9, 14, 15, 16, 17, 35, 53) for a in mol.GetAtoms())):
        raise ValueError("UMA 当前仅处理单一中性闭壳层分子，至多 32 个重原子，限 H/C/N/O/F/Si/P/S/Cl/Br/I")
    return Chem.AddHs(mol)

def infer(mol, coords, relax=False, runner=subprocess.run):
    if status() != "ready": raise ValueError("Meta UMA 尚未通过本机验证")
    if not slot.acquire(False): raise ValueError("UMA 正在计算，请稍后再试")
    try:
        payload = json.dumps(dict(symbols=[a.GetSymbol() for a in mol.GetAtoms()], coords=coords, relax=relax), allow_nan=False)
        timeout = 150 if relax else 90
        if runner is subprocess.run:
            result = _uma_warm_call(payload, timeout=timeout)
        else:
            p = runner([sys.executable, "-I", "-B", str(ROOT / "runtime.py")], input=payload, text=True,
                       capture_output=True, cwd=str(ROOT), timeout=timeout, **_NO_WIN)
            if p.returncode: raise ValueError()
            result = json.loads(p.stdout.strip().splitlines()[-1])
        if not isinstance(result, list) or len(result) != len(coords): raise ValueError()
        for row in result:
            if not math.isfinite(row["energy"]) or not math.isfinite(row["force"]) or row["force"] < 0: raise ValueError()
        return result
    except (subprocess.SubprocessError, OSError, ValueError, KeyError, IndexError, TypeError, OverflowError, queue.Empty):
        raise ValueError("UMA 推理失败或超时，未写入 DFT 结果") from None
    finally: slot.release()

def prepare(smiles, lines, runner):
    # Small displacements only. Reject changes to atom order, bond topology or stereochemistry.
    mol = molecule(smiles)
    parts = [line.split() for line in lines]
    if [r[0] for r in parts] != [a.GetSymbol() for a in mol.GetAtoms()]: return None
    old = [[float(x) for x in r[1:]] for r in parts]
    row = infer(mol, [old], True, runner)[0]
    new = row["xyz"]
    if len(new) != len(old) or row["force"] > .10: return None
    for i, (x, y) in enumerate(zip(old, new)):
        if len(y) != 3 or not all(map(math.isfinite, y)) or math.dist(x, y) > .45: return None
        for j in range(i):
            before, after = math.dist(x, old[j]), math.dist(y, new[j])
            if mol.GetBondBetweenAtoms(i, j):
                if not .85 * before <= after <= 1.15 * before: return None
            elif after < min(before * .89, 1.45): return None
    def stereo(xyz):
        copy = Chem.Mol(mol)
        conf = Chem.Conformer(len(xyz))
        for i, pos in enumerate(xyz): conf.SetAtomPosition(i, pos)
        copy.AddConformer(conf, assignId=True)
        Chem.AssignStereochemistryFrom3D(copy, replaceExistingTags=True)
        return Chem.MolToSmiles(copy)
    if stereo(old) != stereo(new): return None
    return [f" {r[0]:<3s}  {x:14.8f}  {y:14.8f}  {z:14.8f}" for r, (x, y, z) in zip(parts, new)]

def screen(smiles):
    if status() != "ready": raise ValueError("Meta UMA 尚未通过本机验证")
    mol = molecule(smiles)
    canon = Chem.MolToSmiles(Chem.RemoveHs(mol), canonical=True, isomericSmiles=True)
    if (hit := _cache_get(canon)) is not None: return hit
    opts = AllChem.ETKDGv3()
    opts.randomSeed = 612; opts.maxIterations = 40; opts.pruneRmsThresh = .15; opts.numThreads = 1
    ids = list(AllChem.EmbedMultipleConfs(mol, numConfs=6, params=opts))
    mmff = AllChem.MMFFHasAllMoleculeParams(mol)
    if not mmff and not AllChem.UFFHasAllMoleculeParams(mol): raise ValueError("该结构不支持力场预优化")
    optimize = AllChem.MMFFOptimizeMolecule if mmff else AllChem.UFFOptimizeMolecule
    ids = [i for i in ids if optimize(mol, confId=i, maxIters=400) == 0]
    if not ids: raise ValueError("没有得到收敛的初始构象")
    rows = infer(mol, [mol.GetConformer(i).GetPositions().tolist() for i in ids])
    best = min(r["energy"] for r in rows)
    result = sorted([dict(id=i + 1, delta=round((r["energy"] - best) * 23.060548, 4), maxForce=round(r["force"], 4),
                          xyz=Chem.MolToXYZBlock(mol, confId=i)) for i, r in zip(ids, rows)], key=lambda r: r["delta"])
    _cache_put(canon, result)
    return result
