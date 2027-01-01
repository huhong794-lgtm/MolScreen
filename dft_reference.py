"""Reuse oxygen charges from the pinned THEMol MBIS release, in elementary charges."""
import os, re, sqlite3, sys, threading
from contextlib import closing
from functools import lru_cache
from pathlib import Path
BASE, REVISION = Path(__file__).resolve().parent, "e029fa677b2638b29efa5930a1173d4e41abcab8"
FIELD, PROTOCOL = "themol_mbis_min_oxygen_charge", "THEMol/MBIS@" + REVISION
DATABASE, HUB = Path(os.environ.get("MOLSCREEN_DATA_DIR") or (BASE / "data")) / "releases" / "themol-mbis.sqlite", f"https://huggingface.co/datasets/ByteDance-Seed/THEMol/resolve/{REVISION}/"
SUBSETS = {"mbis": "MBIS", "hessian": "Hessian", "relax": "HessianRelax", "torsion": "TorsionScan", "torsion_relax": "TorsionScanRelax"}
SHARDS = (
    "c307229b4a7c47654a51203dbbf51e93951de817fa04ecd41cbb6603efc3d5a2", "d2a6b469fec5730626230244c98c56f28c77777d8932e8093837e8947a623452",
    "b10313baf25ecc9b2b98d03cc01d012353c719fb0f3837093d361b34133e913d", "b364c682c2d871951c80db3d0c5daac5aebfe6cc09596e29ed0a64e4d0adc557",
    "6bf24bcd99def7544e4875bee9a7a808abe2bb1b2120d81b9f36eb23f28f3549", "7b76913e297d8495d4d5ae019f69b5b42982a364fd8f13cc0bf202b4361de836",
    "3841f123e4445019d5f786b23024d7470abf6fdf5ce0678c47201e150dc47b7e", "aa7b3d568e282d1ac55ea0fdf6c6865e99dedc2a3e975b2892a1a3fa2a1f3766")
if str(BASE / "runtime") not in sys.path: sys.path.insert(0, str(BASE / "runtime"))
_local, _ro_db = threading.local(), lambda t=5: sqlite3.connect(DATABASE.as_uri() + "?mode=ro", uri=True, timeout=t)
def supports(rule): return rule["source"] == "external" and rule["field"] == FIELD and rule["unit"] == "e" and rule.get("params") == {"protocol": PROTOCOL}
def file_reference(attrs):
    filename, uid = attrs.get("h5_file"), attrs.get("uuid")
    if not isinstance(filename, str) or not isinstance(uid, str) or not re.fullmatch("[a-f0-9]{32}", uid): return None
    if not (m := re.fullmatch(r"(mbis|hessian|relax|torsion|torsion_relax)_([0-9]+)\.h5", filename)) or attrs.get("subset", (subset := SUBSETS[m[1]])) != subset: return None
    return dict(dataset="ByteDance-Seed/THEMol", revision=REVISION, subset=subset, uuid=uid, file=filename, url=f"{HUB}{subset}/{filename}")
@lru_cache(maxsize=4096)
def structure(smiles):
    try: from rdkit import Chem
    except ImportError as exc: raise ValueError("匹配 THEMol 分子需要 RDKit，请执行 pip install rdkit") from exc
    if (mol := Chem.MolFromSmiles(smiles)) is None: return None, False
    for atom in mol.GetAtoms(): atom.SetAtomMapNum(0)
    mol = Chem.RemoveHs(mol); return Chem.MolToSmiles(mol, isomericSmiles=True), any(a.GetAtomicNum() == 8 for a in mol.GetAtoms())
def initialize(path):
    with closing(sqlite3.connect(path)) as db, db:
        db.executescript("CREATE TABLE IF NOT EXISTS reference(uuid TEXT PRIMARY KEY, smiles TEXT NOT NULL, charge REAL NOT NULL, shard TEXT NOT NULL); CREATE INDEX IF NOT EXISTS by_structure ON reference(smiles);")
def lookup(attrs):
    key, oxygen = structure(attrs.get("smiles") or attrs.get("mapped_isomeric_smiles") or "")
    if not key: return None, "SMILES 无法解析"
    if not oxygen: return None, "分子不含氧，氧原子电荷无定义"
    if not DATABASE.is_file(): return None, None
    if not hasattr(_local, "db"): _local.db = _ro_db(30)
    uid = attrs.get("uuid")
    rows = _local.db.execute(*(("SELECT uuid,charge,shard FROM reference WHERE uuid=? AND smiles=?", (uid, key)) if uid and (attrs.get("subset") == "MBIS" or str(attrs.get("h5_file", "")).startswith("mbis_"))
                               else ("SELECT uuid,charge,shard FROM reference WHERE smiles=? LIMIT 2", (key,)))).fetchall()
    if len(rows) != 1: return None, None
    uid, value, shard = rows[0]; return (value, f"{PROTOCOL}/MBIS/{shard}/{uid}/mbis_info/atomic_charge"), None
def reference_count():
    if not DATABASE.is_file(): return 0
    try:
        with closing(_ro_db()) as db: return db.execute("SELECT count(*) FROM reference").fetchone()[0]
    except sqlite3.Error: return 0
def hdf_values(group):
    import numpy as np; smiles = group["mapped_isomeric_smiles"].asstr()[()]
    if not isinstance(smiles, str): smiles = smiles.item()
    atoms, charges = group["atomic_numbers"][()].reshape(-1), group["mbis_info/atomic_charge"][()].reshape(-1)
    if atoms.shape != charges.shape or not np.isfinite(charges).all(): raise ValueError("MBIS 原子列表与电荷数组不一致或含无效数值")
    oxygen = charges[atoms == 8]; return smiles, float(oxygen.min()) if oxygen.size else None
def records(binary, part):
    import h5py; shard = f"mbis_{part}.h5"
    with h5py.File(binary, "r") as h, closing(sqlite3.connect(DATABASE, timeout=120)) as cache:
        cache.execute("PRAGMA journal_mode=WAL"); candidates, values = [], []
        def flush():
            with cache: cache.executemany("INSERT OR IGNORE INTO reference VALUES (?,?,?,?)", values)
            yield from candidates; candidates.clear(); values.clear()
        for uid, g in h.items():
            smiles, charge = hdf_values(g); key, oxygen = structure(smiles)
            if key and oxygen and charge is not None: values.append((uid, key, charge, shard))
            candidates.append(dict(id=uid, uuid=uid, smiles=smiles, h5_file=shard, subset="MBIS"))
            if len(candidates) == 500: yield from flush()
        yield from flush()
