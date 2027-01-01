from functools import lru_cache
from pathlib import Path
import numpy as np
from rdkit import Chem
from rdkit.Chem import rdFingerprintGenerator,rdMolDescriptors as D,Descriptors as M
fp=rdFingerprintGenerator.GetMorganGenerator(radius=2,fpSize=512)
fields=('ml_homo','ml_lumo','ml_gap')
def features(m):
    a=[x.GetAtomicNum() for x in m.GetAtoms()]
    if not 1<=m.GetNumHeavyAtoms()<=9 or not set(a)<={1,6,7,8,9} or len(Chem.GetMolFrags(m))!=1 or any(x.GetFormalCharge() or x.GetNumRadicalElectrons() for x in m.GetAtoms()):return
    return np.r_[fp.GetCountFingerprintAsNumPy(m),[a.count(k) for k in (6,7,8,9)],D.CalcTPSA(m),M.MolWt(m),D.CalcFractionCSP3(m),D.CalcNumAromaticRings(m),D.CalcNumRings(m),D.CalcNumRotatableBonds(m),M.MolLogP(m)].astype('f')
@lru_cache(1)
def net():
    with np.load(Path(__file__).with_name("qmnet.npz")) as d:return dict(d)
@lru_cache(2048)
def predict(s):
    x=features(Chem.MolFromSmiles(s))
    if x is None:return
    w=net()
    x=np.clip((x-w['mean'])/w['std'],-8,8)
    for j in range(3):
        x=np.einsum('ij,j->i',w['w'+str(j)],x)+w['b'+str(j)]
        if j!=2:x=np.maximum(0,x)
    h,l=map(float,x+w['ymean'])
    if l<h:return
    return h,l,l-h
