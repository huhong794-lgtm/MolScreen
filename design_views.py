"""Authenticated project-scoped design routes. No dispatch or user input paths."""
import json, re, sqlite3, threading
from pathlib import Path
from django.http import FileResponse, HttpResponse, JsonResponse
from django.views.decorators.http import require_POST
from django.shortcuts import render
import project_views

slots=threading.BoundedSemaphore(2)
def inventory(folder):
    # Read only the 4-byte project type. No schema migration / DB writes.
    normal,design=[],[]
    for path in sorted(folder.glob("*.sqlite"),key=lambda p:p.stem.casefold()):
        try:
            with path.open("rb") as fh:
                fh.seek(68)
                kind=fh.read(4)
        except OSError:kind=b""
        (design if kind==b"MSID" else normal).append(path.stem)
    return dict(projects=normal,designs=design)

def modes(request):
    return render(request,"modes.html",inventory(request.project_dir))

def asset(request,name):
    kind="text/css" if name.endswith(".css") else "application/javascript"
    resp=HttpResponse((project_views.ASSETS/name).read_bytes(),content_type=kind+"; charset=utf-8")
    resp["Cache-Control"]=f"private, max-age={604800 if request.GET.get('v') else 300}"
    return resp

def workspace(request):
    html=(project_views.ASSETS/"index.html").read_text(encoding="utf8")
    html=html.replace('<script defer fetchpriority','<link rel="stylesheet" href="/design.css?v=studio1"><script defer src="/design.js?v=studio1"></script><script defer fetchpriority',1)
    html=html.replace('class="starting"','class="starting idMode"',1).replace('分子筛选工作台','逆向设计',1)
    return HttpResponse(html)

@require_POST
def api(request):
    if request.content_type!="application/json" or len(request.body)>100000:
        return JsonResponse({"error":"请求格式无效"},status=400)
    if not slots.acquire(False):return JsonResponse({"error":"设计计算繁忙，请稍后重试"},status=429)
    try:
        import design_chem as chem, design_engine as engine
        data=json.loads(request.body)
        op=data["action"]
        if op=="options":
            import fast_screen
            return JsonResponse(dict(metrics=engine.metrics(),ops=chem.OPS,groups=chem.GROUPS,frags=chem.FRAGS,
                                     fast=fast_screen.available(),sides=chem.SIDE,ions=list(engine.qc_vault.ION_SPECS)))
        if op=="suggestGoals":
            import design_advisor
            return JsonResponse(design_advisor.advise(request.user,data))
        if op=="importSeed":
            import design_import
            matches=design_import.lookup(data["smi"])
            if len(matches)>1:return JsonResponse(dict(matches=matches))
            item=matches[0]
            return JsonResponse(dict(**chem.picture(item["smi"],dark=bool(data.get("dark",False))),origin=item))
        if op=="inspect":
            smi=chem.resolve(data["smi"])
            return JsonResponse(chem.picture(smi,data.get("marked",[]),data.get("dark",False)))
        if op=="fragments":
            return JsonResponse(dict(fragments=chem.split_fragments(chem.resolve(data["smi"]))))
        name=data["name"]
        if not re.fullmatch(r"[\w -]{1,80}",name) or name.strip()!=name or Path(name+".sqlite").is_reserved():
            raise ValueError("项目名请使用中英文、数字、空格、下划线或短横线")
        path=request.project_dir/(name+".sqlite")
        if op in ("fastPage","fastFork","qet","uma"):
            import fast_views
            return fast_views.endpoint(path,data)
        state=engine.project(path,data)
        return JsonResponse(dict(state=state,project=project_views.details(path)))
    except ValueError as exc:
        return JsonResponse({"error":str(exc)[:180]},status=400)
    except (KeyError,TypeError,AttributeError,IndexError,ArithmeticError,RecursionError):
        return JsonResponse({"error":"请检查分子、位点和目标参数"},status=400)
    except (sqlite3.Error,OSError,RuntimeError):
        return JsonResponse({"error":"结构或项目处理失败，请刷新项目后重试"},status=409)
    finally:slots.release()

