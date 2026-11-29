# Initialize the RAP database from scratch (Windows PowerShell).
#   powershell -ExecutionPolicy Bypass -File scripts\init-db.ps1
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')   # -> RAP_DB root

Write-Host "==> RAP_DB init"
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw "Docker is required (https://docs.docker.com/get-docker/)" }
if (-not (Get-Command node   -ErrorAction SilentlyContinue)) { throw "Node.js >=18.18 is required" }

# 1. env file
if (-not (Test-Path .env)) { Copy-Item .env.example .env; Write-Host "   created .env from .env.example" }

# 2. start Postgres
Write-Host "==> starting Postgres (docker compose up -d)"
docker compose up -d

# 3. wait until it accepts connections
Write-Host "==> waiting for Postgres to be healthy"
$ready = $false
for ($i = 0; $i -lt 30; $i++) {
  try { docker exec rap-postgres pg_isready -U rap -d rap 2>$null | Out-Null; if ($LASTEXITCODE -eq 0) { $ready = $true; break } } catch {}
  Start-Sleep -Seconds 2
}
if (-not $ready) { throw "Postgres did not become ready" }
Write-Host "   Postgres is ready"

# 4. install deps + generate client
Write-Host "==> installing dependencies (npm install)"
npm install

# 5. apply migrations + seed
Write-Host "==> applying migrations (prisma migrate deploy)"
npm run db:deploy
Write-Host "==> creating bootstrap login accounts (prisma db seed)"
npm run db:seed

Write-Host ""
Write-Host "==> DONE. RAP database is ready."
Write-Host "    Connect with: postgresql://rap:rap@localhost:5433/rap?schema=public"
Write-Host "    Browse it:    npm run db:studio"
