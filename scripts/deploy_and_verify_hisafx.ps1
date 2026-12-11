<#
.SYNOPSIS
    HisaFX Full-Stack Verification, Neon Postgres Extension Setup, GitHub Push,
    and Cloudflare + Deno Deploy DNS/SSL Verification Script for Windows PowerShell.
.DESCRIPTION
    Run this script inside your hisafx-platform project root in PowerShell.
#>

$ErrorActionPreference = "Stop"

Write-Host "=====================================================" -ForegroundColor Cyan
Write-Host "  HISAFX.COM DEPLOYMENT & VERIFICATION PIPELINE" -ForegroundColor Cyan
Write-Host "=====================================================" -ForegroundColor Cyan

# 1. Load .env file variables into current PowerShell session
if (Test-Path ".env") {
    Write-Host "[1/6] Loading environment variables from .env..." -ForegroundColor Yellow
    Get-Content ".env" | ForEach-Object {
        if ($_ -match "^(?<key>[^#=]+)=(?<val>.+)$") {
            $key = $matches['key'].Trim()
            $val = $matches['val'].Trim().Trim('"').Trim("'")
            [Environment]::SetEnvironmentVariable($key, $val, "Process")
        }
    }
} else {
    Write-Host "ERROR: .env file not found in current directory!" -ForegroundColor Red
    exit 1
}

if (-not $env:DATABASE_URL) {
    Write-Host "ERROR: DATABASE_URL is missing in .env!" -ForegroundColor Red
    exit 1
}

# 2. Verify Neon Postgres Extensions (TimescaleDB & PostGIS) & Push Drizzle Schema
Write-Host "[2/6] Verifying Neon Postgres extensions (timescaledb, postgis)..." -ForegroundColor Yellow

$verifyDbScript = @"
import { neon } from "npm:@neondatabase/serverless";
const sql = neon(Deno.env.get("DATABASE_URL"));

try {
  await sql`CREATE EXTENSION IF NOT EXISTS timescaledb CASCADE;`;
  await sql`CREATE EXTENSION IF NOT EXISTS postgis CASCADE;`;
  const exts = await sql`SELECT extname, extversion FROM pg_extension WHERE extname IN ('timescaledb', 'postgis');`;
  console.log("Active Neon Extensions:", exts);
} catch (err) {
  console.error("Extension setup notice:", err.message);
  process.exit(1);
}
"@

$tempVerifyFile = "verify_neon_extensions.ts"
Set-Content -Path $tempVerifyFile -Value $verifyDbScript
deno run --allow-env --allow-net $tempVerifyFile
Remove-Item $tempVerifyFile -Force

Write-Host "[3/6] Pushing Drizzle ORM schema and converting market_candles to TimescaleDB hypertable..." -ForegroundColor Yellow
deno run -A npm:drizzle-kit push

$hypertableScript = @"
import { neon } from "npm:@neondatabase/serverless";
const sql = neon(Deno.env.get("DATABASE_URL"));
await sql`SELECT create_hypertable('market_candles', 'timestamp', if_not_exists => TRUE, migrate_data => TRUE);`;
await sql`CREATE INDEX IF NOT EXISTS idx_users_location ON users USING GIST (location);`;
await sql`CREATE INDEX IF NOT EXISTS idx_soko_location ON soko_listings USING GIST (location);`;
await sql`CREATE INDEX IF NOT EXISTS idx_rentals_location ON rentals USING GIST (location);`;
console.log("TimescaleDB hypertable and PostGIS GIST spatial indexes verified!");
"@

$tempHyperFile = "setup_hypertable.ts"
Set-Content -Path $tempHyperFile -Value $hypertableScript
deno run --allow-env --allow-net $tempHyperFile
Remove-Item $tempHyperFile -Force

# 3. Type-check Fresh Application
Write-Host "[4/6] Running Deno type-check across Fresh routes and islands..." -ForegroundColor Yellow
deno check main.ts

# 4. Commit and Push to GitHub
Write-Host "[5/6] Staging and pushing codebase to GitHub..." -ForegroundColor Yellow
$repoUrl = Read-Host "Enter your GitHub repository URL (or press Enter to skip git push)"
if ($repoUrl -ne "") {
    if (-not (Test-Path ".git")) {
        git init
        git branch -M main
        git remote add origin $repoUrl
    }
    git add .
    git commit -m "Deploy HisaFX: CEX, TON USDK Wallet, Soko Escrow & PostGIS Match"
    git push -u origin main
    Write-Host "Successfully pushed to GitHub! Deno Deploy will auto-build from main." -ForegroundColor Green
}

# 5. Verify Cloudflare DNS & SSL Propagation for hisafx.com
Write-Host "[6/6] Checking Cloudflare DNS & TLS status for hisafx.com..." -ForegroundColor Yellow
try {
    $dnsRecords = Resolve-DnsName -Name "hisafx.com" -ErrorAction Stop
    $dnsRecords | Format-Table Name, Type, IPAddress, NameHost -AutoSize

    $response = Invoke-WebRequest -Uri "https://hisafx.com" -Method Head -UseBasicParsing -ErrorAction SilentlyContinue
    if ($response.StatusCode -eq 200) {
        Write-Host "SUCCESS: https://hisafx.com is live and serving HTTP 200 over TLS!" -ForegroundColor Green
    }
} catch {
    Write-Host "DNS/SSL Checklist for Cloudflare + Deno Deploy:" -ForegroundColor Cyan
    Write-Host "  1. In Deno Deploy -> Project Settings -> Domains, add 'hisafx.com' and 'www.hisafx.com'."
    Write-Host "  2. Copy the A, AAAA, and CNAME records shown by Deno Deploy."
    Write-Host "  3. In Cloudflare DNS for hisafx.com, set Proxy Status to 'DNS Only' (Grey Cloud) until TLS issues."
    Write-Host "  4. Once active, switch Cloudflare SSL/TLS encryption mode to 'Full (Strict)' and enable Orange Cloud."
}

Write-Host "=====================================================" -ForegroundColor Cyan
Write-Host "  DEPLOYMENT WORKFLOW COMPLETE" -ForegroundColor Cyan
Write-Host "=====================================================" -ForegroundColor Cyan
