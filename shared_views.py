"""Standalone single-user local web routes and lightweight loopback security middleware."""
import ipaddress, json, time
from collections import deque
from pathlib import Path
from threading import Lock
from time import monotonic
from django.conf import settings
from django.http import HttpResponse, JsonResponse
from django.shortcuts import redirect
from django.urls import path
from django.views.decorators import csrf as csrf_dec
import design_views, mcp_access, project_views, qc_vault

_CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'"
_SEC_HDR = {"X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Content-Security-Policy": _CSP}
rate_buckets, rate_guard, rate_last_sweep = {}, Lock(), 0.0

class _LocalUser:
    pk = 1
    id = 1
    username = "local"
    is_authenticated = True
    is_active = True
    is_superuser = True
    is_staff = True
    def has_usable_password(self): return True

LOCAL_USER = _LocalUser()

def member_dir(user=None):
    f = Path(settings.PROJECTS) / "1" / "projects"
    f.mkdir(parents=True, exist_ok=True)
    return f

def vault_for(user=None):
    return member_dir(user).parent / "results.sqlite3"

def client_ip(request):
    try:
        a = ipaddress.ip_address(request.META.get("REMOTE_ADDR", "127.0.0.1"))
        return str(getattr(a, "ipv4_mapped", None) or a)
    except ValueError:
        return "127.0.0.1"

def rate_exceeded(key, limit, window=60):
    global rate_last_sweep
    now = monotonic()
    with rate_guard:
        if now - rate_last_sweep > 60:
            for k, ev in list(rate_buckets.items()):
                while ev and now - ev[0] > 60: ev.popleft()
                if not ev: del rate_buckets[k]
            rate_last_sweep = now
        ev = rate_buckets.setdefault(key, deque())
        while ev and now - ev[0] > window: ev.popleft()
        if len(ev) >= limit: return max(1, int(window - (now - ev[0])) + 1)
        ev.append(now)
        return 0

def boundary(get_response):
    def handle(request):
        if request.method in {"TRACE", "TRACK", "CONNECT"}: return HttpResponse(status=405)
        request.get_host()
        r = get_response(request)
        r.setdefault("Cache-Control", "no-store")
        r.setdefault("Referrer-Policy", "same-origin")
        for k, v in _SEC_HDR.items(): r[k] = v
        return r
    return handle

def authorize(get_response):
    def handle(request):
        request.user = LOCAL_USER
        request.project_dir = member_dir(LOCAL_USER)
        tok = qc_vault.user_database.set(vault_for(LOCAL_USER))
        try: return get_response(request)
        finally: qc_vault.user_database.reset(tok)
    return handle

def local_redirect(request): return redirect("/modes/")
def robots(request): return HttpResponse("User-agent: *\nDisallow: /\n", content_type="text/plain; charset=utf-8")

def protected_api(request, op):
    if op == "heartbeat": return JsonResponse({"ok": True})
    if op == "catalog": import catalog_api; return catalog_api.api(request)
    if op == "direct_compute": import direct_compute; return direct_compute.api(request)
    if op in {"dft_settings", "dft_files", "dft_zip", "copilot"}: import studio; return studio.api(request, op)
    return project_views.api(request, op)

def language_asset(request):
    r = HttpResponse((Path(__file__).resolve().parent / "web" / "language.js").read_bytes(), content_type="application/javascript; charset=utf-8")
    r["Cache-Control"] = "public, max-age=3600"
    return r

urlpatterns = [
    path("modes/", design_views.modes),
    path("design/", csrf_dec.ensure_csrf_cookie(design_views.workspace)),
    path("api/design", design_views.api),
    *[path(n, design_views.asset, {"name": n}) for n in ("design.css", "design.js", "modes.js", "figure_studio.css", "figure_studio.js", "mol_editor.css", "mol_editor.js")],
    *mcp_access.urlpatterns,
    path("language.js", language_asset),
    path("login/", local_redirect),
    path("logout/", local_redirect),
    path("account/", local_redirect),
    path("robots.txt", robots),
    path("", csrf_dec.ensure_csrf_cookie(project_views.asset), {"name": "index.html"}),
    path("api/<str:op>", protected_api),
    *[path(n, project_views.asset, {"name": n}) for n in ("main.js", "style.css", "favicon.svg", "funnel_fx.js")],
]
