"""Offline phase properties (degrees Celsius). Missing data never creates a DFT task."""
import json
import math
import re
from functools import lru_cache
from pathlib import Path
from rdkit import Chem

DATA = Path(__file__).resolve().parent / "libraries"
FIELDS = {"melting_point_c": ("熔点", 0), "boiling_point_c": ("常压沸点", 1)}
OPTIONS = [dict(name=name, field=field, source="phase", unit="°C", params={"estimate": False})
           for field, (name, _) in FIELDS.items()]


def validate(rule):
    params = rule.get("params", {})
    if rule["field"] not in FIELDS or rule["unit"] != "°C":
        raise ValueError("相变指标请使用熔点或常压沸点，单位为 °C")
    if set(params) - {"estimate"} or type(params.get("estimate", False)) is not bool:
        raise ValueError("估算开关须为布尔值")
    if any(rule.get(k, 0) < -273.15 for k in ("min", "max")):
        raise ValueError("温度下限为 −273.15 °C")


@lru_cache(maxsize=1)
def _table():
    return json.loads((DATA / "phase_values.json").read_text(encoding="utf8"))


@lru_cache(maxsize=1)
def _groups():
    rows = json.loads((DATA / "phase_groups.json").read_text(encoding="utf8"))
    return [(Chem.MolFromSmarts(pattern), mp, bp) for pattern, mp, bp in rows]


def _joback(mol, index):
    # Accept an estimate only for a single, neutral, closed-shell organic
    # structure with a complete, non-overlapping assignment of heavy atoms.
    if len(Chem.GetMolFrags(mol)) != 1 or not any(a.GetAtomicNum()==6 for a in mol.GetAtoms()):
        return None
    if any(a.GetFormalCharge() or a.GetNumRadicalElectrons() or a.GetIsotope() for a in mol.GetAtoms()):
        return None
    covered = set()
    kelvin = (122.5, 198.2)[index]
    for pattern, mp, bp in _groups():
        for match in mol.GetSubstructMatches(pattern):
            factor = (mp, bp)[index]
            if factor is None or covered.intersection(match):
                return None
            covered.update(match)
            kelvin += factor
    if len(covered) != mol.GetNumAtoms() or kelvin <= 0:
        return None
    return round(kelvin - 273.15, 2)


def resolve(rule, attrs, mol):
    field = rule["field"]
    name, index = FIELDS[field]
    # The input contract is a bare Celsius number. Do not parse ranges, turn
    # a reduced-pressure annotation into a normal BP, or mask malformed input.
    raw = str(attrs.get(field) if attrs.get(field) is not None else "").strip()
    if raw.casefold() not in {"", "na", "n/a", "nan", "null", "-", "—"}:
        if not re.fullmatch(r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?", raw):
            raise ValueError(f"{field} 请提供单个摄氏度数值")
        value = float(raw)
        if not math.isfinite(value) or value < -273.15:
            raise ValueError(f"{name}输入无效")
        return value, "CSV · " + field
    key = Chem.MolToSmiles(mol, canonical=True, isomericSmiles=True)
    entry = _table().get(key)
    if entry and entry[index] is not None:
        return tuple(entry[index])
    if rule.get("params", {}).get("estimate", False):
        value = _joback(mol, index)
        if value is not None:
            return value, "Joback 估算"
        return None, f"{name}缺数据，Joback 不适用"
    return None, f"{name}缺数据，未启用估算"


@lru_cache(maxsize=1)
def counts():
    return {k:sum(r[i] is not None for r in _table().values()) for k,(_,i) in FIELDS.items()}
