"""Single-molecule Gaussian extensions and area-weighted electrostatic surface analysis."""
import itertools, math, os, re, shutil, sqlite3, tempfile, zipfile
from contextlib import closing
from pathlib import Path

SURFACE = set("esp_range esp_avg mpi esp_pos_area esp_neg_area esp_area esp_neg_fraction esp_variance esp_balance".split())
DERIVED = set("hardness softness electronegativity electrophilicity".split())
ELECTRONIC = set("est_oxidation est_reduction calc_exciton td_est td_s1 td_t1 td_lambda td_f polar_aniso vip vea hirshfeld_min hirshfeld_max polar_iso fukui_plus fukui_minus reorg_hole reorg_electron solvation_water".split())
SPECIAL = {"calc_pair", "calc_bde"}
FIELDS = SURFACE | DERIVED | ELECTRONIC | SPECIAL | {"calc_npa_min", "calc_npa_max"}
_CKPT = {"homo_eV", "lumo_eV", "gap_eV", "mu", "homo", "lumo", "gap", "esp_min", "esp_max", "scf_energy"}

def derive(values):
    out = dict(values)
    if "vip" in values and "vea" in values and (h := (values["vip"] - values["vea"]) / 2) > 0:
        chi = (values["vip"] + values["vea"]) / 2; out.update(hardness=h, softness=1 / (2 * h), electronegativity=chi, electrophilicity=chi ** 2 / (2 * h))
    return out
def integrate(rho, esp, axes):
    import numpy as np
    if rho.shape != esp.shape or not np.isfinite(esp).all() or not np.isfinite(rho).all(): raise ValueError("密度与 ESP 网格无效")
    iso = 0.001
    if any(np.take(rho, [0, -1], axis=k).max() >= iso for k in range(3)): raise ValueError("等密度面超出网格，需增大边界")
    xyz, mask = np.array(list(itertools.product((0, 1), repeat=3))), rho >= iso; inside = mask[:-1, :-1, :-1]; crossing = np.zeros(inside.shape, bool)
    for c in xyz[1:]: crossing |= inside != mask[tuple(slice(x, x + n) for x, n in zip(c, inside.shape))]
    ijk, pts, tot, ext = np.column_stack(np.nonzero(crossing)), xyz @ np.asarray(axes) * 0.529177210903, np.zeros((2, 3)), [math.inf, -math.inf]
    def tri(a, b, c):
        area = np.linalg.norm(np.cross(b[:, :3] - a[:, :3], c[:, :3] - a[:, :3]), axis=1) * 0.5
        v = np.sort(np.array((a[:, 3], b[:, 3], c[:, 3])), axis=0); l, m, h = v; s = l + m + h
        full = np.array([area, area * s / 3, area * (s * s + (v * v).sum(axis=0)) / 12]); pos, one, two = full[:, l >= 0].sum(axis=1), (m < 0) & (h > 0), (l < 0) & (m >= 0)
        for sel, i, j, k, sign in ((one, h, m, l, 1), (two, l, m, h, -1)):
            x = i[sel]; cap = area[sel] * x * x / ((x - j[sel]) * (x - k[sel])); pos += sign * np.array([cap.sum(), (cap * x).sum() / 3, (cap * x * x).sum() / 6])
        pos += full[:, two].sum(axis=1); tot[0] += pos; tot[1] += full.sum(axis=1) - pos
    for offset in range(0, len(ijk), 30000):
        idx = tuple((ijk[offset:offset + 30000, None, :] + xyz).transpose(2, 0, 1)); dens, v = rho[idx], esp[idx] * 627.5094740631
        for a, b, _ in itertools.permutations([1, 2, 4]):
            tet = [0, a, a + b, 7]; codes = (dens[:, tet] >= iso) @ np.array([1, 2, 4, 8])
            for code in range(1, 8):
                if not (sel := (codes == code) | (codes == 15 - code)).any(): continue
                u = [x for j, x in enumerate(tet) if code & (1 << j)]; w = [x for x in tet if x not in u]
                if len(u) > len(w): u, w = w, u
                def edge(i, j):
                    t = (iso - dens[sel, i]) / (dens[sel, j] - dens[sel, i]); vv = v[sel, i] + t * (v[sel, j] - v[sel, i])
                    ext[0], ext[1] = min(ext[0], float(vv.min())), max(ext[1], float(vv.max())); return np.column_stack((pts[i] + t[:, None] * (pts[j] - pts[i]), vv))
                z = [edge(i, j) for i in u for j in w]; tri(z[0], z[1], z[2])
                if len(z) == 4: tri(z[1], z[3], z[2])
    if (area := float(tot[:, 0].sum())) <= 0: raise ValueError("未找到等密度面")
    pos, neg = tot; res = dict(esp_area=area, esp_pos_area=pos[0], esp_neg_area=neg[0], esp_neg_fraction=neg[0] / area, esp_avg=(pos[1] + neg[1]) / area, mpi=(pos[1] - neg[1]) / area, esp_range=ext[1] - ext[0])
    if min(pos[0], neg[0]) > area * 1e-10:
        vp, vn = [max(0, c / a - (b / a) ** 2) for a, b, c in tot]; res["esp_variance"] = vp + vn
        if vp + vn > 0: res["esp_balance"] = vp * vn / (vp + vn) ** 2
    return {k: float(v) for k, v in res.items()}
def surface(g, fchk, exe, scr, env, nproc):
    import numpy as np
    if not (tool := g._find_g_tool(exe, "cubegen")): raise ValueError("表面指标需要 cubegen")
    grids = []
    for prop in ("density", "potential"):
        target = scr / (prop + ".cube")
        if g._tool_runner.get()([tool, str(nproc), prop + "=scf", str(fchk), str(target), "-3", "h"], cwd=str(scr), env=env, capture_output=True, text=True, timeout=600, **g._subproc_flags()).returncode or not target.exists(): raise ValueError("cubegen 未生成完整网格")
        if target.stat().st_size > 300 * 1024 ** 2: raise ValueError("网格过大，请缩小计算体系")
        grids.append(g._read_gaussian_cube(target))
    if not np.allclose(grids[0][1:], grids[1][1:]): raise ValueError("ESP 网格坐标不匹配")
    return integrate(grids[0][0], grids[1][0], grids[0][2:])
def _seq_table(block, pattern):
    rows = []
    for line in block.splitlines():
        if (m := re.match(pattern, line)) and int(m[1]) == len(rows) + 1: rows.append(float(m[2]))
        elif rows: break
    return rows
def parse(text):
    props = {}
    if (hits := re.findall(r"Exact polarizability:\s*([^\n]+)", text)) and len(p := hits[-1].replace("D", "E").split()) >= 6:
        x, a, y, b, c, z = (float(t) for t in p[:6]); props.update(polar_iso=(x + y + z) / 3, polar_aniso=math.sqrt(((x - y) ** 2 + (x - z) ** 2 + (z - y) ** 2) / 2 + 3 * (a * a + b * b + c * c)))
    for kind, v, nm, f in re.findall(r"Excited State\s+\d+:\s+(Singlet|Triplet)\S*\s+([\d.]+)\s+eV\s+([\d.]+)\s+nm\s+f=\s*([\d.]+)", text):
        if 0 < float(v) < props.get(k := ("td_s1" if kind == "Singlet" else "td_t1"), math.inf):
            props[k] = float(v)
            if k == "td_s1": props.update(td_f=float(f), td_lambda=float(nm))
    if (marks := list(re.finditer(r"Hirshfeld charges, spin densities, dipoles, and CM5 charges", text, re.I))) and (rows := _seq_table(text[marks[-1].end():], r"^\s*(\d+)\s+[A-Za-z]+\s+([-+]?\d+\.\d+)\s+")): props["charges"] = rows
    if "Summary of Natural Population Analysis:" in text and (vals := _seq_table(text.rsplit("Summary of Natural Population Analysis:", 1)[1], r"^\s*[A-Za-z]+\s+(\d+)\s+([-+]?\d+\.\d+)")): props["npa"] = vals
    if enthalpy := re.findall(r"Sum of electronic and thermal Enthalpies=\s*([-+0-9.DEd]+)", text):
        modes = [float(x) for line in re.findall(r"Frequencies --\s+([^\n]+)", text) for x in line.split() if re.fullmatch(r"[-+0-9.]+", x)]
        if modes and min(modes) < -10: raise ValueError("存在虚频，无法可靠报告键解离焓")
        props["enthalpy"] = float(enthalpy[-1].replace("D", "E"))
    return props
def remember(vault, task):
    import qc_vault as qc
    try:
        if not (path := vault.parent / "archives" / (task["task_id"] + ".zip")).is_file() or task["field"] not in _CKPT: return
        with zipfile.ZipFile(path) as z:
            if "01/job.chk" not in z.namelist() and "01/job.fchk" not in z.namelist(): return
        with closing(qc.connect(vault)) as db, db:
            db.execute("CREATE TABLE IF NOT EXISTS checkpoint(s,p,tid,PRIMARY KEY(s,p))"); db.execute("INSERT OR REPLACE INTO checkpoint VALUES(?,?,?)", (qc.canonical_smiles(task["smiles"]), qc.normalize_protocol(task["params"].get("protocol"))[0], task["task_id"]))
    except (OSError, sqlite3.Error, zipfile.BadZipFile, ValueError, KeyError): pass
def previous(g, vault, s, protocol, exe, nproc):
    if Path(vault).name != "gaussian.sqlite3": return
    import qc_vault as qc
    with closing(qc.connect(vault)) as db:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE name='checkpoint'").fetchone(): return
        row = db.execute("SELECT tid FROM checkpoint WHERE s=? AND p=?", (qc.canonical_smiles(s), qc.normalize_protocol(protocol)[0])).fetchone()
    if not row or not re.fullmatch(r"[a-f0-9]{32}", row[0]) or not (path := Path(vault).parent / "archives" / (row[0] + ".zip")).is_file(): return
    with tempfile.TemporaryDirectory() as td, zipfile.ZipFile(path) as z:
        scr, env = Path(td), dict(os.environ, GAUSS_SCRDIR=td, GAUSS_EXEDIR=str(exe.parent))
        for name in ("job.fchk", "Test.FChk", "test.fchk", "job.chk"):
            if "01/" + name in z.namelist():
                with z.open("01/" + name) as src, (scr / name).open("wb") as dst: shutil.copyfileobj(src, dst)
                if fchk := g._ensure_fchk(scr, exe, env): return surface(g, fchk, exe, scr, env, nproc)
def compute(g, task, protocol, info, vault, nproc, mem, timeout):
    import qc_vault as qc; f, s, exe = task["field"], task["smiles"], Path(info["exe"])
    if f in SURFACE and (data := previous(g, vault, s, protocol, exe, nproc)): return data, "归档检查点 + cubegen · ρ=0.001"
    sp = " ".join(t for t in qc.sp_model_key(protocol)[1].split() if t.lower() != "sp"); charge, mult, initial = g.smiles_to_3d(s)
    if charge != 0 or mult != 1 or "." in s: raise ValueError("扩展量化指标仅支持中性闭壳层单分子")
    tag = f"{info['version'] or 'Gaussian'} ({protocol})"
    run = lambda coords, route, q=0, grid=False, m=None, title="MolScreen properties": g._run_gaussian_job(g.build_gjf_from_coords(q, m if m is not None else (2 if q else 1), coords, title, route, nproc=nproc, mem_gb=mem), str(exe), nproc=nproc, timeout_sec=timeout, extension="surface" if grid else "electronic")
    def save_opt(smi, rec, q=charge, m=mult):
        if rec.get("opt_xyz") and rec.get("scf_h") is not None: qc.store_bundle(smi, protocol, {**rec, "protocol": protocol, "charge": q, "mult": m}, method=tag, db_path=vault)
    neutral, cached = None, qc.get_molecule_record(s, protocol, db_path=vault) or {}
    coords = initial if f == "calc_bde" else (cached.get("opt_xyz") or "").splitlines()
    if not coords:
        if f in SURFACE: return run(initial, protocol, grid=True)["surface"], "Gaussian + cubegen · ρ=0.001"
        neutral = run(initial, protocol); coords = neutral.get("opt_xyz", "").splitlines(); save_opt(s, neutral)
    if not coords: raise ValueError("未得到优化结构")
    if f in SURFACE: return run(coords, sp, grid=True)["surface"], "Gaussian + cubegen · ρ=0.001"
    if f.startswith("calc_npa"):
        if len(ch := run(coords, sp + " Pop=NPA")["npa"]) != len(coords): raise ValueError("NPA 电荷输出不完整")
        return {"calc_npa_min": min(ch), "calc_npa_max": max(ch)}, "Gaussian · NPA"
    if f == "calc_bde":
        from rdkit import Chem; mol = Chem.AddHs(Chem.MolFromSmiles(s)); matches = mol.GetSubstructMatches(Chem.MolFromSmarts(task["params"]["bond"]), uniquify=True)
        if len(matches) != 1 or len(matches[0]) != 2: raise ValueError("均裂需唯一匹配一条单键")
        i, j = matches[0]; bond = mol.GetBondBetweenAtoms(i, j)
        if not bond or bond.IsInRing() or bond.GetBondTypeAsDouble() != 1 or any(a.GetFormalCharge() for a in mol.GetAtoms()): raise ValueError("仅支持不带电的非环单键均裂")
        broken = Chem.RWMol(mol); broken.RemoveBond(i, j); frags = Chem.GetMolFrags(broken)
        if len(frags) != 2: raise ValueError("断键未生成两个片段")
        parent = run(coords, sp + " Opt Freq"); coords = parent["opt_xyz"].splitlines()
        if len(coords) != mol.GetNumAtoms(): raise ValueError("断键计算原子数不一致")
        tot = -parent["enthalpy"] + sum(run([coords[k] for k in frag], sp + (" Opt Freq" if len(frag) > 1 else " Freq"), 0, m=2, title="Radical")["enthalpy"] for frag in frags)
        return {f: tot * qc.KCAL_PER_HARTREE}, "Gaussian · 均裂 298 K 单重态 → 双重态 + 双重态"
    if f == "calc_pair":
        import numpy as np; ref = task["params"]["reference"]; q, m, start = g.smiles_to_3d(ref)
        if q != 0 or m != 1 or "." in ref: raise ValueError("配对分子需中性闭壳层")
        has_opt, ok = bool(re.search(r"\bopt\b", protocol or "", re.I)), lambda r: bool(r and r.get("opt_xyz") and r.get("scf_h") is not None)
        def get_opt(smi, init_c, qv, mv, *cands):
            for c in cands:
                if has_opt and ok(c): return c
            rec = run(init_c, sp + " Opt"); save_opt(smi, rec, qv, mv); return rec
        def pts(r): at = g._parse_xyz_lines(r["opt_xyz"]); return [a[0] for a in at], np.array([a[1:] for a in at])
        left, right = get_opt(s, coords, charge, mult, neutral, cached), get_opt(ref, start, q, m, qc.get_molecule_record(ref, protocol, db_path=vault) or {})
        names, x = pts(left); more, y = pts(right); y = y @ np.array([[0.96, -0.28, 0], [0.28, 0.96, 0], [0, 0, 1]]); i, j = int(x[:, 0].argmax()), int(y[:, 0].argmin())
        y += x[i] + np.array([1.95 if {names[i], more[j]} in ({"O", "H"}, {"N", "H"}) else 2.8, 0.18, -0.12]) - y[j]
        combo = run([f"{a} {' '.join(map(str, r))}" for a, r in zip(names + more, np.vstack((x, y)))], sp + " Opt=(MaxCycles=120) NoSymm")
        return {f: (combo["scf_h"] - left["scf_h"] - right["scf_h"]) * qc.KCAL_PER_HARTREE}, "Gaussian · 单构型结合能，未校正 BSSE"
    if f in ("est_oxidation", "est_reduction"):
        q, route = (1 if f == "est_oxidation" else -1), sp + " SCRF=(SMD,Solvent=Water) Opt"; neutral = run(coords, route)
        if not (xyz := neutral.get("opt_xyz", "").splitlines()): raise ValueError("未获得水相中性几何")
        if not (ion := run(xyz, route, q)).get("opt_xyz"): raise ValueError("未获得水相离子几何")
        return {f: q * (ion["scf_h"] - neutral["scf_h"]) * qc.HARTREE_TO_EV - 4.44}, "SMD(水) · 优化电子能差，vs SHE 4.44 V，无热修正"
    if f == "calc_exciton":
        e = [run(coords, sp, q)["scf_h"] for q in (0, 1, -1)]
        return {f: (e[1] - e[0]) * qc.HARTREE_TO_EV - (e[0] - e[2]) * qc.HARTREE_TO_EV - run(coords, sp + " TD=(Singlets,NStates=3)")["td_s1"]}, "气相垂直 ΔSCF · IP − EA − S₁"
    if f.startswith("td_"):
        out = ({k: v for k, v in run(coords, sp + " TD=(Singlets,NStates=3)").items() if k in ("td_s1", "td_lambda", "td_f")} if f != "td_t1" else {})
        if f in ("td_t1", "td_est") and "td_t1" in (trp := run(coords, sp + " TD=(Triplets,NStates=3)")): out["td_t1"] = trp["td_t1"]
        if "td_s1" in out and "td_t1" in out: out["td_est"] = out["td_s1"] - out["td_t1"]
        if f not in out: raise ValueError("TD-DFT 未返回所需激发态")
        return out, "Gaussian TD-DFT · 垂直激发"
    if f in ("polar_iso", "polar_aniso"): r = run(coords, sp + " Polar"); return {k: r[k] for k in ("polar_iso", "polar_aniso")}, "Gaussian Polar · 静态张量"
    factor, r = qc.HARTREE_TO_EV, run(coords, sp + " Pop=Hirshfeld"); e0, vals = r["scf_h"], {}
    if len(r.get("charges", [])) == len(coords): vals.update(hirshfeld_min=min(r["charges"]), hirshfeld_max=max(r["charges"]))
    if f == "solvation_water": vals[f] = (run(coords, sp + " SCRF=(SMD,Solvent=Water)")["scf_h"] - e0) * qc.KCAL_PER_HARTREE; return vals, "Gaussian · SMD 水相与气相单点差"
    for q, v, fu, reorg in ((1, "vip", "fukui_minus", "reorg_hole"), (-1, "vea", "fukui_plus", "reorg_electron")):
        if f not in DERIVED | {v, fu, reorg}: continue
        ion = run(coords, sp + " Pop=Hirshfeld", q); vals[v] = q * (ion["scf_h"] - e0) * factor
        if len(ion.get("charges", [])) == len(coords) == len(r.get("charges", [])): vals[fu] = max(q * (b - a) for a, b in zip(r["charges"], ion["charges"]))
        if f == reorg: opt = run(coords, sp + " Opt", q); vals[f] = ((ion["scf_h"] - opt["scf_h"]) + (run(opt["opt_xyz"].splitlines(), sp)["scf_h"] - e0)) * factor
    return derive(vals), "Gaussian · Hirshfeld / ΔSCF" + (" · 四点法" if f.startswith("reorg_") else "")
