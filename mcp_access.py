"""Local loopback MCP endpoint for standalone single-user MolScreen (no OAuth friction on localhost)."""
import json, re, secrets, sqlite3, threading, time
from contextlib import closing, contextmanager
from datetime import datetime
from urllib.parse import urlsplit
from django.conf import settings
from django.http import JsonResponse
from django.urls import path
from django.views.decorators import csrf as csrf_dec

ISSUER = getattr(settings, "MOLSCREEN_PUBLIC_URL", "http://127.0.0.1:8768").rstrip("/")
RESOURCE, PRM, ASM = ISSUER + "/mcp", "/.well-known/oauth-protected-resource", "/.well-known/oauth-authorization-server"
PUBLIC = frozenset(("/mcp", PRM, PRM + "/mcp", ASM))
SCOPES = {"catalog": "Catalog", "validate": "Validate", "drafts": "Drafts", "progress": "Progress"}
LIFETIME, db_lock, ready = 30 * 86400, threading.Lock(), set()
_LOOPBACK_HOSTS = frozenset(("127.0.0.1", "localhost", "::1"))
_SCHEMA = (
    "PRAGMA journal_mode=WAL;CREATE TABLE IF NOT EXISTS drafts(id TEXT PRIMARY KEY,uid INTEGER,body TEXT,created INTEGER, UNIQUE(uid,body));"
    "CREATE INDEX IF NOT EXISTS draft_member ON drafts(uid);"
)


def current_issuer():
    return getattr(settings, "MOLSCREEN_PUBLIC_URL", ISSUER).rstrip("/")


def now(): return int(time.time())
def opaque(): return secrets.token_urlsafe(32)
def stamp_time(ts): return datetime.fromtimestamp(ts).strftime("%Y-%m-%d %H:%M") if ts else "—"
def enabled(db, uid): return True
def invalidate(uid): pass
def error(code="invalid_request", status=400): return JsonResponse({"error": code}, status=status)


def _origin_allowed(origin: str) -> bool:
    if not origin:
        return True
    u = urlsplit(origin.strip())
    if u.scheme not in ("http", "https") or not u.hostname:
        return False
    if u.hostname in _LOOPBACK_HOSTS:
        return True
    iss = urlsplit(current_issuer())
    return (u.scheme, u.hostname, u.port) == (iss.scheme, iss.hostname, iss.port)


@contextmanager
def store(write=False):
    dbfile = settings.PROJECTS.parent / "mcp.sqlite3"
    with closing(sqlite3.connect(dbfile, timeout=2.0)) as db:
        db.row_factory = sqlite3.Row
        if dbfile not in ready:
            with db_lock:
                if dbfile not in ready:
                    db.executescript(_SCHEMA)
                    ready.add(dbfile)
        with db:
            if write:
                db.execute("BEGIN IMMEDIATE")
            yield db


def clean(db):
    db.execute("DELETE FROM drafts WHERE created<=?", (now() - LIFETIME,))


def read_json(request):
    if request.content_type != "application/json" or len(request.body) > 65536:
        raise ValueError()
    obj = json.loads(request.body.decode("utf8"))
    if not isinstance(obj, dict):
        raise ValueError()
    return obj


@csrf_dec.csrf_exempt
def mcp_endpoint(request):
    if not _origin_allowed(request.headers.get("Origin", "")):
        return error("forbidden_origin", 403)
    if request.method != "POST":
        return JsonResponse({"name": "MolScreen Local MCP", "endpoint": current_issuer() + "/mcp", "protocol": "Streamable HTTP (JSON-RPC 2.0)"})
    import mcp_tools
    grant = {"uid": 1, "scope": "catalog validate drafts progress"}
    return mcp_tools.rpc(request, grant)


def draft_get(request, draft_id):
    if not re.fullmatch(r"[A-Za-z0-9_-]{20,80}", draft_id):
        return error("not_found", 404)
    with store() as db:
        row = db.execute("SELECT body FROM drafts WHERE id=? AND uid=1 AND created>?", (draft_id, now() - LIFETIME)).fetchone()
    if not row:
        return error("not_found", 404)
    return JsonResponse(json.loads(row["body"]))


urlpatterns = [
    path("mcp", mcp_endpoint),
    path("account/mcp/draft/<str:draft_id>", draft_get),
]
