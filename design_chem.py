"""Bounded, traceable molecular edits. Atom provenance survives canonicalisation."""
import csv, json
from collections import deque
from pathlib import Path
from time import monotonic
from rdkit import Chem
from rdkit.Chem import BRICS, rdDepictor, rdMolDescriptors
from rdkit.Chem.Draw import rdMolDraw2D
from rdkit.Chem.Scaffolds import MurckoScaffold
import catalog, rdkit_worker

OPS = dict(A="官能团替换", B="碳链长度调节", C="杂原子替换", D="取代位点调整", E="保留骨架与侧链优化", F="分子片段组合")
GROUPS = ["*O", "*N", "*F", "*Cl", "*S", "*C#N", "*C(=O)O", "*C(N)=O", "*OC", "*C(F)(F)F"]
FRAGS = ["*CCO", "*CNC", "*COC", "*S(N)(=O)=O", "*C(=O)N", "*c1ccccc1", "*CC#N", "*OC(=O)C"]
SIDE = ["*C", "*CC", "*CO", "*C(C)C", "*CCN", "*CCO"]
NAMES = {"尿素": "NC(N)=O", "urea": "NC(N)=O", "乙二醇": "OCCO", "乙醇": "CCO", "苯酚": "Oc1ccccc1", "甘氨酸": "NCC(=O)O", "咖啡因": "Cn1c(=O)c2c(ncn2C)n(C)c1=O", "乙酰胺": "CC(N)=O"}
SINGLE, _VAL, _SUB = Chem.BondType.SINGLE, {6: 4, 7: 3, 8: 2, 16: 2}, {6: [7, 8, 16], 7: [6, 8], 8: [16, 7], 16: [8]}

def origin(a): return a.GetIntProp("_seed") if a.HasProp("_seed") else -1
def scaffold(m): core = MurckoScaffold.GetScaffoldForMol(m); return set(m.GetSubstructMatch(core)) if core.GetNumAtoms() else set()
def tag(smi, lineage):
    m = parse(smi)
    for a, n in zip(m.GetAtoms(), lineage):
        if n >= 0: a.SetIntProp("_seed", n)
    return m
def parse(text, frag=False):
    if not isinstance(text, str) or not 0 < len(text.strip()) <= 450 or len(text.strip().split()) != 1: raise ValueError("请输入单一分子的 SMILES")
    mol = rdkit_worker.parse_molecule(text.strip())
    if len(Chem.GetMolFrags(mol)) != 1 or mol.GetNumAtoms() > (25 if frag else 80): raise ValueError("仅支持单一结构，母体最多 80 个原子，片段最多 25 个原子")
    if sum(a.GetAtomicNum() == 0 for a in mol.GetAtoms()) != int(frag) or any(a.GetNumRadicalElectrons() for a in mol.GetAtoms()): raise ValueError("不支持自由基。片段需有一个 * 连接点，母体不能含 *")
    return mol
def resolve(text):
    term = text.strip()
    if term.lower() in NAMES: term = NAMES[term.lower()]
    elif term.count("-") == 2 and term.replace("-", "").isdigit():
        if not (term := next((s for s, r in catalog.table().items() if r.get("cas") == term), "")): raise ValueError("本地登记号表未收录，请输入 SMILES")
    elif len(term) > 3 and (p := Path(__file__).parent / "libraries" / "pubchem_solvents.csv").is_file():
        with p.open(encoding="utf-8-sig") as src: term = next((r["smiles"] for r in csv.DictReader(src) if r["name"].casefold() == term.casefold()), term)
    return catalog.canon(parse(term))
def picture(smiles, marked=(), dark=False):
    m = parse(smiles); rdDepictor.Compute2DCoords(m); draw = rdMolDraw2D.MolDraw2DSVG(320, 180); opts = draw.drawOptions(); opts.padding = 0.14
    if dark: rdMolDraw2D.SetDarkMode(opts)
    opts.clearBackground = False; marks = [i for i in marked if type(i) == int and 0 <= i < m.GetNumAtoms()]
    draw.DrawMolecule(m, highlightAtoms=marks, highlightAtomColors={i: (0.38, 0.8, 0.7) for i in marks})
    xy = [list(draw.GetDrawCoords(i)) for i in range(m.GetNumAtoms())]; draw.FinishDrawing()
    return dict(smi=smiles, svg=draw.GetDrawingText(), xy=xy, formula=rdMolDescriptors.CalcMolFormula(m), atoms=[a.GetSymbol() for a in m.GetAtoms()])
def split_fragments(smi):
    out = set()
    for mol in Chem.GetMolFrags(BRICS.BreakBRICSBonds(parse(smi)), asMols=True):
        if len(ports := [a for a in mol.GetAtoms() if not a.GetAtomicNum()]) == 1 and 1 < mol.GetNumHeavyAtoms() < 25: ports[0].SetIsotope(0); out.add(catalog.canon(mol))
    return sorted(out)
def fragments(strings):
    if not isinstance(strings, list) or len(strings) > 32: raise ValueError("每组最多 32 个片段")
    ans = []
    for s in dict.fromkeys(strings):
        m = parse(s, True); star = next(a for a in m.GetAtoms() if not a.GetAtomicNum())
        if star.GetDegree() != 1 or star.GetBonds()[0].GetBondType() != SINGLE: raise ValueError("请用单键连接一个 *，例如 *CCO")
        j, k = star.GetIdx(), star.GetNeighbors()[0].GetIdx(); f = Chem.RWMol(m); f.RemoveAtom(j); ans.append((s, f.GetMol(), k - int(k > j)))
    return ans
def graft(m, i, fragment, remove=()):
    _, f, site = fragment; edit = Chem.RWMol(Chem.CombineMols(m, f))
    edit.AddBond(i, m.GetNumAtoms() + site, SINGLE); edit.GetAtomWithIdx(i).SetBoolProp("_changed", True)
    for j in sorted(remove, reverse=True): edit.RemoveAtom(j)
    return edit
def setup(m, c):
    n = m.GetNumAtoms(); bad = lambda lst: not isinstance(lst, list) or any(type(i) != int or not 0 <= i < n for i in lst)
    if "selected" in c:
        if bad(c["selected"]): raise ValueError("请重新选择母体上的位点")
        sel = set(c["selected"]); c.update(allow=sorted(sel), sites=[], lock=sorted(set(range(n)) - sel))
    c["backbone"] = sorted(scaffold(m) if c["core"] else set())
    if any(bad(c[k]) for k in ("lock", "allow", "sites")): raise ValueError("请重新选择母体上的位点")
    if set(c["lock"]) & set(c["allow"] + c["sites"]): raise ValueError("锁定位点与允许位点重叠")
    return [a.GetIdx() for a in m.GetAtoms()]
def moves(m, op, c, pieces):
    atoms, base, ring, pt = list(m.GetAtoms()), set(c["backbone"]), (scaffold(m) if op == "E" else set()), Chem.GetPeriodicTable()
    allowed = lambda i, rep=False, lnk=False: (False if (k := origin(atoms[i])) in c["lock"] or (rep and k in base) else (k in c["sites"]) if (lnk and c["sites"]) else (k < 0 or not c["allow"] or k in c["allow"]))
    port = lambda a: a.GetAtomicNum() in (6, 7, 8, 16) and a.GetNumImplicitHs() > 0 and not a.GetFormalCharge() and allowed(a.GetIdx(), lnk=True)
    for a in atoms:
        if port(a) and not (op == "B" and (a.GetAtomicNum() != 6 or a.GetIsAromatic())) and not (op == "E" and ring and a.GetIdx() not in ring):
            if op in ("B", "F", "E"):
                for f in pieces[op]: yield graft(m, a.GetIdx(), f), f"{a.GetIdx()+1} 位接 {f[0]}"
    for a in atoms:
        i, z = a.GetIdx(), a.GetAtomicNum()
        if op == "C" and allowed(i, True) and not a.GetFormalCharge():
            for other in ({6: [7], 7: [6]}.get(z, []) if a.GetIsAromatic() and a.GetDegree() == 2 and not a.GetNumExplicitHs() else [] if a.GetIsAromatic() else _SUB.get(z, [])):
                if (sym := pt.GetElementSymbol(other)) not in c["elements"] or (not a.GetIsAromatic() and a.GetValence(Chem.ValenceType.EXPLICIT) > _VAL[other]): continue
                e = Chem.RWMol(m); b = e.GetAtomWithIdx(i); b.SetAtomicNum(other); b.SetBoolProp("_changed", True); b.SetNumExplicitHs(0); b.SetNoImplicit(False)
                yield e, f"{i+1} 位 {a.GetSymbol()} → {sym}"
        if a.GetDegree() != 1 or a.GetBonds()[0].GetBondType() != SINGLE: continue
        j = a.GetNeighbors()[0].GetIdx()
        if not allowed(i, True) or (not allowed(j, lnk=True) and not ("selected" in c and op == "A")): continue
        if op == "A" and z in (7, 8, 9, 16, 17, 35, 53):
            for f in pieces["A"]:
                edit = graft(m, j, f, [i])
                if "selected" in c and origin(atoms[j]) in c["lock"]: edit.GetAtomWithIdx(j - int(j > i)).ClearProp("_changed")
                yield edit, f"{i+1} 位 {a.GetSymbol()} → {f[0]}"
        if op == "B" and z == 6 and not a.GetFormalCharge() and atoms[j].GetAtomicNum() == 6:
            e = Chem.RWMol(m); e.GetAtomWithIdx(j).SetBoolProp("_changed", True); e.RemoveAtom(i); yield e, f"{i+1} 位缩短 1 个碳"
    if op not in ("D", "E"): return
    for bond in m.GetBonds():
        if bond.IsInRing() or bond.GetBondType() != SINGLE: continue
        for i, j in ((bond.GetBeginAtomIdx(), bond.GetEndAtomIdx()), (bond.GetEndAtomIdx(), bond.GetBeginAtomIdx())):
            if not allowed(i, lnk=True) or not allowed(j, True): continue
            if op == "D" and atoms[i].IsInRing() and not atoms[j].IsInRing():
                for cycle in (cy for cy in m.GetRingInfo().AtomRings() if i in cy):
                    for k in (k for k in cycle if k != i and port(atoms[k])):
                        e = Chem.RWMol(m); e.RemoveBond(i, j); e.AddBond(k, j, SINGLE)
                        for pos in (i, j, k): e.GetAtomWithIdx(pos).SetBoolProp("_changed", True)
                        yield e, f"取代位点 {i+1} → {k+1}"
            if op == "E" and ((i in ring and j not in ring) or (not ring and atoms[i].GetDegree() >= 2 and atoms[j].GetDegree() == 1)):
                e = Chem.RWMol(m); e.RemoveBond(i, j); tail = next(part for part in Chem.GetMolFrags(e) if j in part)
                if not any(k in ring or not allowed(k, True) for k in tail):
                    for f in pieces["E"]: yield graft(m, i, f, tail), f"{i+1} 位换侧链 {f[0]}"
def variants(parent, c, deadline):
    pieces = {"A": fragments(c["groups"]), "B": fragments(["*" + "C" * i for i in range(1, c["chain"] + 1)]), "E": fragments(c["sides"]), "F": fragments(c["frags"])}
    frontier, fixed = [(tag(parent["smi"], parent["lineage"]), "", [])], c["mode"] == "order"
    steps, seen, cap = (len(c["order"]) if fixed else (1 if c["mode"] == "single" else c["depth"])), set(), (c["limit"] if "selected" in c else min(c["limit"], 260))
    for level in range(steps):
        queue, frontier = deque((moves(m, op, c, pieces), path + op, log) for m, path, log in frontier for op in (c["order"][level] if fixed else c["ops"]) if c["repeat"] or op not in path), []
        while queue:
            if monotonic() > deadline: raise ValueError("组合空间过大，请减少连续修改次数、缩小片段库或限定修改位点")
            it, path, log = queue.popleft()
            if (item := next(it, None)) is None: continue
            queue.append((it, path, log)); mol, detail = item
            if mol.GetNumAtoms() > 80: continue
            try:
                Chem.SanitizeMol(mol); Chem.AssignStereochemistry(mol, cleanIt=True, force=True)
                if any(a.GetNumRadicalElectrons() for a in mol.GetAtoms()) or (s := catalog.canon(mol)) == parent["smi"]: continue
            except (ValueError, RuntimeError, OverflowError): continue
            order = json.loads(mol.GetProp("_smilesAtomOutputOrder")); ids, steps_log = [origin(mol.GetAtomWithIdx(i)) for i in order], log + [detail]
            if c["intermediate"] or level == steps - 1: yield s, ids, path, steps_log, [j for j, i in enumerate(order) if ids[j] < 0 or mol.GetAtomWithIdx(i).HasProp("_changed")]
            if (key := (s, path)) not in seen and level < steps - 1:
                if len(frontier) >= cap: c.get("_limits", {})["frontier"] = True
                else:
                    seen.add(key); frontier.append((mol, path, steps_log))
                    if len(frontier) >= cap and not c["intermediate"]: c.get("_limits", {})["frontier"] = True; break
        if not frontier: break
