#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ ! -f ".env" ] && [ -f ".env.example" ]; then
  cp .env.example .env
  echo "[OccAIsion] Created .env from .env.example (default: OpenRouter + meta/muse-ember-1.1:free)."
fi

# Read HOST/PORT from .env only when not overridden in environment
if [ -f ".env" ]; then
  if [ -z "${HOST:-}" ]; then
    ENV_HOST="$(grep -E '^HOST=' .env | tail -n 1 | cut -d= -f2- | tr -d '[:space:]' || true)"
    [ -n "$ENV_HOST" ] && HOST="$ENV_HOST"
  fi
  if [ -z "${PORT:-}" ]; then
    ENV_PORT="$(grep -E '^PORT=' .env | tail -n 1 | cut -d= -f2- | tr -d '[:space:]' || true)"
    [ -n "$ENV_PORT" ] && PORT="$ENV_PORT"
  fi
fi

if [ -x ".venv/bin/uvicorn" ]; then
  UVICORN_BIN=".venv/bin/uvicorn"
  PYTHON_BIN=".venv/bin/python"
elif command -v uvicorn >/dev/null 2>&1; then
  UVICORN_BIN="$(command -v uvicorn)"
  PYTHON_BIN="$(command -v python3 || command -v python)"
else
  echo "[OccAIsion] Error: uvicorn not found. Run once:"
  echo "  python3 -m venv .venv && .venv/bin/pip install -r requirements.txt"
  exit 1
fi

HOST="${HOST:-127.0.0.1}"
PORT="${PORT:-8000}"

# Auto-pick next free port if requested port is already in use
if [ -n "${PYTHON_BIN:-}" ]; then
  FREE_PORT="$("$PYTHON_BIN" - "$HOST" "$PORT" <<'PY'
import socket, sys
host, start_port = sys.argv[1], int(sys.argv[2])
for port in range(start_port, start_port + 25):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind((host, port))
            print(port)
            sys.exit(0)
        except OSError:
            continue
sys.exit(1)
PY
)" || true
  if [ -n "$FREE_PORT" ] && [ "$FREE_PORT" != "$PORT" ]; then
    echo "[OccAIsion] Port ${PORT} is already in use; switching to port ${FREE_PORT}."
    PORT="$FREE_PORT"
  fi
fi

export HOST PORT
echo "[OccAIsion] Starting server at http://${HOST}:${PORT}"
exec "$UVICORN_BIN" backend.main:app --host "$HOST" --port "$PORT"
