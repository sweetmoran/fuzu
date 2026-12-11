# HisaFX Platform - Complete Project Architecture & Source Blueprint
**Domain:** hisafx.com (Cloudflare DNS -> Deno Deploy)  
**Stack:** Deno, Fresh, TailwindCSS, Drizzle ORM, Neon Postgres (TimescaleDB + PostGIS), TradingView Lightweight Charts, TON Web3 (`USDK` Jetton), Daraja STK Push, Equity Jenga API, WebRTC

---

## 1. Project Folder Structure

```text
hisafx-platform/
├── .env                          # Local environment secrets (Neon, AlphaVantage, TON, Daraja, Jenga)
├── deno.json                     # Deno configuration, tasks, and JSR/NPM imports
├── main.ts                       # Production entrypoint (Deno Deploy)
├── dev.ts                        # Development server entrypoint
├── drizzle.config.ts             # Drizzle Kit migration config
├── db/
│   ├── index.ts                  # Neon HTTP driver & Drizzle client initialization
│   ├── schema.ts                 # Full PostgreSQL schema (RBAC, TimescaleDB candles, USDK Ledger, PostGIS)
│   └── seed.ts                   # Initial 10,000,000 USDK master reserve & admin seed
├── utils/
│   ├── auth.ts                   # JWT session signing/verification & RBAC middleware (user, manager, admin)
│   ├── etl.ts                    # Deno.cron() AlphaVantage ETL pipeline with onConflictDoUpdate
│   ├── ledger.ts                 # Permissioned in-app blockchain ledger (immutable SHA-256 hash chain)
│   ├── ton.ts                    # TON Gram & USDK Jetton verification helpers
│   └── payments.ts               # Safaricom Daraja STK Push & Equity Jenga Card API clients
├── routes/
│   ├── _app.tsx                  # Root HTML shell & TailwindCSS stylesheet
│   ├── _middleware.ts            # Global session & RBAC route guard
│   ├── index.tsx                 # Main SPA route (Auth gate -> AppShell defaulting to 'trade' tab)
│   └── api/
│       ├── auth/
│       │   ├── signup.ts         # User registration + auto TON/USDK sub-wallet creation
│       │   └── signin.ts         # Role-based authentication
│       ├── market/
│       │   └── candles.ts        # Query TimescaleDB candles by asset & timeframe
│       ├── trade/
│       │   ├── execute.ts        # Open Perp (10% comm) or Binary (80% payout) position
│       │   └── close.ts          # Close position & settle USDK ledger
│       ├── wallet/
│       │   ├── daraja-stk.ts     # Initiate M-Pesa STK Push
│       │   ├── jenga-card.ts     # Initiate Equity Jenga card payment
│       │   ├── withdraw.ts       # Withdraw USDK to M-Pesa, Bank, or external TON wallet
│       │   └── stake.ts          # Stake USDK for 30% monthly yield
│       ├── soko/
│       │   └── escrow.ts         # P2P marketplace listing & smart-escrow lock/release
│       └── social/
│           ├── match.ts          # PostGIS distance + profile attribute matching engine
│           ├── signal.ts         # WebRTC signaling endpoint for video calls & chat
│           └── meet.ts           # Airbnb / Guest rental booking in USDK
├── islands/
│   ├── AppShell.tsx              # Sleek tabbed SPA shell (Trade, Wallet, Soko, Chat + Profile)
│   ├── TradingTerminal.tsx       # Lightweight-Charts candlestick chart, SMA/Trendlines, Fullscreen, Order Menu
│   ├── PortfolioLedger.tsx       # Perp & Binary accounts, active trades, margin, equity & ledger history
│   ├── TonWalletManager.tsx      # Deposit, Withdraw, Stake (30%/mo), and Smart Contract Accounts
│   ├── SokoMarketplace.tsx       # Geolocation P2P marketplace with escrow controls
│   └── SocialMeetHub.tsx         # Swipe Match cards, WebRTC Video Chat, and Rental Meet booking
└── static/
    └── styles.css                # TailwindCSS base styles
```

---

## 2. Core Configuration & Constants

- **TON Master Platform Wallet:** `EQBrs7NynkvI5km2Oom6abCZbBYqQzw5J8ATYwF8qR4Hursv`
- **USDK Jetton Mint Address:** `UQBEm8iT1jmQDf1X_rRbFzugFXJ6ITmRigoxdfqY8qe5CXQS`
- **USDK Peg & Supply:** `1:1 USD` | `10,000,000 USDK` total supply backed by fiat USD reserves across 5 Kenyan commercial banks.
- **Perpetuals Commission:** `10%` flat commission recorded on the permissioned USDK ledger.
- **Fixed-Time Binaries Payout:** `80%` payout on winning contracts.
- **USDK Staking Yield:** `30%` monthly return distributed from platform liquidity reserves.
