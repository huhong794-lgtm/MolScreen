"""Pure-Python cross-platform rule evaluator and CSV reader (zero binary dependency)."""
import csv, io, json, math

def within(value, lo, hi):
    try:
        v = float(value)
    except (TypeError, ValueError):
        return False
    if not math.isfinite(v):
        return False
    return (lo is None or v >= float(lo)) and (hi is None or v <= float(hi))

class Rules(list):
    def __init__(self, rules):
        super().__init__(rules)

    def evaluate(self, payload, stage):
        attrs = json.loads(payload.decode("utf-8")) if isinstance(payload, (bytes, bytearray)) else (payload or {})
        history = []
        n = len(self)
        while stage < n:
            rule = self[stage]
            if rule.get("source") != "column":
                return stage, "waiting", history
            raw = attrs.get(rule["field"])
            if raw is None or (isinstance(raw, str) and not raw.strip()):
                return stage, "invalid", history
            try:
                val = float(raw)
            except (TypeError, ValueError):
                return stage, "invalid", history
            if not math.isfinite(val):
                return stage, "invalid", history
            passed = within(val, rule.get("min", -math.inf), rule.get("max", math.inf))
            history.append((stage, val, passed))
            if not passed:
                return stage, "rejected", history
            stage += 1
        return stage, "accepted", history

def rows(stream, delimiter=b",", quoted=True):
    delim = delimiter.decode("ascii") if isinstance(delimiter, (bytes, bytearray)) else str(delimiter)
    text_stream = io.TextIOWrapper(stream, encoding="utf-8-sig", errors="replace", newline="")
    reader = csv.reader(text_stream, delimiter=delim, quoting=csv.QUOTE_MINIMAL if quoted else csv.QUOTE_NONE)
    try:
        for row in reader:
            yield row
    finally:
        try: text_stream.detach()
        except Exception: pass
