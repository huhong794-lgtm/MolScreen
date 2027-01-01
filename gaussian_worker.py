"""Gaussian (g16 / g09) + Multiwfn quantum chemistry worker for Windows & Linux."""
import argparse, json, math, os, re, shutil, subprocess, sys, tempfile
from contextvars import ContextVar
from pathlib import Path

_tool_runner = ContextVar("tool_runner", default=subprocess.run)
BASE = Path(__file__).resolve().parent
if str(BASE / "runtime") not in sys.path: sys.path.insert(0, str(BASE / "runtime"))
import dft_archive, qc_vault, quantum_plus as qp

HARTREE_TO_EV, KCAL_PER_HARTREE, EV_TO_KCAL, BOHR_TO_ANG = qc_vault.HARTREE_TO_EV, qc_vault.KCAL_PER_HARTREE, qc_vault.EV_TO_KCAL, 0.529177210903
SUPPORTED_FIELDS = set(qc_vault.VAULT_FIELDS) | qp.FIELDS
ATOMIC_SYMBOLS = {
    1: "H", 2: "He", 3: "Li", 4: "Be", 5: "B", 6: "C", 7: "N", 8: "O", 9: "F", 10: "Ne", 11: "Na", 12: "Mg", 13: "Al", 14: "Si", 15: "P",
    16: "S", 17: "Cl", 18: "Ar", 19: "K", 20: "Ca", 21: "Sc", 22: "Ti", 23: "V", 24: "Cr", 25: "Mn", 26: "Fe", 27: "Co", 28: "Ni", 29: "Cu",
    30: "Zn", 31: "Ga", 32: "Ge", 33: "As", 34: "Se", 35: "Br", 36: "Kr", 37: "Rb", 38: "Sr", 47: "Ag", 48: "Cd", 50: "Sn", 53: "I", 55: "Cs", 56: "Ba",
}
_MW_NAMES, _NUM_RE = ("Multiwfn_noGUI.exe", "Multiwfn.exe", "Multiwfn_noGUI", "Multiwfn"), r"[-+0-9.EeDd]+"

def _dfloat(s): return float(s.replace("D", "E").replace("d", "e"))
def _fmt_xyz(sym, x, y, z): return f" {sym:<3s}  {x:14.8f}  {y:14.8f}  {z:14.8f}"
def _subproc_flags(): return {"creationflags": getattr(subprocess, "CREATE_NO_WINDOW", 0)} if os.name == "nt" else {}
def _run_tool(cmd, cwd, env, timeout, **extra): return _tool_runner.get()(cmd, cwd=str(cwd), env=env, capture_output=True, text=True, timeout=timeout, **_subproc_flags(), **extra)
def _worker_vault_path():
    if env_p := os.environ.get("MOLSCREEN_QC_VAULT"): return Path(env_p)
    return (BASE / "releases" / "qc-vault.sqlite") if (BASE / "releases").is_dir() else (Path.home() / ".cache" / "molscreen" / "qc-vault.sqlite")
def _first_file(candidates):
    for c in candidates:
        try:
            if c.is_file(): return c.resolve()
        except OSError: continue
    return None
def _which_paths(cmds): return [Path(f) for cmd in cmds if (f := shutil.which(cmd))]
def find_gaussian(override=None):
    """Locate Gaussian g16 or g09 binary on Windows or Linux."""
    candidates = [Path(p) for p in (override, os.environ.get("MOLSCREEN_GAUSSIAN_EXE")) if p]
    for env_key in ("GAUSS_EXEDIR", "g16root", "g09root"):
        candidates.extend(sub / nm for part in os.environ.get(env_key, "").split(os.pathsep) if part.strip()
                          for p in (Path(part.strip()),) for sub in (p, p / "g16", p / "g09") for nm in ("g16.exe", "g16", "g09.exe", "g09"))
    candidates.extend(_which_paths(("g16", "g09", "g16.exe", "g09.exe")))
    if os.name == "nt":
        candidates.extend(Path(f"{d}\\{f}\\{e}") for d in ("C:", "D:", "E:", "F:") for f, e in (("G16W", "g16.exe"), ("g16", "g16.exe"), ("G09W", "g09.exe"), ("g09", "g09.exe")))
    if resolved := _first_file(candidates):
        stem = resolved.stem.lower()
        return {"available": True, "exe": str(resolved), "version": "Gaussian 16" if "16" in stem else ("Gaussian 09" if "09" in stem else "Gaussian")}
    return {"available": False, "exe": None, "version": None}
def find_multiwfn(override=None):
    """Locate Multiwfn / Multiwfn_noGUI binary on Windows or Linux."""
    candidates = [c for raw in (override, *(os.environ.get(k, "").strip() for k in ("MOLSCREEN_MULTIWFN_EXE", "Multiwfnpath"))) if raw
                  for p in (Path(raw),) for c in ([p / nm for nm in _MW_NAMES] if p.is_dir() else [p])] + _which_paths(("Multiwfn_noGUI", "Multiwfn", "Multiwfn_noGUI.exe", "Multiwfn.exe"))
    roots, bins = (([b for d in ("C:", "D:", "E:", "F:") if Path(f"{d}\\").exists() for b in (Path(f"{d}\\"), Path(f"{d}\\Program Files"), Path(f"{d}\\Chem"), Path(f"{d}\\Soft"), Path(f"{d}\\Software"))], ("Multiwfn_noGUI.exe", "Multiwfn.exe"))
                   if os.name == "nt" else ((Path.home(), Path("/opt"), Path("/usr/local")), ("Multiwfn_noGUI", "Multiwfn")))
    for base_dir in roots:
        try:
            for d in (base_dir.glob("Multiwfn*") if base_dir.is_dir() else ()):
                if d.is_dir(): candidates.extend(d / b for b in bins)
                elif os.name == "nt" and d.is_file(): candidates.append(d)
        except OSError: pass
    return {"available": True, "exe": str(resolved)} if (resolved := _first_file(candidates)) else {"available": False, "exe": None}
def _find_g_tool(g_exe_path, tool_stem):
    g_dir = Path(g_exe_path).parent
    for nm in ((f"{tool_stem}.exe", tool_stem) if os.name == "nt" else (tool_stem,)):
        if (cand := g_dir / nm).is_file(): return str(cand)
    return shutil.which(tool_stem)

def smiles_to_3d(smiles):
    from rdkit import Chem
    from rdkit.Chem import AllChem
    if (mol := Chem.MolFromSmiles(smiles)) is None: raise ValueError("无法解析 SMILES")
    for atom in mol.GetAtoms(): atom.SetAtomMapNum(0)
    charge, mult, mol_h = int(Chem.GetFormalCharge(mol)), 1 + sum(a.GetNumRadicalElectrons() for a in mol.GetAtoms()), Chem.AddHs(mol)
    params = AllChem.ETKDGv3()
    params.randomSeed = 202612
    if AllChem.EmbedMolecule(mol_h, params) != 0 and AllChem.EmbedMolecule(mol_h, randomSeed=202612, useRandomCoords=True) != 0: raise ValueError("RDKit 无法为该分子生成合理初始 3D 构象")
    try: (AllChem.MMFFOptimizeMolecule if AllChem.MMFFHasAllMoleculeParams(mol_h) else AllChem.UFFOptimizeMolecule)(mol_h, maxIters=400)
    except RuntimeError: pass
    conf = mol_h.GetConformer()
    return charge, mult, [_fmt_xyz(a.GetSymbol(), *conf.GetAtomPosition(i)) for i, a in enumerate(mol_h.GetAtoms())]
def clean_route(protocol):
    raw = (protocol or "").strip()
    if not raw or raw == "DEMO_UNCONFIGURED": raw = qc_vault.DEFAULT_PROTOCOL
    if any(ch in raw for ch in ("\r", "\n", "%")): raise ValueError("Gaussian 计算协议包含非法换行或控制指令")
    route = raw.lstrip("#").strip()
    return "#" + (route if route.lower().startswith(("p ", "n ", "t ")) else "P " + route)
def build_gjf_from_coords(charge, mult, coord_lines, title, protocol, nproc=4, mem_gb=4, chk_name="job.chk"):
    header = ([f"%chk={chk_name}"] if chk_name else []) + [f"%nprocshared={max(1, int(nproc or 4))}", f"%mem={max(1, int(mem_gb or 4))}GB"]
    return "\n".join([*header, clean_route(protocol), "", re.sub(r"[\r\n]+", " ", str(title or "MolScreen"))[:120], "", f"{int(charge)} {int(mult)}", *coord_lines, "", ""])
def build_gjf(smiles, title, protocol, nproc=4, mem_gb=4, chk_name="job.chk"):
    return build_gjf_from_coords(*smiles_to_3d(smiles), title, protocol, nproc=nproc, mem_gb=mem_gb, chk_name=chk_name)

def _float_tokens(line_tail): return [_dfloat(tok) for tok in re.findall(r"[-+]?\d*\.\d+(?:[EDed][-+]?\d+)?|[-+]?\d+", line_tail)]
def _elem_sym(anum):
    if sym := ATOMIC_SYMBOLS.get(anum): return sym
    try:
        from rdkit import Chem
        return Chem.GetPeriodicTable().GetElementSymbol(anum)
    except Exception: return "X"
def parse_optimized_xyz(log_text):
    """Extract the final Standard orientation (or Input orientation) Cartesian coordinates from Gaussian log."""
    blocks = []
    for m in re.finditer(r"(?:Standard|Input) orientation:\r?\n(?:.*\r?\n){4}([\s\S]*?)\r?\n\s*---", log_text):
        coords = [(_elem_sym(int(p[1])), float(p[3]), float(p[4]), float(p[5]))
                  for row in m.group(1).splitlines() if len(p := row.split()) >= 6 and p[0].isdigit() and p[1].isdigit() and int(p[1]) > 0]
        if coords: blocks.append(coords)
    return "\n".join(_fmt_xyz(*row) for row in blocks[-1]) if blocks else None
def parse_all_log_metrics(log_text):
    """Extract SCF energy, HOMO, LUMO, gap, dipole, and converged 3D coordinates from one Gaussian log."""
    if "Normal termination of Gaussian" not in log_text:
        tail = [ln.strip() for ln in log_text.splitlines()[-12:] if ln.strip()]
        raise ValueError(f"Gaussian 未正常结束：{(tail[-1] if tail else '未正常收敛结束')[:160]}")
    out = {}
    if scf := re.findall(rf"SCF Done:\s+E\([^)]+\)\s*=\s*({_NUM_RE})", log_text): out["scf_h"] = _dfloat(scf[-1])
    orbs, in_orb = {"Alpha  occ.": [], "Alpha virt.": [], "Beta  occ.": [], "Beta virt.": []}, False
    for line in log_text.splitlines():
        if "eigenvalues --" in line:
            for tag, bucket in orbs.items():
                if f"{tag} eigenvalues --" in line:
                    if tag == "Alpha  occ." and not in_orb:
                        for b in orbs.values(): b.clear()
                    in_orb = True
                    bucket.extend(_float_tokens(line.split("--", 1)[1]))
                    break
        elif in_orb and line.strip(): in_orb = False
    if orbs["Alpha  occ."] and orbs["Alpha virt."]:
        homo_h = max(orbs["Alpha  occ."][-1], orbs["Beta  occ."][-1]) if orbs["Beta  occ."] else orbs["Alpha  occ."][-1]
        lumo_h = min(orbs["Alpha virt."][0], orbs["Beta virt."][0]) if orbs["Beta virt."] else orbs["Alpha virt."][0]
        out.update(homo_h=homo_h, lumo_h=lumo_h, gap_h=lumo_h - homo_h)
    if mu := re.findall(rf"Dipole moment \(field-independent basis, Debye\):\s*[\r\n]+\s*X=\s*{_NUM_RE}\s+Y=\s*{_NUM_RE}\s+Z=\s*{_NUM_RE}\s+Tot=\s*({_NUM_RE})", log_text): out["mu_debye"] = _dfloat(mu[-1])
    if opt_xyz := parse_optimized_xyz(log_text): out["opt_xyz"] = opt_xyz
    return out
def parse_gaussian_log(log_text, field, unit):
    m = parse_all_log_metrics(log_text)
    if field in {"homo", "homo_eV", "lumo", "lumo_eV", "gap", "gap_eV"}:
        if "homo_h" not in m or "lumo_h" not in m: raise ValueError("Gaussian 输出中未找到占据/空轨道本征值")
        if field in {"homo", "lumo"}: return m[field + "_h"] * (1.0 if unit == "Hartree" else HARTREE_TO_EV)
        return m[field[:4] + "_h"] * HARTREE_TO_EV if field in {"homo_eV", "lumo_eV"} else m["gap_h"] * (HARTREE_TO_EV if (unit == "eV" or field == "gap_eV") else 1.0)
    if field == "mu":
        if "mu_debye" not in m: raise ValueError("Gaussian 输出中未找到偶极矩 (Debye)")
        return m["mu_debye"]
    if field == "scf_energy":
        if "scf_h" not in m: raise ValueError("Gaussian 输出中未找到 SCF 能量")
        return m["scf_h"] * (KCAL_PER_HARTREE if unit == "kcal/mol" else (HARTREE_TO_EV if unit == "eV" else 1.0))
    raise ValueError(f"不支持直接从 log 提取指标 {field!r}")

def _ensure_fchk(scr, g_exe_path, env):
    for name in ("job.fchk", "Test.FChk", "test.fchk"):
        if (p := scr / name).is_file() and p.stat().st_size > 0: return p
    chk, formchk, fchk = scr / "job.chk", _find_g_tool(g_exe_path, "formchk"), scr / "job.fchk"
    if not chk.is_file() or not formchk: return None
    _run_tool([formchk, str(chk), str(fchk)], scr, env, 120)
    return fchk if fchk.is_file() and fchk.stat().st_size > 0 else None
def _extract_esp_multiwfn(fchk_path, multiwfn_exe, scr):
    mw_path = Path(multiwfn_exe)
    proc = _run_tool([str(mw_path), str(fchk_path), "-silent"], scr, dict(os.environ, Multiwfnpath=str(mw_path.parent)), 600, input="12\n0\n-1\nq\n\n", errors="replace")
    out = proc.stdout + "\n" + proc.stderr
    ext = {m.group(1): m for m in re.finditer(rf"Global surface (minimum|maximum):\s*({_NUM_RE})\s*a\.u\.\s*at\s*({_NUM_RE})\s+({_NUM_RE})\s+({_NUM_RE})", out)}
    if "minimum" in ext and "maximum" in ext:
        return {"esp_min_kcal": _dfloat(ext["minimum"].group(2)) * KCAL_PER_HARTREE, "esp_max_kcal": _dfloat(ext["maximum"].group(2)) * KCAL_PER_HARTREE,
                "esp_min_xyz": [float(ext["minimum"].group(i)) for i in (3, 4, 5)], "esp_engine": "Multiwfn"}
    if m_kcal := re.search(rf"Minimal value:\s*({_NUM_RE})\s*kcal/mol\s+Maximal value:\s*({_NUM_RE})\s*kcal/mol", out):
        return {"esp_min_kcal": _dfloat(m_kcal.group(1)), "esp_max_kcal": _dfloat(m_kcal.group(2)), "esp_min_xyz": None, "esp_engine": "Multiwfn"}
    return None
def _read_gaussian_cube(cube_path):
    import numpy as np
    with cube_path.open("r", encoding="utf-8", errors="replace") as f:
        for _ in range(2): f.readline()
        toks = f.readline().split()
        natoms, origin = abs(int(toks[0])), np.array([float(x) for x in toks[1:4]], dtype=float)
        (nx, vx), (ny, vy), (nz, vz) = [(int(t[0]), np.array([float(x) for x in t[1:4]], dtype=float)) for t in (f.readline().split() for _ in range(3))]
        for _ in range(natoms): f.readline()
        data = np.fromstring(f.read(), sep=" ", dtype=float)
    return data[: nx * ny * nz].reshape((nx, ny, nz)), origin, vx, vy, vz
def _extract_esp_cubegen(fchk_path, g_exe_path, scr, env, nproc=4):
    if not (cubegen := _find_g_tool(g_exe_path, "cubegen")): return None
    dens_cube, esp_cube = scr / "dens.cube", scr / "esp.cube"
    for prop, target in (("density=scf", dens_cube), ("potential=scf", esp_cube)): _run_tool([cubegen, str(max(1, nproc)), prop, str(fchk_path), str(target), "-2", "h"], scr, env, 300)
    if not dens_cube.is_file() or not esp_cube.is_file(): return None
    import numpy as np
    rho, origin, vx, vy, vz = _read_gaussian_cube(dens_cube)
    esp, iso, esp_samples, pos_samples, sl = _read_gaussian_cube(esp_cube)[0], 0.001, [], [], slice(None)
    ix, iy, iz = np.meshgrid(*(np.arange(n) for n in rho.shape), indexing="ij")
    for sl_a, sl_b, step_vec in (((slice(0, -1), sl, sl), (slice(1, None), sl, sl), vx), ((sl, slice(0, -1), sl), (sl, slice(1, None), sl), vy), ((sl, sl, slice(0, -1)), (sl, sl, slice(1, None)), vz)):
        ra, rb = rho[sl_a], rho[sl_b]
        if not np.any(mask := (ra >= iso) ^ (rb >= iso)): continue
        denom = rb[mask] - ra[mask]
        t = np.clip(np.where(np.abs(denom) > 1e-14, (iso - ra[mask]) / denom, 0.5), 0.0, 1.0)
        ea, eb = esp[sl_a][mask], esp[sl_b][mask]
        esp_samples.append(ea + t * (eb - ea))
        pos_samples.append((origin + ix[sl_a][mask, None] * vx + iy[sl_a][mask, None] * vy + iz[sl_a][mask, None] * vz + t[:, None] * step_vec) * BOHR_TO_ANG)
    if not esp_samples: return None
    all_esp, all_pos = np.concatenate(esp_samples), np.vstack(pos_samples)
    min_idx, max_idx = int(np.argmin(all_esp)), int(np.argmax(all_esp))
    return {"esp_min_kcal": float(all_esp[min_idx]) * KCAL_PER_HARTREE, "esp_max_kcal": float(all_esp[max_idx]) * KCAL_PER_HARTREE, "esp_min_xyz": [round(float(c), 6) for c in all_pos[min_idx]], "esp_engine": "cubegen"}
def extract_esp_surface(scr, g_exe_path, env, multiwfn_exe=None, nproc=4):
    if (fchk := _ensure_fchk(scr, g_exe_path, env)) is None: return None
    if (mw := find_multiwfn(multiwfn_exe))["available"]:
        try:
            if res := _extract_esp_multiwfn(fchk, mw["exe"], scr): return res
        except Exception: pass
    try: return _extract_esp_cubegen(fchk, g_exe_path, scr, env, nproc=nproc)
    except Exception: return None

def _parse_xyz_lines(xyz_text): return [(p[0], float(p[1]), float(p[2]), float(p[3])) for ln in (xyz_text or "").splitlines() if len(p := ln.split()) >= 4]
def place_ion_coordinate(xyz_text, ion_name, esp_min_xyz=None):
    """Place coordinating cation near the strongest nucleophilic site without steric clash."""
    spec = qc_vault.ION_SPECS[qc_vault.normalize_ion(ion_name)]
    target_d, atoms = spec["dist_ang"], _parse_xyz_lines(xyz_text)
    if not atoms: raise ValueError("缺少单分子 3D 坐标用于构建离子配位结构")
    dist = lambda p, q: math.sqrt(sum((p[i] - q[i]) ** 2 for i in range(3)))
    norm = lambda v: tuple(c / l for c in v) if (l := math.sqrt(sum(c * c for c in v))) > 1e-8 else (1.0, 0.0, 0.0)
    if isinstance(esp_min_xyz, str):
        try: esp_min_xyz = json.loads(esp_min_xyz)
        except Exception: esp_min_xyz = None
    if isinstance(esp_min_xyz, (list, tuple)) and len(esp_min_xyz) == 3:
        ep = tuple(float(c) for c in esp_min_xyz)
        ap = min([a for a in atoms if a[0] != "H"] or atoms, key=lambda a: dist(a[1:], ep))[1:]
        u = norm(tuple(ep[i] - ap[i] for i in range(3)))
    else:
        prio = {"O": 0, "N": 1, "F": 2, "S": 3, "P": 4, "Cl": 5}
        anchor = min([a for a in atoms if a[0] in prio] or [a for a in atoms if a[0] != "H"] or atoms, key=lambda a: prio.get(a[0], 9))
        ap = anchor[1:]
        nbrs = [a for a in atoms if a is not anchor and dist(ap, a[1:]) < 1.85]
        u = norm(tuple(-sum(n[i + 1] - ap[i] for n in nbrs) / len(nbrs) for i in range(3))) if nbrs else norm(tuple(ap[i] - sum(a[i + 1] for a in atoms) / len(atoms) for i in range(3)))
    cand = [ap[i] + target_d * u[i] for i in range(3)]
    for _ in range(12):
        if min(dist(cand, a[1:]) for a in atoms) >= target_d * 0.86: break
        cand = [cand[i] + 0.18 * u[i] for i in range(3)]
    return [*(_fmt_xyz(*a) for a in atoms), _fmt_xyz(spec["symbol"], *cand)], spec

def _run_gaussian_job(gjf_text, exe_path, nproc=4, multiwfn_exe=None, want_esp=False, timeout_sec=3600, extension=None):
    exe_p = Path(exe_path)
    with tempfile.TemporaryDirectory(prefix="molscreen-g16-") as scratch, dft_archive.scratch(scratch):
        scr, env = Path(scratch), {**os.environ, "GAUSS_EXEDIR": os.environ.get("GAUSS_EXEDIR", str(exe_p.parent)), "GAUSS_SCRDIR": scratch}
        inp_file, log_file = scr / "job.gjf", scr / "job.log"
        inp_file.write_text(gjf_text, encoding="ascii")
        proc = _run_tool([str(exe_p), str(inp_file), str(log_file)], scr, env, timeout_sec)
        log_text = log_file.read_text(encoding="utf-8", errors="replace") if log_file.exists() else (proc.stdout + "\n" + proc.stderr)
        if not log_file.is_file() and log_text: log_file.write_text(log_text, encoding="utf8")
        metrics = parse_all_log_metrics(log_text)
        if extension == "surface":
            if not (fchk := _ensure_fchk(scr, exe_p, env)): raise ValueError("未生成 FCHK")
            metrics["surface"] = qp.surface(sys.modules[__name__], fchk, exe_p, scr, env, nproc)
        elif extension == "electronic": metrics.update(qp.parse(log_text))
        if want_esp and (esp_res := extract_esp_surface(scr, exe_p, env, multiwfn_exe=multiwfn_exe, nproc=nproc)): metrics.update(esp_res)
        return metrics
def _ensure_neutral_molecule(smiles, mol_id, protocol, g_info, nproc, mem_gb, multiwfn_exe, need_esp, timeout_sec, vault_db):
    cached = qc_vault.get_molecule_record(smiles, protocol, db_path=vault_db)
    has_esp = cached and cached.get("esp_min_kcal") is not None and cached.get("esp_max_kcal") is not None
    if cached and cached.get("scf_h") is not None and (not need_esp or has_esp): return cached
    preparation, (charge, mult, init_coords) = "", smiles_to_3d(smiles)
    shared_geo = None
    if not (cached and cached.get("opt_xyz")):
        try:
            import shared_dft
            shared_geo = shared_dft.faraday_geometry(smiles, protocol)
        except Exception: shared_geo = None
    if shared_geo and shared_geo.get("opt_xyz"):
        # Reuse pre-optimized shared geometry + ESP minimum site, running a fast basis-matched Gaussian SP for scf_h consistency!
        sp_lines = [ln for ln in shared_geo["opt_xyz"].splitlines() if ln.strip()]
        gjf = build_gjf_from_coords(charge, mult, sp_lines, f"{mol_id}-sp", qc_vault.sp_model_key(protocol)[1], nproc=nproc, mem_gb=mem_gb)
        need_fresh_esp = need_esp and shared_geo.get("esp_min_xyz") is None
        metrics = _run_gaussian_job(gjf, g_info["exe"], nproc=nproc, multiwfn_exe=multiwfn_exe, want_esp=need_fresh_esp, timeout_sec=timeout_sec)
        metrics["opt_xyz"] = shared_geo["opt_xyz"]
        if not need_fresh_esp and shared_geo.get("esp_min_xyz") is not None:
            metrics["esp_min_xyz"] = shared_geo["esp_min_xyz"]
            if shared_geo.get("esp_min_kcal") is not None: metrics["esp_min_kcal"] = shared_geo["esp_min_kcal"]
            if shared_geo.get("esp_max_kcal") is not None: metrics["esp_max_kcal"] = shared_geo["esp_max_kcal"]
        preparation = " · 共享库几何复用"
    elif cached and cached.get("opt_xyz") and need_esp and not has_esp:
        gjf = build_gjf_from_coords(charge, mult, [ln for ln in cached["opt_xyz"].splitlines() if ln.strip()], f"{mol_id}-esp", qc_vault.sp_model_key(protocol)[1], nproc=nproc, mem_gb=mem_gb)
        metrics = {**_run_gaussian_job(gjf, g_info["exe"], nproc=nproc, multiwfn_exe=multiwfn_exe, want_esp=True, timeout_sec=timeout_sec), "opt_xyz": cached["opt_xyz"]}
    else:
        if (os.name == "nt" and _tool_runner.get() is not subprocess.run and charge == 0 and mult == 1
                and re.search(r"\bopt\b", protocol or "", re.I) and not re.search(r"\b(ts|qst[23]|irc|modredundant|scan)\b", protocol or "", re.I)):
            try:
                import uma_bridge
                if uma_bridge.status() == "ready" and (proposed := uma_bridge.prepare(smiles, init_coords, _tool_runner.get())): init_coords, preparation = proposed, " · UMA-S-1.2.1 OMol preopt"
            except (ImportError, ValueError, RuntimeError, KeyError, TypeError, IndexError, ArithmeticError, OSError): pass  # Cancelled propagates
        gjf = build_gjf_from_coords(charge, mult, init_coords, mol_id, protocol, nproc=nproc, mem_gb=mem_gb)
        metrics = _run_gaussian_job(gjf, g_info["exe"], nproc=nproc, multiwfn_exe=multiwfn_exe, want_esp=(need_esp or find_multiwfn(multiwfn_exe)["available"]), timeout_sec=timeout_sec)
    esp_tag = f" + {metrics['esp_engine']}" if metrics.get("esp_engine") else ""
    method_str = f"{g_info['version'] or 'Gaussian'}{esp_tag} ({protocol}){preparation}"
    qc_vault.store_bundle(smiles, protocol, {**metrics, "protocol": protocol, "method": method_str, "charge": charge, "mult": mult}, method=method_str, db_path=vault_db)
    return qc_vault.get_molecule_record(smiles, protocol, db_path=vault_db)
def _ensure_single_ion_energy(protocol, ion_name, g_info, nproc, mem_gb, vault_db):
    ion_norm = qc_vault.normalize_ion(ion_name)
    if (cached := qc_vault.get_ion_energy(protocol, ion_norm, db_path=vault_db)) is not None: return cached[0]
    spec, (_, sp_route) = qc_vault.ION_SPECS[ion_norm], qc_vault.sp_model_key(protocol)
    gjf = build_gjf_from_coords(spec["charge"], spec["mult"], [_fmt_xyz(spec["symbol"], 0.0, 0.0, 0.0)], f"Ion-{ion_norm}", sp_route, nproc=max(1, min(4, nproc)), mem_gb=max(1, min(4, mem_gb)), chk_name="")
    metrics = _run_gaussian_job(gjf, g_info["exe"], nproc=1, want_esp=False, timeout_sec=300)
    if "scf_h" not in metrics: raise ValueError(f"无法获取 {ion_norm} 单离子参考能量")
    qc_vault.store_ion_energy(protocol, ion_norm, metrics["scf_h"], f"{g_info['version'] or 'Gaussian'} ({sp_route})", db_path=vault_db)
    return float(metrics["scf_h"])

def evaluate_task(task, gaussian_exe=None, multiwfn_exe=None, nproc=4, mem_gb=4, timeout_sec=3600, vault_db=None):
    info, params, field = find_gaussian(gaussian_exe), task.get("params") or {}, task["field"]
    _, protocol = qc_vault.normalize_protocol(params.get("protocol"))
    ver_label = info["version"] or "Gaussian"
    result = {**{k: task[k] for k in ("version", "task_id", "molecule_id", "field", "unit")}, "method": f"{ver_label} ({protocol})"}
    if field not in SUPPORTED_FIELDS: return {**result, "status": "error", "error": f"内置 Gaussian 引擎支持 {', '.join(sorted(SUPPORTED_FIELDS))}；指标 {field} 请配置自定义外部脚本"}
    vault_db = vault_db or _worker_vault_path()
    hit, problem = qc_vault.lookup(task, {"smiles": task["smiles"]}, db_path=vault_db)
    if problem: return {**result, "status": "error", "error": problem}
    if hit is not None: return {**result, "status": "ok", "value": float(hit[0]), "method": hit[1], "qc_bundle": dict(qc_vault.get_molecule_record(task["smiles"], protocol, db_path=vault_db) or {})}
    if not info["available"]: return {**result, "status": "error", "error": "计算节点未检测到 Gaussian (g16/g09)，请在节点配置或环境变量 GAUSS_EXEDIR 中指定 g16 / g09 可执行文件路径"}
    try:
        if field in qp.FIELDS:
            try:
                values, label = qp.compute(sys.modules[__name__], task, protocol, info, vault_db, nproc, mem_gb, timeout_sec)
                if field not in values or not math.isfinite(values[field]): raise ValueError("缺少有效量化结果 · " + field)
                method, bundle = f"{label} ({protocol})", {"extra_qc": values, "protocol": protocol}
                qc_vault.store_bundle(task["smiles"], protocol, bundle, method=method, db_path=vault_db)
                return {**result, "status": "ok", "method": method, "value": values[field], "qc_bundle": bundle}
            except (KeyError, TypeError, ArithmeticError, ImportError, IndexError) as exc: raise ValueError("扩展量化指标计算失败，请检查计算协议与输出") from exc
        mol_rec = _ensure_neutral_molecule(task["smiles"], task["molecule_id"], protocol, info, nproc, mem_gb, multiwfn_exe, field in {"esp_min", "esp_max", "binding_energy"}, timeout_sec, vault_db)
        if not mol_rec: raise ValueError("未能保存或读取单分子量化结果")
        if field in {"esp_min", "esp_max"} and mol_rec.get("esp_min_kcal") is None: raise ValueError("未能提取分子表面 ESP（请确认 Multiwfn 路径或 Gaussian formchk/cubegen 可用）")
        bundle_out = dict(mol_rec)
        if field == "binding_energy":
            ion_norm = qc_vault.normalize_ion(params.get("ion", "Li+"))
            ion_h = _ensure_single_ion_energy(protocol, ion_norm, info, nproc, mem_gb, vault_db)
            complex_lines, spec = place_ion_coordinate(mol_rec.get("opt_xyz") or "\n".join(smiles_to_3d(task["smiles"])[2]), ion_norm, esp_min_xyz=mol_rec.get("esp_min_xyz"))
            c_metrics = _run_gaussian_job(build_gjf_from_coords(int(mol_rec.get("charge") or 0) + spec["charge"], int(mol_rec.get("mult") or 1), complex_lines, f"{task['molecule_id']}-{ion_norm}", protocol, nproc=nproc, mem_gb=mem_gb, chk_name="complex.chk"), info["exe"], nproc=nproc, want_esp=False, timeout_sec=timeout_sec)
            if "scf_h" not in c_metrics: raise ValueError(f"{ion_norm} 配位复合物未输出收敛 SCF 能量")
            bind_method = f"{ver_label} ({protocol}) [{ion_norm}]"
            bind_entry = {"bind_kcal": (c_metrics["scf_h"] - float(mol_rec["scf_h"]) - ion_h) * KCAL_PER_HARTREE, "complex_h": c_metrics["scf_h"], "ion_h": ion_h, "complex_xyz": c_metrics.get("opt_xyz"), "method": bind_method}
            bundle_out["bindings"], result["method"] = {ion_norm: bind_entry}, bind_method
            qc_vault.store_bundle(task["smiles"], protocol, {"protocol": protocol, "bindings": {ion_norm: bind_entry}}, method=bind_method, db_path=vault_db)
        if (final_hit := qc_vault.lookup(task, {"smiles": task["smiles"]}, db_path=vault_db)[0]) is None: raise ValueError(f"计算完成但未能读取指标 {field}")
        if field != "binding_energy": result["method"] = mol_rec.get("method") or result["method"]
        result.update(status="ok", value=float(final_hit[0]), qc_bundle=bundle_out)
    except subprocess.TimeoutExpired: result.update(status="error", error=f"Gaussian 单分子计算超时（>{timeout_sec}s）")
    except (ValueError, OSError, RuntimeError) as exc: result.update(status="error", error=str(exc))
    return result

def run_cli(source, destination, gaussian_exe=None, multiwfn_exe=None, nproc=4, mem_gb=4):
    temp = tempfile.NamedTemporaryFile("w", dir=destination.parent, delete=False, encoding="utf-8")
    try:
        with temp as out, source.open(encoding="utf-8-sig") as inp:
            for line in inp:
                if not line.strip(): continue
                task = json.loads(line)
                with dft_archive.capture(os.getenv("MOLSCREEN_ARCHIVE"), task["task_id"], os.getenv("MOLSCREEN_KEEP_CHECKPOINTS") == "1") as archive:
                    rec = evaluate_task(task, gaussian_exe=gaussian_exe, multiwfn_exe=multiwfn_exe, nproc=nproc, mem_gb=mem_gb)
                if archive: rec["archive"] = archive
                out.write(json.dumps(rec, ensure_ascii=False, allow_nan=False) + "\n")
        os.replace(temp.name, destination)
    finally: Path(temp.name).unlink(missing_ok=True)

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for name, kw in (("source", dict(type=Path)), ("destination", dict(type=Path)), ("--exe", dict(default=None)), ("--multiwfn", dict(default=None)), ("--nproc", dict(type=int, default=int(os.environ.get("MOLSCREEN_GAUSSIAN_NPROC", 4)))), ("--mem-gb", dict(type=int, default=int(os.environ.get("MOLSCREEN_GAUSSIAN_MEM_GB", 4))))): p.add_argument(name, **kw)
    args = p.parse_args()
    run_cli(args.source, args.destination, gaussian_exe=args.exe, multiwfn_exe=args.multiwfn, nproc=args.nproc, mem_gb=args.mem_gb)
