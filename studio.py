"""Authenticated, member-scoped data and assistant routes."""
import json, re, sqlite3, tempfile, zipfile
from contextlib import closing
from pathlib import Path
from django.http import FileResponse, JsonResponse
import agent, assistant_api, dft_archive, shared_dft
_SAFE, _ENTRY = re.compile(r"[^\w.-]+"), re.compile(r"[0-9]{2}/[A-Za-z.]+")
_err = lambda msg, code: JsonResponse({"error": msg}, status=code)
_task_rows = lambda db, mol, clause, params=(): db.execute(f"SELECT id,mol,stage,receipt FROM task WHERE receipt IS NOT NULL{' AND mol=?' if mol else ''} {clause}", ((mol,) if mol else ()) + params).fetchall()
def checkpoint_response(path, tid, requested):
    with zipfile.ZipFile(path) as archive:
        if (entry := next((f for f in dft_archive.checkpoints(archive) if f.filename == requested), None)) is None: return _err("没有该检查点文件", 404)
        stream = archive.open(entry)  # ZipExtFile retains handle until Django closes response.
    resp = FileResponse(type("Download", (), dict(read=stream.read, close=stream.close))(), as_attachment=True, filename=tid + "-" + entry.filename.replace("/", "-").lower(), content_type="application/octet-stream")
    resp.block_size, resp["Content-Length"] = 256 * 1024, str(entry.file_size); return resp
def batch_zip_response(db, home, name, mol_filter=""):
    valid, total = [], 0
    for tid, mol, stage, receipt in _task_rows(db, mol_filter, "ORDER BY rowid ASC LIMIT 500"):
        if not (item := dft_archive.target(home / "archives", tid)).is_file(): continue
        if total + (sz := item.stat().st_size) > 1024 ** 3: break
        total += sz; valid.append((tid, mol, stage + 1, str(json.loads(receipt).get("field") or "dft"), item))
    if not valid: return _err("当前范围暂无可下载的 DFT 计算归档", 404)
    td = tempfile.TemporaryDirectory(prefix="ms-dft-pack-")
    out = Path(td.name) / f"{_SAFE.sub('_', name).strip('_') or 'project'}{('-' + re.sub(r'[^\w-]+', '', mol_filter)) if mol_filter else ''}-dft-files.zip"
    try:
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=1) as dst:
            for tid, mol, stage_no, field, item in valid:
                prefix = f"{_SAFE.sub('_', str(mol)) or 'mol'}_s{stage_no}_{_SAFE.sub('_', field) or 'dft'}_{tid[:6]}"
                try:
                    with zipfile.ZipFile(item, "r") as src:
                        for e in src.infolist():
                            if _ENTRY.fullmatch(e.filename): dst.writestr(f"{prefix}/{e.filename}", src.read(e.filename))
                except (OSError, zipfile.BadZipFile): continue
        fh = out.open("rb")
    except Exception: td.cleanup(); raise
    resp = FileResponse(fh, as_attachment=True, filename=out.name, content_type="application/zip"); resp._resource_closers.append(td.cleanup); return resp
def files(request, home, download):
    name = request.GET.get("name", "")
    if not re.fullmatch(r"[\w -]{1,80}", name) or name.strip() != name or Path(name + ".sqlite").is_reserved(): raise ValueError("项目名无效")
    if not (path := home / "projects" / (name + ".sqlite")).is_file(): return _err("项目不存在", 404)
    mol_filter = request.GET.get("mol", "").strip()
    if mol_filter and (len(mol_filter) > 120 or any(ord(c) < 32 for c in mol_filter)): raise ValueError("分子编号无效")
    with closing(agent.connect(path)) as db:
        if download:
            if request.GET.get("all") == "1": return batch_zip_response(db, home, name, mol_filter)
            tid = request.GET.get("task", ""); item = dft_archive.target(home / "archives", tid)
            if not db.execute("SELECT 1 FROM task WHERE id=?", (tid,)).fetchone() or not item.is_file(): return _err("归档不存在", 404)
            return checkpoint_response(item, tid, request.GET["file"]) if "file" in request.GET else FileResponse(item.open("rb"), as_attachment=True, filename=tid + ".zip", content_type="application/zip")
        offset = max(0, min(10 ** 9, int(request.GET.get("offset", "0"))))
        rows, items = _task_rows(db, mol_filter, "ORDER BY rowid DESC LIMIT 26 OFFSET ?", (offset,)), []
        for tid, mol, stage, receipt in rows[:25]:
            item, obj = dft_archive.target(home / "archives", tid), json.loads(receipt)
            try: ckpts = dft_archive.inventory(item)
            except (OSError, zipfile.BadZipFile): ckpts, obj["archiveFailed"] = [], True
            items.append(dict(checkpoints=ckpts, task=tid, mol=mol, stage=stage + 1, field=obj.get("field"), size=item.stat().st_size if item.is_file() else 0, failed=bool(obj.get("archiveFailed"))))
        return JsonResponse(dict(items=items, more=len(rows) > 25, offset=offset, mol=mol_filter or None))
def api(request, op):
    home = request.project_dir.parent
    try:
        if request.method == "GET": return files(request, home, op == "dft_zip") if op in ("dft_files", "dft_zip") else JsonResponse({"checkpoints": shared_dft.keep(home)} if op == "dft_settings" else assistant_api.status(request.user))
        if request.method != "POST" or op not in ("dft_settings", "copilot"): return _err("请求方法不正确", 405)
        if request.content_type != "application/json" or len(request.body) > 16384 or not isinstance(data := json.loads(request.body), dict): raise ValueError()
        if op == "dft_settings":
            if set(data) == {"checkpoints"}: return JsonResponse(shared_dft.personal(home, data))
            raise ValueError("不支持的设置项")
        if (action := data.get("action")) == "settings": return JsonResponse(assistant_api.save(request.user, data))
        if action in ("ask", "design"):
            text = data.get("question")
            if not isinstance(text, str) or not 1 <= len(text.strip()) <= 2000: raise ValueError("请填写 1 到 2000 字的问题")
            if re.search(r"sk-[\w-]{12,}|BEGIN [A-Z ]*PRIVATE KEY", text): raise ValueError("问题中疑似包含密钥，请移除后重试")
            kw = dict(design=(data.get("library"), data.get("extra") is True)) if action == "design" else dict(library=data.get("library", "full:pubchem"), extra=data.get("extra") is True)
            return JsonResponse(assistant_api.chat(request.user, data.get("scope"), text.strip(), review=data.get("review") is True, **kw))
        raise ValueError()
    except PermissionError: return _err("权限不足", 403)
    except (ValueError, TypeError, KeyError, OverflowError) as exc: return _err(str(exc) if type(exc) == ValueError and str(exc) and len(str(exc)) < 80 else "请求内容无效", 400)
    except (sqlite3.Error, OSError, zipfile.BadZipFile): return _err("本地存储暂不可用", 503)
