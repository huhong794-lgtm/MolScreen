import csv,statistics,gzip,json,math,sys,base64
from pathlib import Path
from functools import lru_cache
import numpy as np
from rdkit import Chem,DataStructs
from rdkit.Chem import rdFingerprintGenerator
gen=rdFingerprintGenerator.GetMorganGenerator(radius=3,fpSize=2048,includeChirality=True)
def repeat(m):
    if len(Chem.GetMolFrags(m))!=1 or m.GetNumHeavyAtoms()>100:return None
    stars=[a for a in m.GetAtoms() if a.GetAtomicNum()==0]
    if len(stars)==2 and all(a.GetDegree()==1 for a in stars):return Chem.MolToSmiles(m),'输入重复单元'
    if stars:return
    # Only an unambiguous single terminal vinyl bond. No ring opening or unknown regioselectivity.
    hits=m.GetSubstructMatches(Chem.MolFromSmarts('[CH2;!R]=[C;!R]'))
    if len(hits)!=1 or sum(b.GetBondType()==Chem.BondType.DOUBLE and b.GetBeginAtom().GetAtomicNum()==b.GetEndAtom().GetAtomicNum()==6 for b in m.GetBonds())!=1:return
    a,b=hits[0];rw=Chem.RWMol(m);rw.GetBondBetweenAtoms(a,b).SetBondType(Chem.BondType.SINGLE);rw.GetBondBetweenAtoms(a,b).SetStereo(Chem.BondStereo.STEREONONE)
    for idx in (a,b):rw.AddBond(idx,rw.AddAtom(Chem.Atom(0)),Chem.BondType.SINGLE)
    Chem.SanitizeMol(rw)
    return Chem.MolToSmiles(rw),'假设末端烯键头尾加成均聚'
def dataset(rows):
    return ({s:t for s,t,_ in rows},[DataStructs.CreateFromBinaryText(base64.b64decode(b)) for _,_,b in rows],np.array([v for _,v,_ in rows]))
@lru_cache(1)
def table():
    with gzip.open(Path(__file__).with_name('tg9.gz'),'rt',encoding='utf-8') as stream:return dataset(json.load(stream))
def value(s,d):
    lookup,vecs,ys=d
    if s in lookup:return lookup[s],'LaMaLab · 重复单元匹配实验汇编'
    fp=gen.GetFingerprint(Chem.MolFromSmiles(s))
    score=np.array(DataStructs.BulkTanimotoSimilarity(fp,vecs))
    ids=np.argsort(-score,kind='stable')[:5]
    ids=ids[score[ids]>=.4]
    if len(ids)<2 or score[ids[0]]<.55:return None,'无足够相似的重复单元'
    return float(np.average(ys[ids],weights=score[ids]**5)),f'LaMaLab Tg 近邻估算 · n={len(ids)} · 最大相似度 {score[ids[0]]:.2f}'
def tg(m):
    r=repeat(m)
    if not r:return None,'需双星号重复单元或单一末端烯基'
    v,src=value(r[0],table())
    return v,src+' · '+r[1]
