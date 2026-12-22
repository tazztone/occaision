import secrets
import urllib.parse
from typing import Optional

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from backend.config import Settings

DEFAULT_ALLOWED_HOSTS = frozenset({"127.0.0.1", "localhost", "testserver"})
DEFAULT_ALLOWED_ORIGINS = (
    "http://127.0.0.1:8000",
    "http://localhost:8000",
    "http://127.0.0.1",
    "http://localhost",
)


def parse_allowed_hosts(raw: str) -> set[str]:
    hosts = set(DEFAULT_ALLOWED_HOSTS)
    for entry in (raw or "").split(","):
        cleaned = entry.strip().lower()
        if not cleaned or cleaned == "*":
            continue
        if "://" in cleaned:
            cleaned = (urllib.parse.urlsplit(cleaned).hostname or "").lower()
        else:
            cleaned = cleaned.split(":")[0].strip()
        if cleaned and cleaned != "*":
            hosts.add(cleaned)
    return hosts


def parse_allowed_origins(raw: str) -> list[str]:
    origins = list(DEFAULT_ALLOWED_ORIGINS)
    seen = set(origins)
    for entry in (raw or "").split(","):
        cleaned = entry.strip().rstrip("/")
        if not cleaned or cleaned == "*":
            continue
        parsed = urllib.parse.urlsplit(cleaned)
        if parsed.scheme in ("http", "https") and parsed.netloc and cleaned not in seen:
            origins.append(cleaned)
            seen.add(cleaned)
    return origins


def is_trusted_origin(
    origin: Optional[str],
    allowed_hosts: Optional[set[str]] = None,
    allowed_origins: Optional[set[str]] = None,
) -> bool:
    if not origin:
        return False
    cleaned = origin.strip().rstrip("/")
    if allowed_origins and cleaned in allowed_origins:
        return True
    try:
        parsed = urllib.parse.urlsplit(cleaned)
    except Exception:
        return False

    if parsed.scheme == "moz-extension":
        return bool(parsed.netloc or parsed.path)
    if parsed.scheme in ("http", "https"):
        host = (parsed.hostname or "").lower()
        hosts = allowed_hosts if allowed_hosts is not None else DEFAULT_ALLOWED_HOSTS
        return host in hosts
    return False


def register_middleware(app: FastAPI, cfg: Settings, auth_token: str) -> tuple[set[str], set[str]]:
    allowed_hosts_set = parse_allowed_hosts(cfg.allowed_hosts)
    allowed_origins_list = parse_allowed_origins(cfg.allowed_origins)
    for loopback_origin in (f"http://127.0.0.1:{cfg.port}", f"http://localhost:{cfg.port}"):
        if loopback_origin not in allowed_origins_list:
            allowed_origins_list.append(loopback_origin)
    allowed_origins_set = set(allowed_origins_list)

    @app.middleware("http")
    async def validate_host_header(request: Request, call_next):
        host = request.headers.get("host", "").split(":")[0].lower()
        if host and host not in allowed_hosts_set:
            return JSONResponse(status_code=403, content={"detail": f"Untrusted Host: {host}"})
        return await call_next(request)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins_list,
        allow_origin_regex=r"^moz-extension://.*",
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def auth_middleware(request: Request, call_next):
        path = request.url.path
        if not cfg.require_auth:
            return await call_next(request)

        if (
            request.method == "OPTIONS"
            or path == "/api/health"
            or path == "/health"
            or path == "/api/auth/pair"
            or not path.startswith("/api/")
        ):
            response = await call_next(request)
            if path == "/":
                is_https = (
                    request.url.scheme == "https"
                    or request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower() == "https"
                )
                response.set_cookie(
                    key="occaision_token",
                    value=auth_token,
                    httponly=True,
                    samesite="strict",
                    secure=is_https,
                    path="/",
                )
            return response

        auth_header = request.headers.get("authorization", "")
        has_bearer = auth_header.startswith("Bearer ") and secrets.compare_digest(
            auth_header[7:].strip(), auth_token
        )
        cookie_token = request.cookies.get("occaision_token", "")
        has_cookie = bool(cookie_token and secrets.compare_digest(cookie_token, auth_token))

        if not (has_bearer or has_cookie):
            return JSONResponse(
                status_code=status.HTTP_401_UNAUTHORIZED,
                content={"detail": "Authentication required"},
            )

        if has_cookie and not has_bearer and request.method in ("POST", "PUT", "PATCH", "DELETE"):
            if request.headers.get("sec-fetch-site") == "cross-site":
                return JSONResponse(
                    status_code=status.HTTP_403_FORBIDDEN,
                    content={"detail": "Cross-site request rejected"},
                )
            origin = request.headers.get("origin")
            if origin:
                if not is_trusted_origin(origin, allowed_hosts_set, allowed_origins_set):
                    return JSONResponse(
                        status_code=status.HTTP_403_FORBIDDEN,
                        content={"detail": f"Untrusted origin: {origin}"},
                    )
            else:
                referer = request.headers.get("referer")
                if referer:
                    try:
                        parsed_ref = urllib.parse.urlsplit(referer)
                        ref_origin = f"{parsed_ref.scheme}://{parsed_ref.netloc}"
                        if not is_trusted_origin(ref_origin, allowed_hosts_set, allowed_origins_set):
                            return JSONResponse(
                                status_code=status.HTTP_403_FORBIDDEN,
                                content={"detail": f"Untrusted referer origin: {ref_origin}"},
                            )
                    except Exception:
                        return JSONResponse(
                            status_code=status.HTTP_403_FORBIDDEN,
                            content={"detail": "Invalid referer header"},
                        )

        return await call_next(request)

    @app.middleware("http")
    async def add_no_cache_for_static(request, call_next):
        response = await call_next(request)
        if request.url.path.endswith((".css", ".js", ".html")) or request.url.path == "/":
            response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
            response.headers["Pragma"] = "no-cache"
            response.headers["Expires"] = "0"
            response.headers["Content-Security-Policy"] = (
                "default-src 'self'; "
                "img-src 'self' data: blob:; "
                "style-src 'self' 'unsafe-inline'; "
                "script-src 'self'; "
                f"connect-src 'self' http://127.0.0.1:{cfg.port} http://localhost:{cfg.port};"
            )
        return response

    return allowed_hosts_set, allowed_origins_set
