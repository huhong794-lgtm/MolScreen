"""Multi-objective utility, structure diversity and small ensemble regression."""
import math
from functools import lru_cache
import numpy as np
from rdkit import Chem
from rdkit.Chem import Descriptors as D, rdFingerprintGenerator
from rdkit.SimDivFilters import rdSimDivPickers
MORGAN = rdFingerprintGenerator.GetMorganGenerator(radius=2, fpSize=1024)
_DESCS = (D.MolWt, D.TPSA, D.NumHDonors, D.NumHAcceptors, D.MolLogP, D.NumRotatableBonds, D.RingCount, D.FractionCSP3)
@lru_cache(maxsize=12000)
def fp(s): return MORGAN.GetFingerprint(Chem.MolFromSmiles(s))
@lru_cache(maxsize=6000)
def features(s): m = Chem.MolFromSmiles(s); return np.r_[np.asarray(fp(s), dtype=np.float32), [f(m) for f in _DESCS]]
def contribution(g, v, v0):
    mode, t, h = g["mode"], g["value"], g["hi"]; scale = max(1, abs(v0 or 0) * .15, abs(t) * .1)
    if mode in ("max", "min"): delta = (v - (v0 or 0)) * (1 if mode == "max" else -1); return .5 + .5 * math.tanh(delta / scale), delta > 0
    if mode in ("up", "down", "keep", "pctUp", "pctDown") and v0 is None: return None, False
    gap = (max(t - v, v - h, 0) if mode == "range" else max(0, abs(v - t) - h) if mode == "near" else max(0, abs(v - v0) - t) if mode == "keep"
           else max(0, v0 + (t if mode == "up" else abs(v0) * t / 100) - v) if mode in ("up", "pctUp")
           else max(0, v - v0 + (t if mode == "down" else abs(v0) * t / 100)) if mode in ("down", "pctDown") else max(0, t - v if mode == "ge" else v - t))
    return 1 / (1 + gap / scale), gap <= 1e-9
def score(goals, values, ref):
    total = den = 0; hit = passed = True; flags = {}
    for g in goals:
        if (f := g["field"]) not in values or f not in ref: return {}
        if (res := contribution(g, values[f], ref[f]))[0] is None: return {}
        total += g["weight"] * res[0]; den += g["weight"]; hit &= res[1]; passed &= res[1] or not g["hard"]; flags[f] = res[1]
    return dict(score=round(100 * total / den, 3), hit=hit, eligible=passed, flags=flags)
def diverse(nodes, n, anchor=()):
    if len(nodes) <= n: return nodes
    ordered = list(anchor)[:50] + list(nodes); a = len(ordered) - len(nodes)
    picked = rdSimDivPickers.MaxMinPicker().LazyBitVectorPick([fp(x["smi"]) for x in ordered], len(ordered), n + a, list(range(a)), seed=71)
    return [ordered[i] for i in picked if i >= a][:n]
def forest(train, test, fields):
    rng, x, y = np.random.default_rng(912), np.array([features(a["smi"]) for a in train + test]), np.array([[a["values"][k] for k in fields] for a in train])
    ys, columns = (y - y.mean(axis=0)) / (y.std(axis=0) + 1e-8), np.flatnonzero(np.ptp(x[:len(train)], axis=0))
    estimates, oob, count = [], np.zeros_like(y, dtype=float), np.zeros(len(y))
    def grow(ids, q, depth):
        if not len(q): return
        if len(ids) >= 5 and depth < 10 and len(columns):
            cols = rng.choice(columns, min(28, len(columns)), replace=False); vals = x[np.ix_(ids, cols)]
            cuts = rng.uniform(vals.min(axis=0), vals.max(axis=0)); mask = vals <= cuts; left = mask.sum(axis=0)
            if (keep := (left > 0) & (left < len(ids))).any():
                gain = np.sum((mask.T @ (ys[ids] - ys[ids].mean(axis=0))) ** 2, axis=1)
                j = np.argmax(np.where(keep, gain / np.maximum(left * (len(ids) - left), 1), -1)); branch = x[q, cols[j]] <= cuts[j]
                grow(ids[mask[:, j]], q[branch], depth + 1); grow(ids[~mask[:, j]], q[~branch], depth + 1); return
        pred[q] = y[ids].mean(axis=0)
    for _ in range(32):
        ids = rng.integers(0, len(y), len(y)); missing = np.flatnonzero(np.bincount(ids, minlength=len(y)) == 0)
        pred = np.zeros((len(x), len(fields))); grow(ids, np.r_[missing, np.arange(len(y), len(x))], 0)
        oob[missing] += pred[missing]; count[missing] += 1; estimates.append(pred[len(y):])
    ok = count > 0
    return np.mean(estimates, axis=0), np.std(estimates, axis=0), dict(zip(fields, np.mean(abs(oob[ok] / count[ok, None] - y[ok]), axis=0).tolist()))
def shortlist(pool, train, ref, c, n):
    if n <= 0: return [], {}
    fields = c["external"]
    if not fields or len(train) < 12 or len(train) < 2 * len(fields):
        reps = {}
        for x in pool: reps.setdefault(x["op"], x)
        first = diverse(list(reps.values()), n)
        return first + (diverse([x for x in pool if x not in first], n - len(first), first) if n > len(first) else []), {"method": "结构多样性", "samples": len(train)}
    mean, sd, err = forest(train, pool, fields)
    for node, v, s in zip(pool, mean, sd):
        values = {**dict(zip(fields, v.tolist())), **node["values"]}
        node["pred"] = {**score(c["goals"], values, ref), "values": values, "sd": dict(zip(fields, s.tolist()))}
        node["uncertainty"] = float(np.mean(s / (mean.std(axis=0) + 1e-6)))
    quality = sorted(pool, key=lambda x: (x["pred"].get("eligible", False), x["pred"].get("score", 0)), reverse=True)
    best = quality[:max(1, round(n * .6))]
    selected = best + sorted(quality[len(best):], key=lambda x: -x["uncertainty"])[:min(n - len(best), round(n * .25))]
    if n > len(selected):
        already = {x["id"] for x in selected}; selected += diverse([x for x in pool if x["id"] not in already], n - len(selected), selected)
    return selected, dict(method="随机森林 · 32 棵树", samples=len(train), mae=err)
def parents(nodes, n):
    ranked = sorted(nodes, key=lambda x: (x["eligible"], x["score"]), reverse=True)
    if len(ranked) <= n: return ranked
    best = ranked[:max(1, n // 2)]; return best + diverse(ranked[len(best):], n - len(best), best) if n > len(best) else best
