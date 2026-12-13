#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ ! -x .venv/bin/python ]]; then
  printf '%s\n' 'Create .venv and install requirements.txt first. See README.md.' >&2
  exit 1
fi
export NEXT_TELEMETRY_DISABLED=1
.venv/bin/python -m uvicorn services.api.main:app --host 127.0.0.1 --port 8000 &
api_pid=$!
trap 'kill "$api_pid" 2>/dev/null || true' EXIT
npm --prefix apps/web run dev
