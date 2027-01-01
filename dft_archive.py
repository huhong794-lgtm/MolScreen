"""Private per-task Gaussian artifacts. Also ships in the standalone SSH bundle."""
import hashlib, os, re, tempfile, zipfile
from contextlib import contextmanager, suppress
from contextvars import ContextVar
from pathlib import Path
_active = ContextVar("gaussian_capture", default=None)
basic, extra, limit = ("job.gjf", "job.log"), ("job.chk", "complex.chk", "job.fchk", "Test.FChk", "test.fchk"), 2 * 1024 ** 3
_TID, _ENTRY = re.compile("[0-9a-f]{32}"), re.compile(r"[0-9]{2}/[A-Za-z.]+")
_regular = lambda e, allowed: bool(_ENTRY.fullmatch(e.filename)) and e.filename[3:] in allowed and ((e.external_attr >> 16) & 0o170000) in (0, 0o100000)
def target(root, tid):
    if not _TID.fullmatch(tid): raise ValueError("无效任务编号")
    return Path(root) / (tid + ".zip")
def checkpoints(archive): return (e for e in archive.infolist() if e.file_size and _regular(e, extra))
def inventory(path):
    if not path.is_file(): return []
    with zipfile.ZipFile(path) as archive: return [dict(name=f.filename, size=f.file_size) for f in checkpoints(archive)]
def digest(path):
    obj = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 ** 2), b""): obj.update(chunk)
    return dict(size=path.stat().st_size, sha256=obj.hexdigest())
@contextmanager
def capture(root, tid, keep=False):
    info = {}
    if not root or not _TID.fullmatch(tid): yield info; return
    dest, tmp, state = target(root, tid), None, {"n": 0, "keep": keep, "zip": None, "info": info}; token = _active.set(state)
    try:
        try:
            dest.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=dest.parent, suffix=".part", delete=False) as f: tmp = Path(f.name)
            state["zip"] = zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED, compresslevel=1)
        except OSError: info["error"] = True
        yield info
    finally:
        _active.reset(token)
        try:
            if z := state["zip"]:
                z.close()
                if z.namelist() and not info.get("error"): info.update(digest(tmp)); os.replace(tmp, dest)
        except (OSError, RuntimeError, ValueError, zipfile.LargeZipFile): info["error"] = True
        finally:
            if tmp:
                with suppress(OSError): tmp.unlink(missing_ok=True)
@contextmanager
def scratch(path):
    try: yield
    finally:
        if (state := _active.get()) and state["zip"]:
            state["n"] += 1; seen = set()
            try:
                for name in basic + (extra if state["keep"] else ()):
                    if (f := Path(path) / name).is_file() and not f.is_symlink() and f.stat().st_size and (lo := name.lower()) not in seen:
                        state["zip"].write(f, "%02d/%s" % (state["n"], name)); seen.add(lo)
            except (OSError, ValueError, RuntimeError, zipfile.LargeZipFile): state["info"]["error"] = True
def receive(root, tid, info, fetch):
    dest = target(root, tid)
    try:
        if not isinstance(info, dict) or info.get("error") or not 0 < int(info["size"]) <= limit: return False
        dest.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=dest.parent) as td:
            tmp = Path(td) / "job.zip"
            with tmp.open("wb") as out:
                if fetch(out) != 0: return False
            if digest(tmp) != info: return False
            with zipfile.ZipFile(tmp) as z:
                files, seen = z.infolist(), set()
                if not 1 <= len(files) <= 64 or sum(f.file_size for f in files) > limit * 4: return False
                for f in files:
                    if not _regular(f, basic + extra) or (lo := f.filename.lower()) in seen or f.compress_type not in (0, 8): return False
                    seen.add(lo)
                if z.testzip(): return False
            os.replace(tmp, dest); return True
    except Exception: return False
