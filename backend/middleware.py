import secrets
import urllib.parse
from typing import Optional

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from backend.config import Settings


def is_trusted_origin(origin: Optional[str]) -> bool:
    if not origin:
        return False
    try:
        parsed = urllib.parse.urlsplit(origin)
    except Exception:
        return False

    if parsed.scheme == "moz-extension":
        return bool(parsed.netloc or parsed.path)
    if parsed.scheme in ("http", "https"):
        host = (parsed.hostname or "").lower()
        return host in {"127.0.0.1", "localhost", "testserver"}
    return False


def register_middleware(app: FastAPI, cfg: Settings, auth_token: str) -> None:
    @app.middleware("http")
    async def validate_host_header(request: Request, call_next):
        host = request.headers.get("host", "").split(":")[0].lower()
        allowed_hosts = {"127.0.0.1", "localhost", "testserver"}
        if host and host not in allowed_hosts:
            return JSONResponse(status_code=403, content={"detail": f"Untrusted Host: {host}"})
        return await call_next(request)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://127.0.0.1:8000",
            "http://localhost:8000",
            "http://127.0.0.1",
            "http://localhost",
        ],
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
            path == "/api/health"
            or path == "/health"
            or path == "/api/auth/pair"
            or not path.startswith("/api/")
        ):
            response = await call_next(request)
            if path == "/":
                response.set_cookie(
                    key="occaision_token",
                    value=auth_token,
                    httponly=True,
                    samesite="strict",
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
                if not is_trusted_origin(origin):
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
                        if not is_trusted_origin(ref_origin):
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
                "connect-src 'self' http://127.0.0.1:8000 http://localhost:8000;"
            )
        return response
