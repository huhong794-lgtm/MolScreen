"""Local Quantum Chemistry Vault (QC Vault)."""
import json, math, os, re, sqlite3, sys, threading, time
from contextlib import closing
from contextvars import ContextVar
from functools import lru_cache
from pathlib import Path

user_database = ContextVar("user_database", default=None)
BASE = Path(__file__).resolve().parent
if str(BASE / "runtime") not in sys.path: sys.path.insert(0, str(BASE / "runtime"))
import quantum_plus as qp

DATABASE = Path(os.environ.get("MOLSCREEN_DATA_DIR") or (BASE / "data")) / "qc-vault.sqlite"
DEFAULT_PROTOCOL = "B3LYP/6-31G(d) Opt"
HARTREE_TO_EV = 27.211386245988
KCAL_PER_HARTREE = 627.5094740631
EV_TO_KCAL = KCAL_PER_HARTREE / HARTREE_TO_EV
ION_SPECS = {
    "Li+":  {"symbol": "Li", "charge": 1, "mult": 1, "dist_ang": 1.92, "label": "Li⁺"},
    "Na+":  {"symbol": "Na", "charge": 1, "mult": 1, "dist_ang": 2.26, "label": "Na⁺"},
    "K+":   {"symbol": "K",  "charge": 1, "mult": 1, "dist_ang": 2.66, "label": "K⁺"},
    "Zn2+": {"symbol": "Zn", "charge": 2, "mult": 1, "dist_ang": 2.02, "label": "Zn²⁺"},
    "Mg2+": {"symbol": "Mg", "charge": 2, "mult": 1, "dist_ang": 1.98, "label": "Mg²⁺"},
}
_ION_ALIASES = {k: ion for ion, s in ION_SPECS.items() for k in (s["symbol"].lower(), ion.lower(), f"{s['symbol'].lower()}{s['charge']}+", f"{s['symbol'].lower()}{'+' * s['charge']}")}
VAULT_FIELDS = {"homo", "homo_eV", "lumo", "lumo_eV", "gap", "gap_eV", "mu", "scf_energy", "esp_min", "esp_max", "binding_energy"}
_INIT_LOCK, _INITIALIZED = threading.Lock(), set()

DDL = """
CREATE TABLE IF NOT EXISTS extra_qc(smiles TEXT,proto TEXT,field TEXT,value REAL,method TEXT,PRIMARY KEY(smiles,proto,field));
CREATE TABLE IF NOT EXISTS qc_molecule (smiles_key TEXT NOT NULL, proto_key TEXT NOT NULL, protocol TEXT NOT NULL, method TEXT NOT NULL, scf_h REAL, homo_h REAL, lumo_h REAL, gap_h REAL, mu_debye REAL, esp_min_kcal REAL, esp_max_kcal REAL, opt_xyz TEXT, esp_min_xyz TEXT, charge INTEGER, mult INTEGER, updated_at REAL NOT NULL, PRIMARY KEY (smiles_key, proto_key));
CREATE TABLE IF NOT EXISTS qc_binding (smiles_key TEXT NOT NULL, proto_key TEXT NOT NULL, ion TEXT NOT NULL, bind_kcal REAL NOT NULL, complex_h REAL, ion_h REAL, complex_xyz TEXT, method TEXT NOT NULL, updated_at REAL NOT NULL, PRIMARY KEY (smiles_key, proto_key, ion));
CREATE TABLE IF NOT EXISTS qc_ion_energy (sp_key TEXT NOT NULL, ion TEXT NOT NULL, energy_h REAL NOT NULL, method TEXT NOT NULL, updated_at REAL NOT NULL, PRIMARY KEY (sp_key, ion));
CREATE TABLE IF NOT EXISTS qc_stats (key TEXT PRIMARY KEY, value INTEGER NOT NULL DEFAULT 0);
"""

def _upsert_sql(table, pk, req, coal=()):
    cols = (*pk, *req, *coal)
    updates = [*(f"{c}=excluded.{c}" for c in req), *(f"{c}=COALESCE(excluded.{c},{table}.{c})" for c in coal)]
    return f"INSERT INTO {table}({','.join(cols)}) VALUES ({','.join(['?'] * len(cols))}) ON CONFLICT({','.join(pk)}) DO UPDATE SET {','.join(updates)}"

_MOL_OPT = ("scf_h", "homo_h", "lumo_h", "gap_h", "mu_debye", "esp_min_kcal", "esp_max_kcal", "opt_xyz", "esp_min_xyz", "charge", "mult")
_MOL_UPSERT = _upsert_sql("qc_molecule", ("smiles_key", "proto_key"), ("protocol", "method", "updated_at"), _MOL_OPT)
_BIND_UPSERT = _upsert_sql("qc_binding", ("smiles_key", "proto_key", "ion"), ("bind_kcal", "method", "updated_at"), ("complex_h", "ion_h", "complex_xyz"))
_ION_UPSERT = _upsert_sql("qc_ion_energy", ("sp_key", "ion"), ("energy_h", "method", "updated_at"))
_HIT_SQL = "INSERT INTO qc_stats(key, value) VALUES ('hits', 1) ON CONFLICT(key) DO UPDATE SET value=value+1"
_SP_DROP = ("opt", "freq", "pop", "geom", "nosymm", "output")
_FIELD_SPECS = {
    "homo": ("homo_h", "h", False), "homo_eV": ("homo_h", "h", True), "lumo": ("lumo_h", "h", False),
    "lumo_eV": ("lumo_h", "h", True), "gap": ("gap_h", "h", False), "gap_eV": ("gap_h", "h", True),
    "scf_energy": ("scf_h", "h", False), "mu": ("mu_debye", "raw", False), "esp_min": ("esp_min_kcal", "kcal", False), "esp_max": ("esp_max_kcal", "kcal", False),
}

def _ensure_db(db_path=None):
    target = Path(db_path or user_database.get() or DATABASE).resolve()
    if target in _INITIALIZED and target.is_file(): return target
    with _INIT_LOCK:
        target.parent.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(target, timeout=30)) as db, db:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript(DDL)
        _INITIALIZED.add(target)
    return target
def connect(db_path=None):
    db = sqlite3.connect(_ensure_db(db_path), timeout=30)
    db.row_factory = sqlite3.Row
    return db
def _qone(db_path, sql, params):
    with closing(connect(db_path)) as db: return db.execute(sql, params).fetchone()
def _bump_hits(db):
    with db: db.execute(_HIT_SQL)

@lru_cache(maxsize=8192)
def canonical_smiles(smiles):
    if not smiles or not str(smiles).strip(): return None
    try: from rdkit import Chem
    except ImportError: return str(smiles).strip()
    if (mol := Chem.MolFromSmiles(str(smiles).strip())) is None: return None
    for atom in mol.GetAtoms(): atom.SetAtomMapNum(0)
    return Chem.MolToSmiles(Chem.RemoveHs(mol), isomericSmiles=True)
def normalize_ion(raw_ion):
    s = (raw_ion or "Li+").strip()
    if (norm := _ION_ALIASES.get(s.lower(), s)) not in ION_SPECS: raise ValueError(f"不支持的配位离子 {raw_ion!r}（支持 {', '.join(ION_SPECS)}）")
    return norm
def _strip_route(protocol):
    raw = (protocol or "").strip()
    if not raw or raw == "DEMO_UNCONFIGURED": raw = DEFAULT_PROTOCOL
    route = raw.lstrip("#").strip()
    return raw, (route[2:].strip() if route.lower().startswith(("p ", "n ", "t ")) else route)
def normalize_protocol(protocol):
    raw, route = _strip_route(protocol)
    return " ".join(sorted(tok.lower() for tok in re.split(r"\s+", route) if tok)), raw
def sp_model_key(protocol):
    """Strip Opt / Freq / Pop keywords so single-ion energies share the same electronic Hamiltonian."""
    kept = [tok for tok in re.split(r"\s+", _strip_route(protocol)[1]) if tok and not tok.lower().startswith(_SP_DROP)]
    return (" ".join(sorted(t.lower() for t in kept)), " ".join(kept)) if kept else ("b3lyp/6-31g(d)", "B3LYP/6-31G(d)")
def supports(rule): return rule.get("source") == "external" and rule.get("field") in VAULT_FIELDS | qp.FIELDS
def _convert_energy_from_hartree(val_h, unit, default_ev=False):
    if val_h is None: return None
    v = float(val_h)
    return v if unit == "Hartree" else (v * KCAL_PER_HARTREE if unit == "kcal/mol" else (v * HARTREE_TO_EV if (unit == "eV" or default_ev) else v))
def _convert_from_kcal(val_kcal, unit):
    if val_kcal is None: return None
    v = float(val_kcal)
    return v / EV_TO_KCAL if unit == "eV" else (v / KCAL_PER_HARTREE if unit == "Hartree" else v)

def lookup(rule, attrs, db_path=None):
    """Look up a cached QC property for (smiles, protocol[, ion])."""
    if not supports(rule): return None, None
    if not (skey := canonical_smiles((attrs.get("smiles") or attrs.get("mapped_isomeric_smiles") or "").strip())): return None, "SMILES 无法解析"
    params, field, unit = rule.get("params") or {}, rule["field"], rule.get("unit", "")
    pkey = normalize_protocol(params.get("protocol"))[0]
    with closing(connect(db_path)) as db:
        if field in qp.SPECIAL: return None, None
        if field in qp.FIELDS:
            row = db.execute("SELECT value,method FROM extra_qc WHERE smiles=? AND proto=? AND field=?", (skey, pkey, field)).fetchone()
            return ((row[0], "QC-Vault@" + row[1]), None) if row else (None, None)
        if field == "binding_energy":
            try: ion = normalize_ion(params.get("ion", "Li+"))
            except ValueError as exc: return None, str(exc)
            row = db.execute("SELECT bind_kcal, method FROM qc_binding WHERE smiles_key=? AND proto_key=? AND ion=?", (skey, pkey, ion)).fetchone()
            if not row or row["bind_kcal"] is None: return None, None
            _bump_hits(db)
            return (_convert_from_kcal(row["bind_kcal"], unit), f"QC-Vault@{row['method']} [{ion}]"), None
        row = db.execute("SELECT * FROM qc_molecule WHERE smiles_key=? AND proto_key=?", (skey, pkey)).fetchone()
        spec = _FIELD_SPECS.get(field) if row else None
        if not spec or row[spec[0]] is None: return None, None
        col, kind, force_ev = spec
        val = (_convert_energy_from_hartree(row[col], "eV" if force_ev else unit, default_ev=force_ev)
               if kind == "h" else (_convert_from_kcal(row[col], unit) if kind == "kcal" else float(row[col])))
        if val is None or not math.isfinite(val): return None, None
        _bump_hits(db)
        return (val, f"QC-Vault@{row['method']}"), None

def get_molecule_record(smiles, protocol, db_path=None):
    if not (skey := canonical_smiles(smiles)): return None
    row = _qone(db_path, "SELECT * FROM qc_molecule WHERE smiles_key=? AND proto_key=?", (skey, normalize_protocol(protocol)[0]))
    return dict(row) if row else None
def get_ion_energy(protocol, ion, db_path=None):
    row = _qone(db_path, "SELECT energy_h, method FROM qc_ion_energy WHERE sp_key=? AND ion=?", (sp_model_key(protocol)[0], normalize_ion(ion)))
    return (float(row["energy_h"]), row["method"]) if row else None
def store_ion_energy(protocol, ion, energy_h, method, db_path=None):
    with closing(connect(db_path)) as db, db: db.execute(_ION_UPSERT, (sp_model_key(protocol)[0], normalize_ion(ion), float(energy_h), method, time.time()))
def _fin(mapping, key): return float(v) if (v := mapping.get(key)) is not None and math.isfinite(float(v)) else None

def store_bundle(smiles, protocol, bundle, method="", db_path=None):
    """Persist a multi-property QC bundle returned by Gaussian/Multiwfn."""
    if not isinstance(bundle, dict) or not bundle or not (skey := canonical_smiles(smiles)): return
    pkey, raw_proto = normalize_protocol(bundle.get("protocol") or protocol)
    now, meth = time.time(), (bundle.get("method") or method or f"Gaussian ({raw_proto})").strip()
    scf_h, homo_h, lumo_h, gap_h, mu_debye, esp_min_kcal, esp_max_kcal = (_fin(bundle, k) for k in _MOL_OPT[:7])
    if gap_h is None and homo_h is not None and lumo_h is not None: gap_h = lumo_h - homo_h
    opt_xyz, raw_xyz = bundle.get("opt_xyz"), bundle.get("esp_min_xyz")
    esp_min_xyz = json.dumps(raw_xyz) if isinstance(raw_xyz, (list, tuple)) else raw_xyz
    charge, mult = (int(bundle[k]) if bundle.get(k) is not None else None for k in ("charge", "mult"))
    has_mol = any(x is not None for x in (scf_h, homo_h, lumo_h, gap_h, mu_debye, esp_min_kcal, esp_max_kcal, opt_xyz))
    with closing(connect(db_path)) as db, db:
        if isinstance(bundle.get("extra_qc"), dict):
            data = {k: float(v) for k, v in bundle["extra_qc"].items() if k in qp.FIELDS - qp.SPECIAL and type(v) in (int, float) and math.isfinite(v)}
            db.executemany("INSERT OR REPLACE INTO extra_qc VALUES(?,?,?,?,?)", [(skey, pkey, k, v, meth) for k, v in data.items()])
            if "vip" in data or "vea" in data:
                both = dict(db.execute("SELECT field,value FROM extra_qc WHERE smiles=? AND proto=? AND field IN ('vip','vea')", (skey, pkey)))
                db.execute("DELETE FROM extra_qc WHERE smiles=? AND proto=? AND field IN ('hardness','softness','electronegativity','electrophilicity')", (skey, pkey))
                db.executemany("INSERT OR REPLACE INTO extra_qc VALUES(?,?,?,?,?)", [(skey, pkey, k, v, "ΔSCF · " + raw_proto) for k, v in qp.derive(both).items() if k in qp.DERIVED])
        if has_mol:
            db.execute(_MOL_UPSERT, (skey, pkey, raw_proto, meth, now, scf_h, homo_h, lumo_h, gap_h, mu_debye, esp_min_kcal, esp_max_kcal, opt_xyz, esp_min_xyz, charge, mult))
        if isinstance(bundle.get("bindings"), dict):
            for raw_ion, b in bundle["bindings"].items():
                if isinstance(b, dict) and b.get("bind_kcal") is not None:
                    db.execute(_BIND_UPSERT, (skey, pkey, normalize_ion(raw_ion), float(b["bind_kcal"]), b.get("method") or meth, now,
                                              float(b["complex_h"]) if b.get("complex_h") is not None else None,
                                              float(b["ion_h"]) if b.get("ion_h") is not None else None, b.get("complex_xyz")))

def vault_summary(db_path=None):
    target = _ensure_db(db_path)
    with closing(connect(target)) as db:
        mol_n, orb_n, mu_n, esp_n = (int(x) for x in db.execute(
            "SELECT count(*), COALESCE(SUM(homo_h IS NOT NULL OR lumo_h IS NOT NULL),0), COALESCE(SUM(mu_debye IS NOT NULL),0), COALESCE(SUM(esp_min_kcal IS NOT NULL OR esp_max_kcal IS NOT NULL),0) FROM qc_molecule"
        ).fetchone())
        bind_n, hits_row = db.execute("SELECT count(*) FROM qc_binding").fetchone()[0], db.execute("SELECT value FROM qc_stats WHERE key='hits'").fetchone()
    sh = {}
    try:
        import shared_dft
        sh = shared_dft.shared_summary(target.parent)
    except Exception: sh = {}
    own_props = orb_n * 3 + mu_n + esp_n * 2 + bind_n
    sh_mols, sh_props = sh.get("sharedMoleculeCount", 0), sh.get("sharedPropertyCount", 0)
    return {"moleculeCount": mol_n + sh_mols, "orbitalCount": orb_n + sh.get("sharedOrbitalCount", 0),
            "dipoleCount": mu_n + sh.get("sharedDipoleCount", 0), "espCount": esp_n + sh.get("sharedEspCount", 0),
            "surfaceEspCount": sh.get("sharedSurfaceEspCount", 0), "bindingCount": bind_n + sh.get("sharedBindingCount", 0),
            "propertyCount": own_props + sh_props, "personalMoleculeCount": mol_n,
            "sharedMoleculeCount": sh_mols, "sharedPropertyCount": sh_props,
            "globalHits": int(hits_row[0]) if hits_row else 0,
            "dbSizeMB": round((target.stat().st_size / 1e6 if target.is_file() else 0.0) + sh.get("sharedSizeMB", 0.0), 2),
            "path": str(target), "defaultProtocol": DEFAULT_PROTOCOL, "ions": list(ION_SPECS.keys())}
