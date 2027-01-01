"""Offline QET subprocess (single-shot or persistent --serve worker). Only atom symbols, coordinates and charge cross the boundary."""
import contextlib, hashlib, json, math, os, site, sys
from pathlib import Path
folder = Path(os.environ.get("MOLSCREEN_FAST_DIR") or (Path(os.environ.get("MOLSCREEN_DATA_DIR") or (Path(__file__).resolve().parent / "data")) / "fast-v1"))
REV = "QET-PES-MatPES-PBE-2025.2@b6e610e"
HASHES = {
    "state.pt": "1f45b09d4d94b827bfc3b64affe6fb340098c70bec2eef5940e1f2c71e182bfa",
    "model.pt": "ef351474f425023947861d655f83f12a7d87f1fd1dcffc09adf148fa0fef2b9c",
    "model.json": "13a73ae4c067b36fb56e36b171f1b4b77b1ed0cbb7e5eeee4440e64638d73e09",
}

def _load():
    os.environ.update(HF_HUB_OFFLINE="1", WANDB_MODE="disabled", AWS_EC2_METADATA_DISABLED="true",
        OMP_NUM_THREADS="1", MKL_NUM_THREADS="1", OPENBLAS_NUM_THREADS="1", MPLCONFIGDIR=str(folder / "mpl"),
        TORCH_HOME=str(folder / "cache"), TEMP=str(folder), TMP=str(folder))
    for name, digest in HASHES.items():
        if hashlib.sha256((folder / "qet" / name).read_bytes()).hexdigest() != digest:
            raise RuntimeError("QET weights")
    site.addsitedir(str(folder / "packages"))
    site.addsitedir(str(folder.parent.parent / "uma/packages"))
    import matgl, torch
    from pymatgen.core import Molecule
    return matgl.load_model(str(folder / "qet")).model.eval(), torch, Molecule

def _eval(model, torch, Molecule, inputs):
    out = []
    with torch.no_grad():
        for symbols, xyz, charge in inputs:
            try:
                m = Molecule(symbols, xyz, charge=charge, spin_multiplicity=1)
                model.predict_structure(m, total_charge=torch.tensor([float(charge)]))
                q = model.feature_dict["charge"].flatten().tolist()
                if len(q) != len(symbols) or not all(math.isfinite(x) for x in q) or abs(sum(q) - charge) > 1e-4:
                    raise ValueError("charge mismatch")
                r = dict(charges=q, symbols=symbols, net=charge, method=REV)
                if charge == 0:
                    r["pointMu"] = math.hypot(*(sum(v * pos[j] for v, pos in zip(q, xyz)) for j in range(3))) * 4.80320471
                out.append(r)
            except (ValueError, KeyError, IndexError, TypeError, RuntimeError, ArithmeticError):
                out.append(None)
    return out

def run(inputs):
    return _eval(*_load(), inputs)

def serve():
    real_out = sys.stdout
    with contextlib.redirect_stdout(sys.stderr):
        model, torch, Molecule = _load()
    real_out.write('{"ready":true}\n')
    real_out.flush()
    for line in sys.stdin:
        line = line.strip()
        if not line: continue
        try:
            with contextlib.redirect_stdout(sys.stderr):
                res = _eval(model, torch, Molecule, json.loads(line))
            real_out.write(json.dumps({"ok": True, "result": res}, allow_nan=False) + "\n")
        except Exception as exc:
            real_out.write(json.dumps({"ok": False, "error": str(exc)[:160]}, allow_nan=False) + "\n")
        real_out.flush()

if __name__ == "__main__":
    if "--serve" in sys.argv: serve()
    else: print(json.dumps(run(json.load(sys.stdin)), allow_nan=False))
