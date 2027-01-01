#!/usr/bin/env python3
"""MolScreen Local Server — single-user standalone launcher (Apache-2.0)."""
import argparse, os, secrets, sys, threading, webbrowser
from contextlib import closing
from pathlib import Path
from urllib.parse import urlsplit

BASE = Path(__file__).resolve().parent
if str(BASE) not in sys.path:
    sys.path.insert(0, str(BASE))
os.environ.setdefault("PYTHONDONTWRITEBYTECODE", "1")


def _write_secret(path: Path, value: str):
    path.parent.mkdir(parents=True, exist_ok=True)
    if os.name != "nt":
        fd = os.open(str(path), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="ascii") as fh:
            fh.write(value)
    else:
        path.write_text(value, encoding="ascii")


def _display_host(host: str) -> str:
    return "127.0.0.1" if host in ("0.0.0.0", "::", "") else host


def configure(*, host="127.0.0.1", port=8768, data_dir=None):
    from django.conf import settings
    if settings.configured:
        from django.core.wsgi import get_wsgi_application
        return get_wsgi_application()

    data = Path(data_dir or os.environ.get("MOLSCREEN_DATA_DIR") or (BASE / "data")).resolve()
    data.mkdir(parents=True, exist_ok=True)
    os.environ["MOLSCREEN_DATA_DIR"] = str(data)
    tmp_dir = data / "tmp"
    tmp_dir.mkdir(exist_ok=True)
    secret_file = data / "secret.key"
    if not secret_file.exists():
        _write_secret(secret_file, secrets.token_urlsafe(48))

    disp_host = _display_host(host)
    public_url = (os.environ.get("MOLSCREEN_PUBLIC_URL") or f"http://{disp_host}:{port}").rstrip("/")
    pub_host = urlsplit(public_url).hostname
    extra_hosts = [h.strip() for h in os.environ.get("MOLSCREEN_ALLOWED_HOSTS", "").split(",") if h.strip()]
    allowed = sorted({
        h for h in ("127.0.0.1", "localhost", "[::1]", None if host in ("0.0.0.0", "::", "") else host, pub_host, *extra_hosts)
        if h
    })

    settings.configure(
        SECRET_KEY=secret_file.read_text(encoding="ascii").strip(),
        DEBUG=False,
        ALLOWED_HOSTS=allowed,
        ROOT_URLCONF="shared_views",
        LANGUAGE_CODE="zh-hans",
        TIME_ZONE="UTC",
        USE_TZ=True,
        PROJECTS=data / "members",
        MOLSCREEN_DATA_DIR=data,
        MOLSCREEN_PUBLIC_URL=public_url,
        MIDDLEWARE=[
            "django.middleware.gzip.GZipMiddleware",
            "shared_views.boundary",
            "django.middleware.csrf.CsrfViewMiddleware",
            "shared_views.authorize",
        ],
        TEMPLATES=[{"BACKEND": "django.template.backends.django.DjangoTemplates", "DIRS": [BASE / "templates"]}],
        DATA_UPLOAD_MAX_MEMORY_SIZE=128 * 1024 ** 2,
        FILE_UPLOAD_TEMP_DIR=str(tmp_dir),
        CSRF_COOKIE_NAME="mscsrf",
        CSRF_COOKIE_SAMESITE="Lax",
        CSRF_TRUSTED_ORIGINS=sorted({public_url, f"http://127.0.0.1:{port}", f"http://localhost:{port}"}),
    )
    from django.core.wsgi import get_wsgi_application
    return get_wsgi_application()


def _recover_projects(folder):
    import sqlite3, agent, fullsources
    for proj in folder.glob("*.sqlite"):
        try:
            with closing(agent.connect(proj)) as db:
                st = fullsources.status(db)
            if st and st["state"] in {"ready", "running"}:
                fullsources.start(proj)
        except sqlite3.Error:
            pass


def main():
    parser = argparse.ArgumentParser(description="MolScreen — Local High-Throughput Molecular Screening & Inverse Design")
    parser.add_argument("--host", default=os.environ.get("MOLSCREEN_HOST", "127.0.0.1"), help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=int(os.environ.get("MOLSCREEN_PORT", "8768")), help="Port (default: 8768)")
    parser.add_argument("--data-dir", default=os.environ.get("MOLSCREEN_DATA_DIR", ""), help="Workspace data directory (default: ./data)")
    parser.add_argument("--open", action="store_true", help="Open browser automatically on startup")
    args = parser.parse_args()

    application = configure(host=args.host, port=args.port, data_dir=args.data_dir or None)
    import qc_vault, shared_views
    from django.conf import settings
    folder = shared_views.member_dir()
    tok = qc_vault.user_database.set(shared_views.vault_for())
    try:
        _recover_projects(folder)
    finally:
        qc_vault.user_database.reset(tok)

    url = settings.MOLSCREEN_PUBLIC_URL
    if args.host in ("0.0.0.0", "::") and not Path("/.dockerenv").exists():
        print("  [WARNING] Binding to all network interfaces in single-user mode without login authentication.\n"
              "            Restrict access with a firewall or bind to 127.0.0.1 for local-only use.", flush=True)
    print(f"\n  MolScreen Local Server running at:\n    Web UI : {url}/modes/\n    MCP    : {url}/mcp\n    Data   : {folder.parent}\n", flush=True)
    if args.open:
        threading.Timer(0.9, lambda: webbrowser.open(f"{url}/modes/")).start()

    try:
        from waitress import serve
        serve(application, host=args.host, port=args.port, threads=8, expose_tracebacks=False, max_request_body_size=128 * 1024 ** 2)
    except ImportError:
        from django.core.servers.basehttp import ThreadedWSGIServer, WSGIRequestHandler
        with ThreadedWSGIServer((args.host, args.port), WSGIRequestHandler) as srv:
            srv.set_app(application)
            srv.serve_forever()


if __name__ == "__main__":
    main()
