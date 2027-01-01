"""AI assistant client for MolScreen (standalone local mode).

Supports DeepSeek, Kimi, OpenAI, and any OpenAI-compatible Custom endpoint (including local
Ollama / vLLM / LiteLLM servers). API keys can be configured via environment variables
(DEEPSEEK_API_KEY, OPENAI_API_KEY, KIMI_API_KEY / MOONSHOT_API_KEY, MOLSCREEN_AI_API_KEY)
or saved locally in SQLite obfuscated with a per-installation random key file.
"""
import hashlib, hmac, http.client, json, os, re, secrets, sqlite3
from contextlib import closing, contextmanager
from pathlib import Path
from threading import BoundedSemaphore
from urllib.parse import urlsplit
from django.conf import settings

PROVIDERS = {
    "DeepSeek": ("api.deepseek.com", "/chat/completions", "deepseek-chat"),
    "Kimi": ("api.moonshot.cn", "/v1/chat/completions", "kimi-k2.5"),
    "OpenAI": ("api.openai.com", "/v1/chat/completions", "gpt-4.1-mini"),
    "Custom": ("", "/v1/chat/completions", ""),
}
_ENV_MAP = {
    "DeepSeek": ("DEEPSEEK_API_KEY", "DEEPSEEK_MODEL", "DEEPSEEK_BASE_URL"),
    "Kimi": ("KIMI_API_KEY", "KIMI_MODEL", "KIMI_BASE_URL"),
    "OpenAI": ("OPENAI_API_KEY", "OPENAI_MODEL", "OPENAI_BASE_URL"),
    "Custom": ("MOLSCREEN_AI_API_KEY", "MOLSCREEN_AI_MODEL", "MOLSCREEN_AI_BASE_URL"),
}
slots = BoundedSemaphore(2)
_DDL = (
    "CREATE TABLE IF NOT EXISTS endpoints(id INTEGER PRIMARY KEY,provider TEXT,model TEXT,secret BLOB,allowance INTEGER)",
    "CREATE TABLE IF NOT EXISTS usage(id INTEGER PRIMARY KEY,used INTEGER DEFAULT 0,cap INTEGER)",
    "CREATE TABLE IF NOT EXISTS models_by_provider(id INTEGER,provider TEXT,model TEXT,secret BLOB,base TEXT,protocol TEXT,PRIMARY KEY(id,provider))",
)
_HINTS = {401: "密钥无效", 403: "请检查密钥权限和模型分组", 404: "请检查接口地址、类型和模型名", 429: "额度不足或请求过于频繁"}
_LOCAL_CAP = 999999


class ModelError(ValueError):
    pass


def model_guide(key="full:pubchem", extra=False, design=False, *, structured=False, native=False):
    import assistant_plan
    guide = Path(__file__).with_name("assistant-guide.txt").read_text(encoding="utf8").strip()
    if structured and design and (part := guide.partition("• 有 PLAN 时"))[1]:
        guide = "本次任务是为软件生成一个 JSON 对象。按最后的输出约定作答。\n" + part[0].rstrip()
    return guide + "\n\n" + assistant_plan.instruction(key, extra, design=design, structured=structured and design, native=native)


def _master_key():
    key_path = Path(settings.PROJECTS).parent / "local.key"
    key_path.parent.mkdir(parents=True, exist_ok=True)
    if key_path.is_file():
        raw = key_path.read_bytes()
        if len(raw) == 32:
            return raw
    raw = secrets.token_bytes(32)
    if os.name != "nt":
        fd = os.open(str(key_path), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "wb") as fh:
            fh.write(raw)
    else:
        key_path.write_bytes(raw)
    return raw


def _xor_stream(key, nonce, data):
    out = bytearray(len(data))
    blk, pos = 0, 0
    while pos < len(data):
        pad = hmac.new(key, nonce + blk.to_bytes(4, "big"), hashlib.sha256).digest()
        n = min(len(pad), len(data) - pos)
        for i in range(n):
            out[pos + i] = data[pos + i] ^ pad[i]
        pos += n
        blk += 1
    return bytes(out)


def protect(data, decode=False):
    """Cross-platform local secret sealing using a per-data-dir 256-bit key."""
    key = _master_key()
    if not decode:
        nonce = secrets.token_bytes(16)
        ct = _xor_stream(key, nonce, data)
        tag = hmac.new(key, b"ms-v1" + nonce + ct, hashlib.sha256).digest()
        return b"MS1" + nonce + tag + ct
    if not isinstance(data, (bytes, bytearray)) or len(data) < 51 or not data.startswith(b"MS1"):
        raise ValueError("本地密钥格式无效，请重新保存 API Key")
    nonce, tag, ct = bytes(data[3:19]), bytes(data[19:51]), bytes(data[51:])
    expect = hmac.new(key, b"ms-v1" + nonce + ct, hashlib.sha256).digest()
    if not hmac.compare_digest(tag, expect):
        raise ValueError("本地密钥校验失败，请重新保存 API Key")
    return _xor_stream(key, nonce, ct)


@contextmanager
def database():
    with closing(sqlite3.connect(settings.PROJECTS.parent / "assistant.sqlite3", timeout=5)) as db, db:
        for sql in _DDL:
            db.execute(sql)
        yield db


def _env_profiles():
    out = {}
    for prov, (k_env, m_env, b_env) in _ENV_MAP.items():
        tok = (os.environ.get(k_env) or (os.environ.get("MOONSHOT_API_KEY") if prov == "Kimi" else "") or "").strip()
        base = (os.environ.get(b_env) or "").strip().rstrip("/")
        if prov == "Custom":
            if not base:
                continue
            if not tok and urlsplit(base).scheme == "http":
                tok = "local-no-key"
        if not tok:
            continue
        model = (os.environ.get(m_env) or PROVIDERS[prov][2] or "gpt-4.1-mini").strip()
        out[prov] = (model, tok, base, "chat")
    return out


def endpoint(db, uid):
    row = db.execute("SELECT provider,model,secret,allowance FROM endpoints WHERE id=?", (uid,)).fetchone()
    if row and row[0] in PROVIDERS:
        return row
    env = _env_profiles()
    if env:
        p = next(iter(env))
        return (p, env[p][0], env[p][1], _LOCAL_CAP)
    return ("DeepSeek", "deepseek-chat", None, _LOCAL_CAP)


def balance(db, uid):
    used = (db.execute("SELECT used FROM usage WHERE id=?", (uid,)).fetchone() or (0,))[0]
    return dict(used=used, cap=_LOCAL_CAP, left=max(0, _LOCAL_CAP - used))


def profiles(db, uid):
    default, model, key, _ = endpoint(db, uid)
    saved = {
        p: (m, k, b, t)
        for p, m, k, b, t in db.execute("SELECT provider,model,secret,base,protocol FROM models_by_provider WHERE id=?", (uid,))
        if p in PROVIDERS
    }
    if key and isinstance(key, (bytes, bytearray)) and default not in saved:
        saved[default] = (model, key, "", "chat")
    for p, vals in _env_profiles().items():
        if p not in saved:
            saved[p] = vals
    return saved


def amount(v):
    if type(v) != int or not 0 <= v <= 1000000:
        raise ValueError("额度应为 0 到 1000000 的整数")
    return v


def status(user):
    import assistant_plan
    with database() as db:
        out = dict(
            funnelProfiles=list(assistant_plan.LIBS),
            admin=False,
            providers={k: v[2] for k, v in PROVIDERS.items()},
            **balance(db, user.pk),
        )
        profs = profiles(db, user.pk)
        prov, model, key, _ = endpoint(db, user.pk)
        ready = bool(key or profs)
        saved_pub = {p: dict(model=m, base=b, protocol=t) for p, (m, _, b, t) in profs.items()}
        info = dict(provider=prov, model=model, ready=ready, saved=saved_pub)
        out["personal"] = info
        out["platform"] = dict(provider=prov, model=model, ready=False, saved={})
        return out


def routing(data):
    if data.get("provider") != "Custom":
        return "", "chat"
    if (protocol := data.get("protocol", "chat")) not in ("chat", "responses"):
        raise ValueError("请检查自定义接口类型")
    raw = str(data.get("base", "")).strip().rstrip("/")
    u = urlsplit(raw)
    allow_http = u.hostname in ("127.0.0.1", "localhost", "::1", "host.docker.internal") or os.environ.get("MOLSCREEN_ALLOW_HTTP_AI") == "1"
    is_local = u.scheme == "http" and allow_http
    if not u.hostname or (u.scheme != "https" and not is_local):
        raise ValueError("请填写 HTTPS 接口地址，或本机 http://127.0.0.1 / localhost / host.docker.internal 地址")
    path = u.path
    for end, kind in (("/chat/completions", "chat"), ("/responses", "responses")):
        if path.endswith(end):
            if kind != protocol:
                raise ValueError("地址与接口类型不匹配")
            path = path[: -len(end)]
    port = f":{u.port}" if u.port else ""
    return f"{u.scheme}://{u.hostname}{port}{path or '/v1'}", protocol


def save(user, data):
    scope = data.get("scope")
    if scope not in ("personal", "platform"):
        raise ValueError("无效设置")
    uid = user.pk
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        old, _, _, allowance = endpoint(db, uid)
        saved = {
            p: (m, k, b, t)
            for p, m, k, b, t in db.execute("SELECT provider,model,secret,base,protocol FROM models_by_provider WHERE id=?", (uid,))
            if p in PROVIDERS
        }
        provider = data.get("provider", old)
        if not isinstance(provider, str) or provider not in PROVIDERS:
            raise ValueError("请选择受支持的厂商")
        if data.get("clear") is True:
            saved.pop(provider, None)
            db.execute("DELETE FROM models_by_provider WHERE id=? AND provider=?", (uid, provider))
            if old == provider:
                if saved:
                    old = next(iter(saved))
                else:
                    db.execute("DELETE FROM endpoints WHERE id=?", (uid,))
            provider = old
        else:
            base, protocol = routing(data)
            model = str(data.get("model", "")).strip()
            if not re.fullmatch(r"[a-zA-Z0-9._:/-]{1,128}", model):
                raise ValueError("请填写正确的模型名")
            if token := str(data.get("key", "")).strip():
                if not re.fullmatch(r"[!-~]{4,512}", token):
                    raise ValueError("请检查 API Key 格式")
                secret = protect(token.encode())
            elif provider in saved and saved[provider][2] == base:
                secret = saved[provider][1]
            elif provider == "Custom" and urlsplit(base).scheme == "http":
                secret = protect(b"local-no-key")
            else:
                raise ValueError("更换厂商或接口地址时请填写对应的 API Key")
            saved[provider] = (model, secret, base, protocol)
        for p, vals in saved.items():
            db.execute("INSERT OR REPLACE INTO models_by_provider VALUES(?,?,?,?,?,?)", (uid, p, *vals))
        if provider in saved:
            db.execute("INSERT OR REPLACE INTO endpoints VALUES(?,?,?,?,?)", (uid, provider, saved[provider][0], saved[provider][1], _LOCAL_CAP))
    return status(user)


def response_text(obj):
    if obj.get("status") in ("incomplete", "failed", "cancelled"):
        raise ModelError("模型未完成回答，请精简问题或更换模型")
    msgs = [m for m in obj.get("output", []) if m.get("type") == "message" and m.get("role", "assistant") == "assistant"]
    finals = [m for m in msgs if m.get("phase") == "final_answer"]
    if not finals and not msgs and obj.get("output_text"):
        return obj["output_text"]
    if not (sel := finals or [m for m in msgs if m.get("phase") != "commentary"]) and msgs:
        raise ModelError("模型未返回最终回答，请减少轮次后再试")
    return "\n".join(c["text"] for m in sel for c in m.get("content", []) if c.get("type") == "output_text") or obj.get("output_text", "")


def streamed(response):
    parts, phases, size = {}, {}, 0
    body = lambda: "\n".join("".join(parts[k]) for k in sorted(parts) if (k[0] in fin if (fin := {i for i, ph in phases.items() if ph == "final_answer"}) else phases.get(k[0]) != "commentary"))
    for line in response:
        if (size := size + len(line)) > 2097152:
            raise ModelError("模型回复过长")
        if not line.startswith(b"data:") or not (raw := line[5:].strip()):
            continue
        if raw == b"[DONE]":
            return body()
        ev = json.loads(raw)
        kind, key = ev.get("type"), (ev.get("output_index", 0), ev.get("content_index", 0))
        if kind in ("response.failed", "response.incomplete", "error"):
            raise ModelError("模型未完成回答，请减少轮次后再试")
        if kind in ("response.output_item.added", "response.output_item.done") and (ph := ev.get("item", {}).get("phase")):
            phases[key[0]] = ph
        if kind == "response.output_text.delta":
            parts.setdefault(key, []).append(ev["delta"])
        if kind == "response.output_text.done" and ev.get("text"):
            parts[key] = [ev["text"]]
        if kind == "response.completed":
            return response_text(ev.get("response", {})) or body()
    raise ModelError("接口未返回完整回答，请检查接口类型和模型名")


def _open_conn(scheme, host, port, timeout):
    cls = http.client.HTTPConnection if scheme == "http" else http.client.HTTPSConnection
    return cls(host, port=port, timeout=timeout)


def send(provider, model, secret, prompt, system=None, base="", protocol="chat", *, schema=None, json_mode=False):
    host, path, _ = PROVIDERS[provider]
    scheme, port = "https", None
    guide = system if system is not None else model_guide()
    data = dict(model=model, stream=False, messages=[dict(role="system", content=guide), dict(role="user", content=prompt)])
    if provider == "Custom" or base:
        if provider == "Custom":
            base, protocol = routing(dict(provider=provider, base=base, protocol=protocol))
        u = urlsplit(base)
        scheme, host, port = u.scheme or "https", u.hostname, u.port
        path = (u.path.rstrip("/") or "/v1") + ("/responses" if protocol == "responses" else "/chat/completions")
        if protocol == "responses":
            data = dict(
                model=model, instructions=guide,
                input=[dict(role="user", content=[dict(type="input_text", text=prompt)])],
                stream=True, store=False, **({"text": {"format": schema}} if schema else {}),
            )
    elif provider == "Kimi":
        data.update(max_tokens=4096, **({"thinking": {"type": "disabled"}} if model.startswith(("kimi-k2.5", "kimi-k2.6")) else {}))
    elif provider == "DeepSeek":
        data.update(max_tokens=4096)
        if not any(t in model.lower() for t in ("reasoner", "r1")):
            data["thinking"] = {"type": "disabled"}
        if json_mode:
            data["response_format"] = {"type": "json_object"}
    else:
        data.update(max_completion_tokens=2800, store=False)
    token = secret if isinstance(secret, str) else protect(secret, True).decode("ascii")
    hdrs = {"Content-Type": "application/json", "Accept": "text/event-stream" if data["stream"] else "application/json"}
    if token and token != "local-no-key":
        hdrs["Authorization"] = "Bearer " + token
    timeout = 95 if provider in ("DeepSeek", "Kimi", "Custom") else 50
    with closing(_open_conn(scheme, host, port, timeout)) as conn:
        conn.request("POST", path, json.dumps(data, ensure_ascii=False).encode(), hdrs)
        resp = conn.getresponse()
        if resp.status == 400 and provider == "DeepSeek" and ("response_format" in data or "thinking" in data):
            data.pop("response_format", None)
            data.pop("thinking", None)
            with closing(_open_conn(scheme, host, port, timeout)) as conn2:
                conn2.request("POST", path, json.dumps(data, ensure_ascii=False).encode(), hdrs)
                resp = conn2.getresponse()
                if resp.status != 200:
                    raise ModelError(f"{provider} HTTP {resp.status} · {_HINTS.get(resp.status, '请检查接口类型和模型名')}")
                obj = json.loads(resp.read(512 * 1024))
                result = obj["choices"][0]["message"]["content"]
        else:
            if resp.status != 200:
                raise ModelError(f"{provider} HTTP {resp.status} · {_HINTS.get(resp.status, '请检查接口类型和模型名')}")
            if protocol == "responses" and "text/event-stream" in resp.getheader("Content-Type", ""):
                result = streamed(resp)
            else:
                obj = json.loads(resp.read(512 * 1024))
                result = response_text(obj) if protocol == "responses" else obj["choices"][0]["message"]["content"]
        if not isinstance(result, str) or not result.strip():
            raise ModelError("未收到模型正文，请检查接口类型")
        return result.replace(token, "***")[:16000]


def chat(user, scope, prompt, design=None, *, library="full:pubchem", extra=False, review=False, inverse=False):
    scope_part, _, requested = str(scope or "personal").partition(":")
    if scope_part not in ("platform", "personal"):
        raise ValueError("请选择模型来源")
    if design:
        library, extra = design
    import assistant_plan
    assistant_plan.sources(library)
    if not slots.acquire(False):
        raise ValueError("助手正在处理其他请求，请稍后再试")

    def with_bal(**kw):
        with database() as db:
            return dict(**kw, **balance(db, user.pk))

    try:
        with database() as db:
            profs = profiles(db, user.pk)
            provider = requested or endpoint(db, user.pk)[0]
            if provider not in profs and profs:
                provider = next(iter(profs))
            model, secret, base, protocol = profs.get(provider, (None, None, None, None))
            if not secret:
                raise ValueError("请先在设置中配置个人 API Key，或设置 DEEPSEEK_API_KEY / OPENAI_API_KEY 环境变量")
        reply = None
        try:
            import design_import
            refs = design_import.extract_prompt_references(prompt)
            eff_prompt = prompt
            if refs:
                ref_lines = "; ".join(f"{lbl} => SMILES: {smi} ({src})" for lbl, smi, src in refs)
                eff_prompt = f"{prompt}\n\n[系统已从化学数据库核验以下参照结构，若方案或回答使用这些分子请原样采用对应 SMILES，勿自行猜测：{ref_lines}]"
            structured = bool(design and (provider in ("OpenAI", "DeepSeek") or (provider == "Custom" and (protocol == "responses" or model.lower().startswith("gpt")))))
            if inverse:
                import design_advisor
                system = design_advisor.guide()
            else:
                system = model_guide(library, extra is True, design=design is not None, structured=structured, native=False)
            reply = send(provider, model, secret, eff_prompt, system, base, protocol, json_mode=(structured and provider == "DeepSeek"))
            if not design and review and re.search(r"(?im)^[ \t]*(?:\*\*)?PLAN\b(?:\*\*)?\s*[:：]?\s*\[", reply):
                design = (library, extra)
            result = design_advisor.parse(reply) if inverse else (assistant_plan.parse(reply, *design, review=review, native=False) if design else dict(reply=reply[:8000]))
        except Exception as exc:
            if isinstance(exc, ModelError):
                raise ValueError(str(exc)) from None
            if isinstance(exc, OSError):
                raise ValueError(provider + " 连接失败或超时，请检查服务地址") from None
            if inverse:
                raise ValueError("未获得有效的指标方案，请补充目标后重试，或手动选择指标") from None
            if not design:
                raise ValueError("模型未返回有效回答，请检查密钥、模型和网络。") from None
            if isinstance(exc, assistant_plan.Clarification):
                return with_bal(clarification=exc.question)
            if reply and not re.search(r"\b(?:PLAN|PICK)\b", reply, re.I) and len(reply.strip()) <= 500 and not reply.lstrip().startswith(("[", "{", "`")):
                return with_bal(clarification=reply)
            if review and isinstance(exc, assistant_plan.PlanError):
                return with_bal(rules=[], issues=exc.issues, modelText=reply)
            reason = "模型方案未通过指标或参数校验，请补充目标、参照结构或数据来源。" if reply else "未能获取模型方案，请检查 API 设置或网络。"
            raise ValueError(reason + "没有创建项目。") from None
        return with_bal(**result)
    finally:
        slots.release()
