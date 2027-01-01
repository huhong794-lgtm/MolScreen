"""Local 100k+ PubChem SQLite + CAS/EC/name/SMILES lookup with online PubChem fallback."""
import json, os, re, sqlite3, threading, time
from contextlib import closing
from functools import lru_cache
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import Request, urlopen
import design_chem as chem

CAS, EC, UNSAFE_QUERY = re.compile(r"[1-9]\d{1,6}-\d{2}-\d", re.ASCII), re.compile(r"\d{3}-\d{3}-\d", re.ASCII), re.compile(r"[\x00-\x1f\x7f/\\?#]|://")
LOCAL_DB, gate, last = Path(os.environ.get("MOLSCREEN_DATA_DIR") or (Path(__file__).resolve().parent / "data")) / "pubchem_local.sqlite3", threading.Lock(), 0.0
ALIASES = {
    "dmso": "CS(C)=O", "dimethyl sulfoxide": "CS(C)=O", "二甲基亚砜": "CS(C)=O", "dmc": "COC(=O)OC", "碳酸二甲酯": "COC(=O)OC",
    "emc": "CCOC(=O)OC", "碳酸甲乙酯": "CCOC(=O)OC", "dec": "CCOC(=O)OCC", "碳酸二乙酯": "CCOC(=O)OCC", "ec": "O=C1OCCO1",
    "碳酸乙烯酯": "O=C1OCCO1", "fec": "O=C1OCC(F)O1", "氟代碳酸乙烯酯": "O=C1OCC(F)O1", "pc": "CC1COC(=O)O1", "碳酸丙烯酯": "CC1COC(=O)O1",
    "vc": "O=C1OC=CO1", "碳酸亚乙烯酯": "O=C1OC=CO1", "dme": "COCCOC", "乙二醇二甲醚": "COCCOC",
    "diglyme": "COCCOCCOC", "g2": "COCCOCCOC", "triglyme": "COCCOCCOCCOC", "g3": "COCCOCCOCCOC",
    "tetraglyme": "COCCOCCOCCOCCOC", "g4": "COCCOCCOCCOCCOC", "tegdme": "COCCOCCOCCOCCOC",
    "thf": "C1CCOC1", "四氢呋喃": "C1CCOC1", "acn": "CC#N", "乙腈": "CC#N", "nmp": "CN1CCCC1=O",
    "dmf": "CN(C)C=O", "dmac": "CC(=O)N(C)C", "dol": "C1COCO1", "sulfolane": "O=S1(=O)CCCC1", "环丁砜": "O=S1(=O)CCCC1",
    "tte": "FC(F)C(F)(F)OCC(F)(F)C(F)F", "1,1,2,2-tetrafluoroethyl 2,2,3,3-tetrafluoropropyl ether": "FC(F)C(F)(F)OCC(F)(F)C(F)F",
    "btfe": "FC(F)(F)COCC(F)(F)F", "bis(2,2,2-trifluoroethyl) ether": "FC(F)(F)COCC(F)(F)F",
    "femc": "COC(=O)OCC(F)(F)F", "tmp": "COP(=O)(OC)OC", "tep": "CCOP(=O)(OCC)OCC",
    "dtd": "O=S1(=O)OCCO1", "ps": "O=S1(=O)CCCO1", "bq": "O=C1C=CC(=O)C=C1", "1,4-benzoquinone": "O=C1C=CC(=O)C=C1",
    "aq": "O=C1c2ccccc2C(=O)c2ccccc12", "anthraquinone": "O=C1c2ccccc2C(=O)c2ccccc12",
    "water": "O", "水": "O",
}
CAS_ALIASES = {
    "16627-68-2": ("FC(F)C(F)(F)OCC(F)(F)C(F)F", "TTE (1,1,2,2-Tetrafluoroethyl 2,2,3,3-tetrafluoropropyl ether)"),
    "333-36-8": ("FC(F)(F)COCC(F)(F)F", "BTFE (Bis(2,2,2-trifluoroethyl) ether)"),
    "67-68-5": ("CS(C)=O", "DMSO"), "114435-02-8": ("O=C1OCC(F)O1", "FEC"),
    "96-49-1": ("O=C1OCCO1", "EC"), "108-32-7": ("CC1COC(=O)O1", "PC"),
    "616-38-6": ("COC(=O)OC", "DMC"), "623-53-0": ("CCOC(=O)OC", "EMC"),
    "105-58-8": ("CCOC(=O)OCC", "DEC"), "110-71-4": ("COCCOC", "DME"),
    "872-36-6": ("O=C1OC=CO1", "VC"), "1072-53-3": ("O=S1(=O)OCCO1", "DTD"),
    "1120-71-4": ("O=S1(=O)CCCO1", "PS"), "106-51-4": ("O=C1C=CC(=O)C=C1", "1,4-Benzoquinone"),
    "84-65-1": ("O=C1c2ccccc2C(=O)c2ccccc12", "9,10-Anthraquinone"),
}
_PROMPT_ABBR = re.compile(r"\b(TTE|BTFE|FEMC|FEC|DME|DMC|EMC|DEC|EC|PC|VC|THF|DOL|DMSO|NMP|DMF|ACN|TMP|TEP|DTD|PS|BQ|AQ|TEGDME)\b")

def registry(term):
    c = re.sub(r"\s*[-‐‑–—－]\s*", "-", re.sub(r"^(?:(?:CAS(?:\s*RN)?|EC(?:\s*No\.?)?|EINECS|ELINCS)\s*[:：]?\s*)", "", term.strip(), flags=re.I))
    if not re.fullmatch(r"\d+-\d+-\d+", c): return None
    d = c.replace("-", "")
    if CAS.fullmatch(c) and sum(i * int(x) for i, x in enumerate(d[-2::-1], 1)) % 10 == int(d[-1]): return ("cas", c)
    if EC.fullmatch(c) and sum(i * int(x) for i, x in enumerate(d[:6], 1)) % 11 == int(d[6]): return ("ec", c)
    raise ValueError("登记号格式或校验位错误（支持 CAS 号如 67-68-5 或 EC 号如 200-664-3），请核对")
def local_db_lookup(kind, key, raw_term=None):
    if not LOCAL_DB.is_file(): return []
    try:
        with closing(sqlite3.connect(f"file:{LOCAL_DB.as_posix()}?mode=ro", uri=True, timeout=1.0)) as conn:
            rows = conn.execute("SELECT m.cid,m.smi,m.formula,m.title,m.cas,m.ec,m.rank,m.syn_count FROM aliases a JOIN molecules m ON m.cid=a.cid WHERE a.kind=? AND a.key=? ORDER BY m.rank ASC LIMIT 12", (kind, key)).fetchall()
    except sqlite3.Error: return []
    if not rows: return []
    found, ranked, label = {}, [], raw_term or key
    for cid, smi, formula, title, cas, ec, rank, syn in rows:
        if smi in found: continue
        item = dict(smi=smi, cid=int(cid), source="本地 PubChem 库", formula=formula, title=title)
        if kind == "cas" or cas: item["cas"] = label if kind == "cas" else cas
        if kind == "ec" or ec: item["ec"] = label if kind == "ec" else ec
        if kind == "name": item["query"] = label
        found[smi] = item; ranked.append((syn, rank, title, item))
    if len(ranked) > 1:
        (ts, tr, tt, ti), (ss, sr, _, _) = ranked[0], ranked[1]
        if (kind == "name" and tt.casefold() == key) or ts >= max(15, ss * 3) or (tr <= 5000 and sr > tr * 5): return [ti]
    return [r[3] for r in ranked[:6]]
@lru_cache(maxsize=512)
def pubchem(kind, term):
    global last
    if kind == "cas": assert CAS.fullmatch(term); routes = ("xref/RN", "name")
    elif kind == "ec": assert EC.fullmatch(term); routes = ("xref/RN", "name")
    elif kind == "name":
        if not 1 <= len(term) <= 120 or UNSAFE_QUERY.search(term): return []
        routes = ("name",)
    else: return []
    encoded, fk = quote(term, safe=""), ("query" if kind == "name" else kind)
    for route in routes:
        url = f"https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/{route}/{encoded}/property/SMILES,InChIKey,MolecularFormula/JSON"
        try:
            with gate: time.sleep(max(0.0, last + 0.26 - time.monotonic())); last = time.monotonic()
            with urlopen(Request(url, headers={"User-Agent": "MolScreen/1.0 (Molecule lookup)"}), timeout=12) as r:
                rows = json.loads(r.read(300000))["PropertyTable"]["Properties"]
            if not isinstance(rows, list): raise ValueError()
        except HTTPError as e:
            if e.code in (400, 404): continue
            raise OSError("PubChem offline") from None
        except (TypeError, KeyError, ValueError): raise OSError("PubChem response") from None
        if not rows: continue
        found = {}
        for row in rows:
            try:
                smi, cid = chem.catalog.canon(chem.parse(row["SMILES"])), int(row["CID"])
                if cid > 0: found.setdefault(smi, {"smi": smi, "cid": cid, "source": "PubChem", "formula": chem.rdMolDescriptors.CalcMolFormula(chem.parse(smi)), fk: term})
            except (KeyError, ValueError, TypeError, RuntimeError): continue
        if not found: raise ValueError("在线库返回了盐、混合物或暂不支持的结构。请指定单一分子。")
        return list(found.values())
    return []
def _alias_lookup(term):
    smi = ALIASES.get(term.strip().casefold())
    return [dict(smi=chem.resolve(smi), query=term.strip(), source="本地常用名")] if smi else None
def _try_pubchem(kind, term):
    try: return pubchem(kind, term), False
    except OSError: return [], True
def lookup(text):
    if not isinstance(text, str) or not text.strip(): raise ValueError("请输入 SMILES、CAS 号、EC 号或化学名称")
    term = text.strip()
    if reg := registry(term):
        kind, code = reg
        if kind == "cas" and code in CAS_ALIASES:
            smi, title = CAS_ALIASES[code]
            return [dict(smi=chem.resolve(smi), cas=code, title=title, source="本地常用电解液/标准库")]
        if rows := local_db_lookup(kind, code, raw_term=code): return rows
        rows, offline = _try_pubchem(kind, code)
        if rows: return rows
        if kind == "cas":
            try: return [dict(smi=chem.resolve(code), cas=code, source="本地登记表")]
            except ValueError: pass
            raise ValueError("PubChem 暂时无法访问，本地未收录，请重试或改用 SMILES" if offline else "未找到该 CAS，请核对或改用 SMILES") from None
        raise ValueError("PubChem 暂时无法访问，本地库未收录该 EC 号，请重试或改用 CAS / SMILES" if offline else "未找到该 EC 号，请核对或改用 CAS / SMILES") from None
    try: return [dict(smi=chem.resolve(term), source="本地识别")]
    except ValueError: pass
    if hit := _alias_lookup(term): return hit
    if rows := local_db_lookup("name", term.casefold(), raw_term=term): return rows
    offline = False
    if 1 <= len(term) <= 120 and not UNSAFE_QUERY.search(term):
        rows, offline = _try_pubchem("name", term)
        if rows: return rows
    raise ValueError("PubChem 暂时无法访问且本地未识别，请改用 SMILES" if offline else "未识别的 SMILES、登记号或化学名称（支持如 CS(C)=O、67-68-5、200-664-3 或 DMSO）")

def extract_prompt_references(text):
    """Find CAS/EC numbers and common electrolyte/cathode abbreviations in a user prompt and return verified canonical SMILES."""
    if not isinstance(text, str) or not text.strip(): return []
    found, seen = [], set()
    def _add(label, term):
        if label.casefold() in seen: return
        try:
            rows = lookup(term)
            if rows and rows[0].get("smi"):
                seen.add(label.casefold())
                found.append((label, rows[0]["smi"], rows[0].get("source", "本地核验")))
        except Exception: pass
    for m in CAS.finditer(text): _add("CAS " + m.group(0), m.group(0))
    for m in EC.finditer(text): _add("EC " + m.group(0), m.group(0))
    for m in _PROMPT_ABBR.finditer(text):
        abbr = m.group(1)
        if abbr.casefold() in ALIASES: _add(abbr, abbr)
    return found[:6]
