import { neon } from "@neondatabase/serverless";

const sql = neon(Deno.env.get("DATABASE_URL")!);

console.log("Initializing PostGIS and HisaFX tables on Neon Postgres...");

await sql`CREATE EXTENSION IF NOT EXISTS postgis`;

await sql`
  DO $$ BEGIN
    CREATE TYPE role AS ENUM ('user', 'manager', 'admin');
  EXCEPTION WHEN duplicate_object THEN null; END $$;
`;

await sql`
  DO $$ BEGIN
    CREATE TYPE trade_type AS ENUM ('PERP', 'BINARY');
  EXCEPTION WHEN duplicate_object THEN null; END $$;
`;

await sql`
  DO $$ BEGIN
    CREATE TYPE side AS ENUM ('LONG', 'SHORT', 'CALL', 'PUT');
  EXCEPTION WHEN duplicate_object THEN null; END $$;
`;

await sql`
  CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role role NOT NULL DEFAULT 'user',
    ton_address TEXT,
    age INTEGER,
    education_level TEXT,
    build TEXT,
    preferences TEXT,
    photos TEXT[],
    location geography(Point, 4326),
    created_at TIMESTAMP DEFAULT NOW()
  )
`;

await sql`
  CREATE TABLE IF NOT EXISTS wallets (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    usdk_balance DOUBLE PRECISION NOT NULL DEFAULT 0,
    perp_margin DOUBLE PRECISION NOT NULL DEFAULT 0,
    binary_balance DOUBLE PRECISION NOT NULL DEFAULT 0,
    staked_usdk DOUBLE PRECISION NOT NULL DEFAULT 0
  )
`;

await sql`
  CREATE TABLE IF NOT EXISTS market_candles (
    symbol TEXT NOT NULL,
    timeframe TEXT NOT NULL,
    timestamp TIMESTAMPTZ NOT NULL,
    open DOUBLE PRECISION NOT NULL,
    high DOUBLE PRECISION NOT NULL,
    low DOUBLE PRECISION NOT NULL,
    close DOUBLE PRECISION NOT NULL,
    volume DOUBLE PRECISION NOT NULL,
    PRIMARY KEY (symbol, timestamp)
  )
`;

await sql`
  CREATE TABLE IF NOT EXISTS positions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    symbol TEXT NOT NULL,
    type trade_type NOT NULL,
    side side NOT NULL,
    amount DOUBLE PRECISION NOT NULL,
    leverage INTEGER DEFAULT 1,
    entry_price DOUBLE PRECISION NOT NULL,
    commission_or_payout DOUBLE PRECISION NOT NULL,
    expires_at TIMESTAMP,
    is_open BOOLEAN NOT NULL DEFAULT TRUE,
    pnl DOUBLE PRECISION DEFAULT 0,
    created_at TIMESTAMP DEFAULT NOW()
  )
`;

await sql`
  CREATE TABLE IF NOT EXISTS usdk_ledger (
    id SERIAL PRIMARY KEY,
    tx_hash TEXT NOT NULL UNIQUE,
    prev_hash TEXT NOT NULL DEFAULT 'GENESIS',
    from_user_id INTEGER,
    to_user_id INTEGER,
    amount DOUBLE PRECISION NOT NULL,
    tx_type TEXT NOT NULL,
    metadata TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  )
`;

await sql`
  CREATE TABLE IF NOT EXISTS soko_listings (
    id SERIAL PRIMARY KEY,
    seller_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    description TEXT,
    price_usdk DOUBLE PRECISION NOT NULL,
    location geography(Point, 4326),
    escrow_status TEXT DEFAULT 'OPEN',
    buyer_id INTEGER,
    created_at TIMESTAMP DEFAULT NOW()
  )
`;

await sql`
  CREATE TABLE IF NOT EXISTS rentals (
    id SERIAL PRIMARY KEY,
    host_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    city TEXT,
    nightly_rate_usdk DOUBLE PRECISION NOT NULL,
    location geography(Point, 4326),
    is_available BOOLEAN DEFAULT TRUE
  )
`;

await sql`
  CREATE TABLE IF NOT EXISTS matches (
    id SERIAL PRIMARY KEY,
    swiper_id INTEGER NOT NULL REFERENCES users(id),
    target_id INTEGER NOT NULL REFERENCES users(id),
    liked BOOLEAN NOT NULL,
    is_mutual BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT NOW()
  )
`;

console.log("All HisaFX tables created successfully!");
