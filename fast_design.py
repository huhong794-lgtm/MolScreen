"""Project-local prescreening; uncached DFT tasks can only be added by explicit verification."""
import fast_screen as fast
import design_learning as learn
import qc_vault
from pathlib import Path

def configure(c,data):
    if data.get("strategy","direct") not in ("direct","fast"):raise ValueError("未知计算策略")
    if not c["external"] or data.get("strategy")!="fast":return
    primary=[]
    delayed=[]
    for g in c["goals"]:
        f=g["field"]
        if f not in c["external"]:primary.append(g)
        elif f in fast.FIELDS and g["mode"] in ("ge","le","up","down","max","min","pctUp","pctDown"):
            # Rank directions only. Raw orbital energies have substantial systematic offsets.
            primary.append(dict(g,mode="max" if g["mode"] in ("ge","up","max","pctUp") else "min",hard=False))
        else:delayed.append(f)
    use=[g["field"] for g in primary if g["field"] in c["external"]]
    if use and not fast.executable():raise ValueError("xTB 未就绪。可选择逐轮 DFT")
    c.update(strategy="fast",previewGoals=primary,fastFields=use,deferred=delayed,profile=fast.PROFILE)

def enabled(s):return s["cfg"].get("strategy")=="fast" and not s.get("verify")

def observed(n):
    return dict(n,values={**n["values"],**n.get("fast",{})})

def shortlist(pool,train,seed,c,n):
    fields=c["fastFields"]
    if not fields or len(train)<12:
        return learn.shortlist(pool,[],{},dict(c,external=[]),n)
    # Never inject cached DFT numbers into the surrogate trained on xTB labels.
    temp=[dict(m,values={k:v for k,v in m["values"].items() if k not in c["external"]}) for m in pool]
    chosen,model=learn.shortlist(temp,[observed(m) for m in train],observed(seed)["values"],
                                   dict(c,goals=c["previewGoals"],external=fields),n)
    lookup={x["id"]:x for x in pool}
    for x in temp:
        if "pred" in x:lookup[x["id"]]["pred"]=x["pred"]
    model["method"]+=" · xTB"
    return [lookup[x["id"]] for x in chosen],model

def apply(s):
    c=s["cfg"]
    nodes=s["nodes"]
    batch=[nodes[mid] for mid in s["pending"]]
    seed=nodes["M0"]
    if c["fastFields"]:
        if c["profile"]!=fast.PROFILE:raise ValueError("预筛方法版本已更新，请新建项目或转入终验")
        home=Path(qc_vault.user_database.get() or qc_vault.DATABASE).parent
        rows=fast.compute(home,[m["smi"] for m in batch])
    else:rows=[{"values":{}}]*len(batch)
    for x,row in zip(batch,rows):
        x.update(fast=row.get("values",{}),preliminary=True)
        if not all(k in x["fast"] for k in c["fastFields"]):
            msg=row.get("error","带电分子不使用偶极矩")
            if x is seed:raise ValueError("母体无法完成预筛，"+msg+"。请切换到逐轮 DFT")
            x.update(status="failed",note=msg)
            continue
        res=learn.score(c["previewGoals"],observed(x)["values"],observed(seed)["values"]) if c["previewGoals"] else dict(score=50.,eligible=True,flags={})
        x.update(res)
        x.update(status="accepted",hit=False,preScore=x["score"])
    del s["pending"][:len(rows)]
    if s["pending"]:s.update(next="screen",proposal=[])
    else:s.pop("pending")

def verify(db,s,p,engine):
    ids=p.get("ids")
    if not isinstance(ids,list) or not 1<=len(ids)<=s["cfg"]["budget"] or len(set(ids))!=len(ids):
        raise ValueError("请在预算内选择不重复的终验分子")
    nodes=s["nodes"]
    chosen=[nodes[i] for i in ids]
    if s.get("pending") or any(not m["gen"] or engine.blocked(m,nodes) or m["status"] not in ("accepted","failed","pool") for m in chosen):
        raise ValueError("请先完成当前批次，并选择有效分子")
    s.update(verify=ids,next="wait",proposal=[],done="",model={})
    for m in nodes.values():
        for k in ("score","hit","flags","eligible","pred"):m.pop(k,None)
        if m.get("preliminary") and m["status"]=="accepted":m["status"]="screened"
    engine.enqueue(db,[nodes["M0"],*chosen])
    engine.sync(db,s)
    finish(s)

def finish(s):
    if s["waiting"]:s.update(next="wait",done="")
    else:
        n=sum("score" in s["nodes"][i] for i in s["verify"])
        s.update(next="done",done=f"终验已评分 {n} / {len(s['verify'])} 个，达标 {s['hits']} 个"+("。请检查缺失或失败的任务" if n<len(s["verify"]) else ""))
