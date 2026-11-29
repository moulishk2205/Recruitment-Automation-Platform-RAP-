#!/usr/bin/env bash
# Minimal live smoke test against a running RAP API.
# Usage: BASE=http://localhost:4000 ./scripts/smoke.sh
set -euo pipefail

BASE="${BASE:-http://localhost:4000}"
PREFIX="${PREFIX:-api/v1}"

echo "== liveness =="
curl -fsS "${BASE}/health" && echo

echo "== readiness =="
curl -fsS "${BASE}/health/ready" && echo

echo "== openapi title =="
curl -fsS "${BASE}/${PREFIX}/docs-json" | head -c 200 && echo

echo "== error envelope (expect 404 JSON with code+traceId) =="
curl -sS "${BASE}/${PREFIX}/__missing__" && echo

echo "OK"
