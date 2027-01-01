"""Streaming readers for the SolQuest columnar JSON releases (Zenodo 15252439)."""
import array, codecs, csv, gzip, io, json, math, re, struct, zlib

HARTREE_EV = 27.211386245988
SOLQUEST_METHOD = "COSMO-RS · BP-TZVPD-FINE-COSMO · 300 K"
QM9IPEA_METHOD = "PNO-LCCSD(T)-F12B / aug-cc-pVTZ"
SOLVENTS = [
    "1,2-dichloroethane", "2-butanol", "acetonitrile", "thf", "ch2cl2", "h2o", "aceticacid", "hexane", "diethylether", "propanone",
    "1-butanol", "diglyme", "nitromethane", "pyridine", "cyclohexane", "ccl4", "dioxane", "ethylacetate", "toluene", "chcl3",
    "n-heptane", "1,2-dimethylbenzene", "pentane", "chlorobenzene", "diethyleneglycol", "dimethylsulfoxide", "butanone",
    "hexamethylphosphoramide", "benzene", "methanol", "glycerol", "1-octanol", "triethylamine", "1,4-dimethylbenzene", "glycol",
    "propanol", "1,3-dimethylbenzene", "ethanol", "2-propanol",
]
def solv_field(name): return "solv_" + re.sub(r"[^0-9a-z]+", "_", name.lower()).strip("_")
SOLV_FIELDS = {name: solv_field(name) for name in SOLVENTS}

class _StreamReader(io.RawIOBase):
    def readable(self): return True
    def _pop(self, size):
        data = bytes(self._buf[:size])
        del self._buf[:size]
        return data

class _ZipDeflateReader(_StreamReader):
    """Read the first local ZIP member as deflate data, without seek or cache."""
    def __init__(self, binary): self._f, self._buf, self._inflate, self._done = binary, bytearray(), zlib.decompressobj(-15), False
    def read(self, size=-1):
        if size is None or size < 0:
            chunks = [bytes(self._buf)]
            self._buf.clear()
            while not self._done and (chunk := self.read(1 << 20)): chunks.append(chunk)
            return b"".join(chunks)
        if size == 0: return b""
        while len(self._buf) < size and not self._done:
            if not (compressed := self._inflate.unconsumed_tail or self._f.read(1 << 20)): raise EOFError("ZIP 压缩数据提前结束")
            self._buf.extend(self._inflate.decompress(compressed))
            if self._inflate.eof: self._done = True
        return self._pop(size)

def zip_json_stream(binary):
    """Open the single JSON member of a ZIP archive as a forward-only stream."""
    def exact(n):
        data = bytearray()
        while len(data) < n:
            if not (chunk := binary.read(n - len(data))): raise EOFError("ZIP 文件头不完整")
            data.extend(chunk)
        return bytes(data)
    sig, _, flags, method, _, _, _, _, _, nlen, xlen = struct.unpack("<IHHHHHIIIHH", exact(30))
    if sig != 0x04034B50: raise ValueError("SolQuest 归档不是有效的 ZIP 文件")
    if flags & 1: raise ValueError("不支持加密的 SolQuest 归档")
    if method != 8: raise ValueError("SolQuest 归档不是 deflate 压缩，无法在线流式读取")
    name = exact(nlen).decode("utf8", "replace")
    exact(xlen)
    if not name.lower().endswith(".json") or name.startswith("__MACOSX"): raise ValueError("SolQuest 归档的首个成员不是 JSON 数据")
    return _ZipDeflateReader(binary)

class JsonStream:
    """Minimal incremental JSON reader over a binary stream."""
    CHUNK, _WS = 1 << 20, " \t\r\n"
    _SPECIAL, _STR, _SCALAR_END = re.compile(r'["\[\]{}]'), re.compile(r'["\\]'), re.compile(r'[,\]}\s]')
    _NUMBER = re.compile(r"-?(?:NaN|Infinity|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)")
    def __init__(self, binary):
        self._f, self._dec = binary, codecs.getincrementaldecoder("utf-8")("replace")
        self._buf, self._pos, self._eof = "", 0, False
    def _fill(self, size=None):
        while not self._eof:
            data = self._f.read(size or self.CHUNK)
            if not data: self._eof = True
            if text := self._dec.decode(data or b"", not data):
                self._buf += text
                return True
            if not data: return False
        return False
    def _compact(self):
        if self._pos > self.CHUNK: self._buf, self._pos = self._buf[self._pos:], 0
    def _char(self):
        while self._pos >= len(self._buf):
            if not self._fill(): return ""
        return self._buf[self._pos]
    def peek(self):
        while (c := self._char()) and c in self._WS: self._pos += 1
        return c
    def take(self, expected=None):
        if not (c := self.peek()): raise ValueError("JSON 提前结束")
        if expected is not None and c != expected: raise ValueError("JSON 格式异常：期望 %s，实际 %s" % (expected, c))
        self._pos += 1
        return c
    def _scan_string(self, keep=True):
        self.take('"')
        parts = [] if keep else None
        while True:
            if self._pos >= len(self._buf) and not self._fill(): raise ValueError("JSON 字符串未结束")
            if (m := self._STR.search(self._buf, self._pos)) is None:
                if keep: parts.append(self._buf[self._pos:])
                self._pos = len(self._buf)
                self._compact()
                continue
            if keep: parts.append(self._buf[self._pos:m.start()])
            self._pos = m.end()
            if m.group(0) == '"':
                if not keep: return None
                raw = "".join(parts)
                if "\\" in raw:
                    try: return json.loads('"' + raw + '"')
                    except ValueError as exc: raise ValueError("JSON 字符串转义无效") from exc
                return raw
            if self._pos >= len(self._buf) and not self._fill(): raise ValueError("JSON 字符串未结束")
            if keep: parts.append("\\" + self._buf[self._pos])
            self._pos += 1
    def string(self): return self._scan_string(True)
    def _skip_string(self): self._scan_string(False)
    def number(self):
        self.peek()
        while True:
            if (m := self._NUMBER.match(self._buf, self._pos)) and (m.end() < len(self._buf) or self._eof):
                self._pos = m.end()
                return float(m.group(0))
            if not self._fill(): raise ValueError("JSON 数值格式异常")
    def _skip_scalar(self):
        while True:
            if self._pos >= len(self._buf) and not self._fill(): return
            if m := self._SCALAR_END.search(self._buf, self._pos):
                self._pos = m.start()
                return
            self._pos = len(self._buf)
            self._compact()
    def skip(self):
        if not (c := self.peek()): raise ValueError("JSON 提前结束")
        if c == '"': self._skip_string()
        elif c in "[{":
            depth = 0
            while True:
                if self._pos >= len(self._buf) and not self._fill(): raise ValueError("JSON 提前结束")
                if (m := self._SPECIAL.search(self._buf, self._pos)) is None:
                    self._pos = len(self._buf)
                    self._compact()
                    continue
                if (ch := m.group(0)) == '"':
                    self._pos = m.start()
                    self._skip_string()
                else:
                    self._pos = m.end()
                    depth += 1 if ch in "[{" else -1
                    if depth == 0: break
                self._compact()
        else: self._skip_scalar()
        self._compact()
    def _read_seq(self, open_ch, close_ch, err, step):
        self.take(open_ch)
        if self.peek() == close_ch: return self.take(close_ch)
        while True:
            step()
            if (c := self.take()) == close_ch: return
            if c != ",": raise ValueError(err)
            self._compact()
    def _read_list(self, item_fn, out):
        self._read_seq("[", "]", "JSON 数组格式异常", lambda: out.append(item_fn()))
        return out
    def number_array(self): return self._read_list(self.number, array.array("d"))
    def string_array(self): return self._read_list(self.string, [])
    def number_dict(self):
        out = {}
        self._read_seq("{", "}", "JSON 对象格式异常", lambda: out.__setitem__(self.string(), (self.take(":"), self.number_array())[1]))
        return out

def _finite(value): return value if isinstance(value, float) and math.isfinite(value) else None
def _drain(binary):
    while binary.read(1 << 20): pass
def _read_top_object(binary, handlers):
    js, parsed = JsonStream(binary), {}
    def entry():
        key = js.string()
        js.take(":")
        if fn := handlers.get(key): parsed[key] = fn(js)
        else: js.skip()
    js._read_seq("{", "}", "JSON 对象格式异常", entry)
    return parsed

def solquest_records(binary, prefix):
    """Yield one record per molecule from an EGP/GDB17 SolQuest JSON object."""
    data = _read_top_object(binary, {"SMILES": JsonStream.string_array, "SOLVATION": JsonStream.number_dict, "ENERGY": JsonStream.number_array})
    if not (smiles := data.get("SMILES")): raise ValueError("SolQuest 数据缺少 SMILES")
    n, solv = len(smiles), data.get("SOLVATION") or {}
    if any(len(v) != n for v in solv.values()): raise ValueError("SolQuest 溶剂化数据长度与分子数不一致")
    columns = [(solv_field(name), values) for name, values in solv.items()]
    energy = e if (e := data.get("ENERGY")) is not None and len(e) == n else None
    for i, smi in enumerate(smiles):
        row = {"id": "%s-%d" % (prefix, i + 1), "smiles": smi if isinstance(smi, str) else "", **{f: _finite(v[i]) for f, v in columns}}
        if energy is not None: row["energy_Ha"] = _finite(energy[i])
        yield row
    _drain(binary)

class _PrefixReader(_StreamReader):
    """Return a small inspected prefix before continuing the underlying stream."""
    def __init__(self, prefix, binary): self._buf, self._f = bytearray(prefix), binary
    def read(self, size=-1):
        if size is None or size < 0: return self._pop(len(self._buf)) + self._f.read()
        data = self._pop(size)
        return data + self._f.read(size - len(data)) if len(data) < size else data

def solquest_records_auto(binary, prefix):
    """Read either a plain compact JSON file or the original ZIP stream."""
    sig = binary.read(4)
    stream = _PrefixReader(sig, binary)
    yield from solquest_records(zip_json_stream(stream) if sig == b"PK\x03\x04" else stream, prefix)

def qm9_smiles(path):
    """Map QM9 mol_id (gdb_N) to SMILES using a plain or gzipped QM9 CSV table."""
    with open(path, "rb") as raw: is_gz = raw.read(2) == b"\x1f\x8b"
    opener = gzip.open if is_gz else open
    with opener(path, "rt", encoding="utf8") as stream:
        return {mid: (row.get("smiles") or "").strip() for row in csv.DictReader(stream) if (mid := (row.get("mol_id") or "").strip())}

def qm9ipea_records(binary, qm9_csv):
    """Yield QM9 molecules with the SolQuest high-level IP/EA values in eV (plain JSON or ZIP)."""
    sig = binary.read(4)
    stream = _PrefixReader(sig, binary)
    binary = zip_json_stream(stream) if sig == b"PK\x03\x04" else stream
    data = _read_top_object(binary, {"QM9_ID": JsonStream.number_array, "IONIZATION_ENERGY": JsonStream.number_dict,
                                     "ELECTRON_AFFINITY": JsonStream.number_dict, "HOMO_ENERGY": JsonStream.number_array, "LUMO_ENERGY": JsonStream.number_array})
    if not (ids := data.get("QM9_ID")): raise ValueError("SolQuest QM9IPEA 数据缺少 QM9_ID")
    method, n = "PNO-LCCSD(T)-F12B", len(ids)
    ip_values, ea_values = (data.get("IONIZATION_ENERGY") or {}).get(method), (data.get("ELECTRON_AFFINITY") or {}).get(method)
    if ip_values is None or len(ip_values) != n: raise ValueError("QM9IPEA 缺少 %s 电离能" % method)
    if ea_values is None or len(ea_values) != n: raise ValueError("QM9IPEA 缺少 %s 电子亲和能" % method)
    cols = [("ip_eV", ip_values), ("ea_eV", ea_values)] + [(c, a) for c, k in (("homo_eV", "HOMO_ENERGY"), ("lumo_eV", "LUMO_ENERGY")) if (a := data.get(k)) is not None and len(a) == n]
    smiles = qm9_smiles(qm9_csv)
    for i, qid in enumerate(ids):
        gid = "gdb_%d" % int(qid)
        yield {"id": gid, "smiles": smiles.get(gid, ""), **{c: (_finite(a[i] * HARTREE_EV) if math.isfinite(a[i]) else None) for c, a in cols}}
    _drain(binary)
