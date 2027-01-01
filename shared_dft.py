"""Local numerical DFT cache index + optional read-only external DFT geometry accelerator."""
import hashlib, json, logging, math, os, sqlite3, threading, time
from contextlib import closing, contextmanager
from pathlib import Path
import qc_vault as qc

EXTRA_ESP = ("esp_range", "esp_avg", "mpi", "esp_pos_area", "esp_neg_area", "esp_area", "esp_neg_fraction", "esp_variance", "esp_balance")
FIELDS = {
    "homo": "homo_h", "lumo": "lumo_h", "gap": "gap_h", "scf_energy": "scf_h",
    "esp_min": "esp_min_kcal", "esp_max": "esp_max_kcal", "mu": "mu_debye", "binding_energy": "bind_kcal",
    **{f: f for f in EXTRA_ESP},
}
_ESP_UNITS = {
    "esp_range": ("kcal/mol",), "esp_avg": ("kcal/mol",), "mpi": ("kcal/mol",),
    "esp_pos_area": ("Å²", "A^2"), "esp_neg_area": ("Å²", "A^2"), "esp_area": ("Å²", "A^2"),
    "esp_neg_fraction": ("1",), "esp_variance": ("(kcal/mol)²",), "esp_balance": ("1",),
}
DEFAULTS = dict(contribute=True, reuse=True, checkpoints=True)
_SCHEMA = ("PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS preferences(owner TEXT PRIMARY KEY, contribute INTEGER, reuse INTEGER, checkpoints INTEGER); "
           "CREATE TABLE IF NOT EXISTS results(k BLOB, field TEXT, owner TEXT, value REAL, PRIMARY KEY(k,field,owner)); CREATE INDEX IF NOT EXISTS by_owner ON results(owner);")
_FARADAY_DB = Path(os.environ.get("MOLSCREEN_FARADAY_DB") or (Path(os.environ.get("MOLSCREEN_DATA_DIR") or (Path(__file__).resolve().parent / "data")) / "faraday_pubchem_dft" / "faraday_pubchem_mw300_dft.sqlite3"))
_SUM_LOCK, _SUM_CACHE = threading.Lock(), {}

def index(home): return home.parent.parent / "shared-dft.sqlite3" if home.parent.name == "members" and home.name.isdecimal() else None
@contextmanager
def connection(home, create=False):
    if not (path := index(home)) or (not create and not path.is_file()): yield None; return
    with closing(sqlite3.connect(path, timeout=8)) as db, db:
        if create: db.executescript(_SCHEMA)
        yield db
def prefs(home):
    with connection(home, True) as db:
        row = db.execute("SELECT contribute,reuse,checkpoints FROM preferences WHERE owner=?", (home.name,)).fetchone()
        return dict(dict(zip(DEFAULTS, map(bool, row))) if row else DEFAULTS, contributed=db.execute("SELECT count(*) FROM results WHERE owner=?", (home.name,)).fetchone()[0])
def admin_status(home): s = prefs(home); s.pop("checkpoints"); return s
def keep(home):
    try:
        with connection(home) as db:
            return bool(row[0]) if db and (row := db.execute("SELECT checkpoints FROM preferences WHERE owner=?", (home.name,)).fetchone()) else DEFAULTS["checkpoints"]
    except sqlite3.Error: return False
def key(smiles, protocol, ion=""): return hashlib.sha256("\0".join((smiles, protocol, ion)).encode()).digest()
def insert(db, owner, smiles, protocol, values, ion=""):
    k = key(smiles, protocol, ion)
    for f in FIELDS.values():
        if (f == "bind_kcal") == bool(ion) and type(v := values.get(f)) in (float, int) and math.isfinite(v):
            db.execute("INSERT OR REPLACE INTO results VALUES(?,?,?,?)", (k, f, owner, float(v)))
def personal(home, options):
    if set(options) != {"checkpoints"} or type(options["checkpoints"]) != bool: raise ValueError()
    with connection(home, True) as db: db.execute("INSERT INTO preferences VALUES(?,1,1,?) ON CONFLICT(owner) DO UPDATE SET checkpoints=excluded.checkpoints", (home.name, options["checkpoints"]))
    return {"checkpoints": keep(home)}
def configure(home, options):
    historical = options.pop("historical", False) is True
    if set(options) != {"contribute", "reuse"} or any(type(v) != bool for v in options.values()): raise ValueError("偏好设置无效")
    with connection(home, True) as db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("INSERT INTO preferences VALUES(?,?,?,1) ON CONFLICT(owner) DO UPDATE SET contribute=excluded.contribute,reuse=excluded.reuse", (home.name, options["contribute"], options["reuse"]))
        if not options["contribute"]: db.execute("DELETE FROM results WHERE owner=?", (home.name,))
        elif historical and (home / "gaussian.sqlite3").is_file():
            with closing(sqlite3.connect((home / "gaussian.sqlite3").as_uri() + "?mode=ro", uri=True)) as src:
                src.row_factory = sqlite3.Row
                for table in ("qc_molecule", "qc_binding"):
                    for row in src.execute("SELECT * FROM " + table): r = dict(row); insert(db, home.name, r["smiles_key"], r["proto_key"], r, r.get("ion", ""))
    _SUM_CACHE.clear()
    return admin_status(home)
def publish(home, task, result):
    bundle = result.get("qc_bundle")  # Called only from platform-controlled workers, never uploaded receipts.
    if result.get("status") != "ok" or not isinstance(bundle, dict) or not index(home): return
    try:
        with connection(home, True) as db:
            db.execute("BEGIN IMMEDIATE")
            if db.execute("SELECT 1 FROM preferences WHERE owner=? AND contribute=0", (home.name,)).fetchone(): return
            smiles, protocol = qc.canonical_smiles(task.get("smiles")), qc.normalize_protocol((task.get("params") or {}).get("protocol"))[0]
            if not smiles or (bundle.get("proto_key") and bundle["proto_key"] != protocol): return
            insert(db, home.name, smiles, protocol, bundle)
            if isinstance(extra := bundle.get("extra_qc"), dict): insert(db, home.name, smiles, protocol, extra)
            for ion, entry in (bundle.get("bindings") or {}).items(): insert(db, home.name, smiles, protocol, entry, qc.normalize_ion(ion))
        _SUM_CACHE.clear()
    except (sqlite3.Error, ValueError, TypeError, AttributeError, OverflowError): logging.warning("DFT contribution unavailable")
def lookup(rule, attrs):
    if not (path := qc.user_database.get()) or not qc.supports(rule): return
    home, params, field, unit = Path(path).parent, rule.get("params") or {}, rule["field"], rule.get("unit")
    if set(params) - {"protocol", "ion"} or (field.endswith("_eV") and unit != "eV"): return
    if not (f := FIELDS.get(field.removesuffix("_eV"))): return
    if f in _ESP_UNITS:
        if unit not in _ESP_UNITS[f]: return
    elif (unit != "D" if f == "mu_debye" else unit not in ("Hartree", "eV", "kcal/mol")): return
    try:
        with connection(home) as db:
            if not db or not (smiles := qc.canonical_smiles(attrs.get("smiles") or attrs.get("mapped_isomeric_smiles"))): return
            proto, label = qc.normalize_protocol(params.get("protocol"))
            ion = qc.normalize_ion(params.get("ion")) if field == "binding_energy" else ""
            if not (row := db.execute("SELECT value FROM results WHERE k=? AND field=? AND owner<>? AND NOT EXISTS(SELECT 1 FROM preferences WHERE owner=? AND reuse=0) ORDER BY rowid DESC LIMIT 1",
                                      (key(smiles, proto, ion), f, home.name, home.name)).fetchone()): return
            val = qc._convert_energy_from_hartree(row[0], unit) if f.endswith("_h") else qc._convert_from_kcal(row[0], unit) if f.endswith("_kcal") else float(row[0])
            return val, "QC-Vault@Shared · " + label + (" · " + ion if ion else "")
    except (sqlite3.Error, ValueError, TypeError): return

def faraday_geometry(smiles, protocol):
    """Return read-only optimized geometry & ESP minimum from the shared Faraday DFT table for fast binding-energy prep."""
    if not _FARADAY_DB.is_file() or not (skey := qc.canonical_smiles(smiles)): return None
    pkey = qc.normalize_protocol(protocol)[0]
    try:
        with closing(sqlite3.connect(f"file:{_FARADAY_DB.as_posix()}?mode=ro", uri=True, timeout=2)) as db:
            db.row_factory = sqlite3.Row
            row = db.execute(
                "SELECT opt_xyz, esp_min_xyz, esp_min_kcal, esp_max_kcal, charge, mult, method FROM molecules WHERE canonical_smiles=? AND proto_key=? AND status='ok' LIMIT 1",
                (skey, pkey),
            ).fetchone()
            if not row or not row["opt_xyz"]: return None
            esp_xyz = row["esp_min_xyz"]
            if isinstance(esp_xyz, str) and esp_xyz.strip().startswith("["):
                try: esp_xyz = json.loads(esp_xyz)
                except ValueError: esp_xyz = None
            return dict(opt_xyz=row["opt_xyz"], esp_min_xyz=esp_xyz, esp_min_kcal=row["esp_min_kcal"],
                        esp_max_kcal=row["esp_max_kcal"], charge=row["charge"], mult=row["mult"], method=row["method"])
    except sqlite3.Error: return None

def shared_summary(home):
    """Cached aggregate counts of reusable shared DFT records visible to this member."""
    p = index(Path(home)) if home else None
    if not p or not p.is_file(): return {}
    owner, now = Path(home).name, time.monotonic()
    with _SUM_LOCK:
        hit = _SUM_CACHE.get(owner)
        if hit and now - hit[0] < 30.0: return dict(hit[1])
    try:
        with closing(sqlite3.connect(f"file:{p.as_posix()}?mode=ro", uri=True, timeout=2)) as db:
            pref = db.execute("SELECT reuse FROM preferences WHERE owner=?", (owner,)).fetchone()
            if pref is not None and not pref[0]: return {}
            by_f = dict(db.execute("SELECT field, count(DISTINCT k) FROM results WHERE owner<>? GROUP BY field", (owner,)))
            mol_n = max((by_f.get(f, 0) for f in ("homo_h", "lumo_h", "scf_h", "esp_min_kcal", "mu_debye")), default=0)
            prop_n = sum(by_f.values())
            res = dict(
                sharedMoleculeCount=int(mol_n),
                sharedPropertyCount=int(prop_n),
                sharedOrbitalCount=int(by_f.get("homo_h", 0)),
                sharedDipoleCount=int(by_f.get("mu_debye", 0)),
                sharedEspCount=int(by_f.get("esp_min_kcal", 0)),
                sharedSurfaceEspCount=int(by_f.get("mpi", 0)),
                sharedBindingCount=int(by_f.get("bind_kcal", 0)),
                sharedSizeMB=round(p.stat().st_size / 1e6, 2),
            )
    except sqlite3.Error: return {}
    with _SUM_LOCK: _SUM_CACHE[owner] = (now, res)
    return dict(res)
