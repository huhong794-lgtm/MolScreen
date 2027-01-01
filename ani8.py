"""CPU inference for the first ANI-2x ensemble member. Coordinates in angstrom."""
from functools import lru_cache
from pathlib import Path
import numpy as np
from rdkit import Chem
from rdkit.Chem import AllChem
_ANI_Z = frozenset((1, 6, 7, 8, 9, 16, 17))
@lru_cache(1)
def weights():
    with np.load(Path(__file__).with_name("ani2x0.npz")) as d: return {k: v.astype(float) for k, v in d.items()}
def cutoff(r, rc):
    t = r * np.pi / rc; return .5 * (np.cos(t) + 1), (-.5 * np.pi / rc) * np.sin(t)
def evaluate(z, x):
    w, n = weights(), len(z)
    el = w["atomic_numbers"].tolist(); types = np.array([el.index(a) for a in z])
    d = x[None, :, :] - x[:, None, :]; dist = np.linalg.norm(d, axis=2)
    i, j = np.where((dist < 5.1) & ~np.eye(n, dtype=bool)); r = dist[i, j, None]
    if np.any(r < .4): raise ValueError("构象有重合原子")
    u, (fc, df) = d[i, j] / r, cutoff(r, 5.1); diff = r - w["aev_computer.radial_terms.ShfR"].ravel()
    e, features = .25 * np.exp(-19.7 * diff ** 2), np.zeros((n, 1008))
    np.add.at(features[:, :112].reshape(n, 7, 16), (i, types[j]), e * fc)
    b, c = np.concatenate([near[np.array(np.triu_indices(len(near), 1))] for a in range(n) for near in (np.flatnonzero((i == a) & (r[:, 0] < 3.5)),)], axis=1)
    idx = (i[b], w["aev_computer.triu_index"].astype(int)[types[j[b]], types[j[c]]])
    cosine = (u[b] * u[c]).sum(1, keepdims=True); angle = np.arccos(.95 * cosine) - w["aev_computer.angular_terms.ShfZ"].ravel()
    half = (1 + np.cos(angle)) * .5; phi = 2 * half ** 14.1; mean = (r[b] + r[c]) * .5 - w["aev_computer.angular_terms.ShfA"].ravel()
    radial = np.exp(-12.5 * mean ** 2); (f1, g1), (f2, g2) = cutoff(r[b], 3.5), cutoff(r[c], 3.5); base = radial[:, :, None] * phi[:, None, :]
    np.add.at(features[:, 112:].reshape(n, 28, 8, 4), idx, base * (f1 * f2)[:, :, None])
    energy, grad, pt = w["energy_shifter.self_energies"][types].sum(), np.zeros_like(features), Chem.GetPeriodicTable()
    for a in set(z):
        key, mask = pt.GetElementSymbol(int(a)), np.asarray(z) == a; h, layers = features[mask], []
        for l in (0, 2, 4, 6):
            mat = w[f"{key}.{l}.weight"]; h = np.einsum("ij,kj->ik", h, mat) + w[f"{key}.{l}.bias"]
            deriv = np.exp(np.minimum(0, 10 * h)) if l < 6 else 1
            if l < 6: h = np.where(h >= 0, h, .1 * (deriv - 1))
            layers.append((mat, deriv))
        energy += h.sum(); dh = np.ones_like(h)
        for mat, deriv in reversed(layers): dh = np.einsum("ij,jk->ik", dh * deriv, mat)
        grad[mask] = dh
    dy = grad[:, :112].reshape(n, 7, 16)[i, types[j]]; vec = u * (dy * e * (df - 39.4 * diff * fc)).sum(1, keepdims=True)
    da = grad[:, 112:].reshape(n, 28, 8, 4)[idx]; total = lambda q: (da * q).sum((1, 2))[:, None]
    dr = total(base * (-12.5 * mean[:, :, None])) * f1 * f2
    dcos = total(radial[:, :, None] * (14.1 * half ** 13.1 * np.sin(angle))[:, None, :]) * f1 * f2 * .95 / np.sqrt(1 - (.95 * cosine) ** 2)
    for p, q, g in ((b, c, g1 * f2), (c, b, g2 * f1)): np.add.at(vec, p, u[p] * (dr + total(base) * g) + (u[q] - cosine * u[p]) * dcos / r[p])
    force = np.zeros_like(x, dtype=float); np.add.at(force, i, vec); np.add.at(force, j, -vec)
    return float(energy), force
def screen(smiles):
    m = Chem.MolFromSmiles(smiles)
    if (not m or not 1 <= m.GetNumHeavyAtoms() <= 32 or len(Chem.GetMolFrags(m)) != 1
            or any(a.GetAtomicNum() not in _ANI_Z or a.GetFormalCharge() or a.GetNumRadicalElectrons() for a in m.GetAtoms())):
        raise ValueError("ANI-2x 仅开放中性闭壳层单分子，限 H/C/N/O/F/S/Cl，至多 32 个重原子")
    m = Chem.AddHs(m); p = AllChem.ETKDGv3(); p.randomSeed, p.maxIterations, p.pruneRmsThresh, p.numThreads = 612, 40, .15, 1
    z, out = [a.GetAtomicNum() for a in m.GetAtoms()], []
    if not AllChem.MMFFHasAllMoleculeParams(m): raise ValueError("MMFF 不支持此结构")
    for k in AllChem.EmbedMultipleConfs(m, numConfs=6, params=p):
        if AllChem.MMFFOptimizeMolecule(m, confId=k, maxIters=400) != 0: continue
        e, f = evaluate(z, m.GetConformer(k).GetPositions())
        if np.isfinite(e) and np.isfinite(f).all(): out.append((e, k, float(np.linalg.norm(f, axis=1).max() * 27.211386)))
    if not out: raise ValueError("没有得到收敛的构象")
    out.sort()
    return [dict(id=k + 1, delta=round((e - out[0][0]) * 627.50947, 4), maxForce=round(f, 4), xyz=Chem.MolToXYZBlock(m, confId=k)) for e, k, f in out]
