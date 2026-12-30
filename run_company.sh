#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if [[ -x ./node_modules/.bin/tsc ]]; then
  echo "Kompiluję frontend TypeScript (web/*.ts -> dist/web/*.js)..."
  npm run build:web
fi

if [[ ! -x ./agents-company ]]; then
  echo "Buduję serwer Agents Company 3D w Blood..."
  blood build -o ./agents-company
fi

echo "=================================================="
echo "  Agents Company 3D (Blood + Antigravity)"
echo "  URL: http://127.0.0.1:${PORT:-8420}"
if [[ -n "${ANTIGRAVITY_LS_ADDRESS:-}" && -n "${ANTIGRAVITY_CSRF_TOKEN:-}" ]]; then
  echo "  Antigravity: ONLINE (${ANTIGRAVITY_LS_ADDRESS})"
else
  echo "  Antigravity: OFFLINE (tryb podglądu)"
fi
echo "=================================================="

exec ./agents-company
