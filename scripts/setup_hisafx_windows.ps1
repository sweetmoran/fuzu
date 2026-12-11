# HisaFX Platform - Windows PowerShell Automated Project Scaffolder
# Run this script in PowerShell after running: deno create jsr:@fresh/init hisafx-platform

$ErrorActionPreference = "Stop"

Write-Host "Creating HisaFX directory structure..." -ForegroundColor Cyan

$dirs = @(
    "db",
    "utils",
    "routes\api\auth",
    "routes\api\market",
    "routes\api\trade",
    "routes\api\wallet",
    "routes\api\soko",
    "routes\api\social",
    "islands"
)

foreach ($dir in $dirs) {
    if (-not (Test-Path $dir)) {
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
    }
}

Write-Host "Installing Deno dependencies (Drizzle, Neon, Lightweight-Charts)..." -ForegroundColor Cyan
deno add npm:drizzle-orm npm:@neondatabase/serverless npm:drizzle-kit npm:zod npm:lightweight-charts

Write-Host "Creating .env template..." -ForegroundColor Cyan
@"
DATABASE_URL="postgresql://user:password@ep-xyz.us-east-2.aws.neon.tech/neondb?sslmode=require"
ALPHAVANTAGE_API_KEY="YOUR_ALPHAVANTAGE_KEY"
JWT_SECRET="change-this-to-a-long-random-secret"
TON_MASTER_WALLET="EQBrs7NynkvI5km2Oom6abCZbBYqQzw5J8ATYwF8qR4Hursv"
USDK_MINT_ADDRESS="UQBEm8iT1jmQDf1X_rRbFzugFXJ6ITmRigoxdfqY8qe5CXQS"
DARAJA_CONSUMER_KEY=""
DARAJA_CONSUMER_SECRET=""
DARAJA_PASSKEY=""
DARAJA_SHORTCODE=""
JENGA_API_KEY=""
JENGA_MERCHANT_CODE=""
"@ | Set-Content -Path ".env" -Encoding UTF8

Write-Host "Folder structure and .env initialized successfully!" -ForegroundColor Green
Write-Host "Next steps:" -ForegroundColor Yellow
Write-Host "1. Populate your Neon DATABASE_URL and API keys in .env"
Write-Host "2. Run 'CREATE EXTENSION IF NOT EXISTS timescaledb; CREATE EXTENSION IF NOT EXISTS postgis;' in Neon SQL Editor"
Write-Host "3. Push Drizzle schema with: deno run -A npm:drizzle-kit push"
