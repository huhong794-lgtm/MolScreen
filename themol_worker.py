"""Read existing THEMol results in an HPC job. Python >=3.10, h5py and RDKit."""
import hashlib
import json
import os
import sys
import tempfile
from contextlib import ExitStack
from pathlib import Path
from urllib.request import urlopen

import dft_reference as ref

def _sha256_file(inp):
    if hasattr(hashlib, "file_digest"): return hashlib.file_digest(inp, "sha256").hexdigest()
    h = hashlib.sha256()
    for chunk in iter(lambda: inp.read(1024 * 1024), b""): h.update(chunk)
    return h.hexdigest()

def open_shard(filename, folder, stack):
    import h5py
    number=int(filename.removeprefix("mbis_").removesuffix(".h5"))
    if not 0<=number<len(ref.SHARDS) or filename!=f"mbis_{number}.h5":
        raise ValueError("Unknown THEMol MBIS shard")
    dest=folder/filename
    if not dest.exists():
        with tempfile.NamedTemporaryFile(dir=folder,delete=False) as output:
            tmp=Path(output.name)
        try:
            with urlopen(ref.HUB+"MBIS/"+filename,timeout=90) as resp, tmp.open("wb") as out:
                if resp.status!=200 or resp.headers.get("Content-Range"):
                    raise ValueError("Expected complete HDF5 response")
                import shutil
                shutil.copyfileobj(resp,out,1024*1024)
            with tmp.open("rb") as inp:
                if _sha256_file(inp)!=ref.SHARDS[number]:
                    raise ValueError("THEMol shard SHA-256 mismatch")
            os.replace(tmp,dest)
        finally: tmp.unlink(missing_ok=True)
    else:
        with dest.open("rb") as inp:
            if _sha256_file(inp)!=ref.SHARDS[number]:
                raise ValueError("THEMol mirror SHA-256 mismatch")
    return stack.enter_context(h5py.File(dest,"r"))

def run(tasks, path):
    default_dir=Path(os.environ.get("MOLSCREEN_DATA_DIR") or (Path(__file__).resolve().parent/"data"))/"themol-cache"
    folder=Path(os.environ.get("MOLSCREEN_THEMOL_DIR",str(default_dir)))
    folder.mkdir(parents=True,exist_ok=True)
    handles={}
    with ExitStack() as stack, open(tasks,encoding="utf8") as inp, open(path,"w",encoding="utf8") as out:
        for line in inp:
            t=json.loads(line)
            r=t["reference"]
            if not ref.supports(t) or r.get("subset")!="MBIS" or r.get("revision")!=ref.REVISION:
                raise ValueError("Incompatible THEMol task")
            name=r["file"]
            if name not in handles: handles[name]=open_shard(name,folder,stack)
            s,charge=ref.hdf_values(handles[name][r["uuid"]])
            receipt={k:t[k] for k in ("version","task_id","molecule_id","field","unit")}
            receipt["method"]=f"{ref.PROTOCOL}/MBIS/{name}/{r['uuid']}/mbis_info/atomic_charge"
            if s!=t["smiles"] and (not ref.structure(s)[0] or ref.structure(s)[0]!=ref.structure(t["smiles"])[0]):
                receipt.update(status="error",error="THEMol UUID 对应的分子结构不匹配")
            elif charge is None: receipt.update(status="error",error="参考结构不含氧")
            else: receipt.update(status="ok",value=charge)
            out.write(json.dumps(receipt,ensure_ascii=False,allow_nan=False)+"\n")

if __name__=="__main__":
    run(*sys.argv[1:])
