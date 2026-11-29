#!/usr/bin/env bash
# Initialize the RAP database from scratch (macOS/Linux/Git-Bash).
#   bash scripts/init-db.sh
set -euo pipefail
cd "$(dirname "$0")/.."   # -> RAP_DB root

echo "==> RAP_DB init"
command -v docker >/dev/null 2>&1 || { echo "ERROR: Docker is required (https://docs.docker.com/get-docker/)"; exit 1; }
command -v node  >/dev/null 2>&1 || { echo "ERROR: Node.js >=18.18 is required"; exit 1; }

# 1. env file
if [ ! -f .env ]; then cp .env.example .env; echo "   created .env from .env.example"; fi
set -a; . ./.env; set +a

# 2. start Postgres
echo "==> starting Postgres (docker compose up -d)"
docker compose up -d

# 3. wait until it accepts connections
echo "==> waiting for Postgres to be healthy"
for i in $(seq 1 30); do
  if docker exec rap-postgres pg_isready -U "${POSTGRES_USER:-rap}" -d "${POSTGRES_DB:-rap}" >/dev/null 2>&1; then
    echo "   Postgres is ready"; break
  fi
  [ "$i" -eq 30 ] && { echo "ERROR: Postgres did not become ready"; exit 1; }
  sleep 2
done

# 4. install deps + generate client
echo "==> installing dependencies (npm install)"
npm install

# 5. apply migrations + seed
echo "==> applying migrations (prisma migrate deploy)"
npm run db:deploy
echo "==> creating bootstrap login accounts (prisma db seed)"
npm run db:seed

echo ""
echo "==> DONE. RAP database is ready."
echo "    Connect with: ${DATABASE_URL:-postgresql://rap:rap@localhost:5433/rap?schema=public}"
echo "    Browse it:    npm run db:studio"
