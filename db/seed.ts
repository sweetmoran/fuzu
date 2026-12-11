// db/seed.ts
// Run locally in Windows PowerShell with:
// deno run -A --env-file=.env db/seed.ts

import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { sql } from "drizzle-orm";
import {
  users,
  wallets,
  marketCandles,
  sokoListings,
  rentals,
  usdkLedger,
} from "./schema.ts";

const databaseUrl = Deno.env.get("DATABASE_URL");
if (!databaseUrl) {
  console.error("ERROR: DATABASE_URL is missing in .env");
  Deno.exit(1);
}

const client = neon(databaseUrl);
const db = drizzle(client);

async function hashPassword(password: string): Promise<string> {
  const data = new TextEncoder().encode(password);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function seed() {
  console.log("Seeding HisaFX Neon Postgres (TimescaleDB + PostGIS)...");

  const defaultPass = await hashPassword("HisaFX@2026!");

  // 1. Seed Test Users (Admin, Manager, and Traders/Matches around Nairobi & Naivasha/Karagita)
  // PostGIS format: SRID=4326;POINT(longitude latitude)
  const seedUsers = [
    {
      email: "admin@hisafx.com",
      passwordHash: defaultPass,
      role: "admin" as const,
      tonAddress: "EQBrs7NynkvI5km2Oom6abCZbBYqQzw5J8ATYwF8qR4Hursv",
      age: 32,
      educationLevel: "Masters",
      build: "athletic",
      preferences: "Crypto, Algorithmic Trading, Travel",
      photos: ["https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=500"],
      location: sql`ST_GeogFromText('SRID=4326;POINT(36.8219 -1.2921)')`, // Nairobi CBD
    },
    {
      email: "manager@hisafx.com",
      passwordHash: defaultPass,
      role: "manager" as const,
      tonAddress: "UQBEm8iT1jmQDf1X_rRbFzugFXJ6ITmRigoxdfqY8qe5CXQS",
      age: 29,
      educationLevel: "Bachelors",
      build: "slim",
      preferences: "Forex, Fine Dining, Lake Naivasha",
      photos: ["https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=500"],
      location: sql`ST_GeogFromText('SRID=4326;POINT(36.4359 -0.7172)')`, // Naivasha / Karagita
    },
    {
      email: "amara@hisafx.com",
      passwordHash: defaultPass,
      role: "user" as const,
      tonAddress: "EQCD39VS5jcptHL8vMjEXrzGaRcCVYto7HUn4bpAOg8xqB2N",
      age: 26,
      educationLevel: "Bachelors",
      build: "thick",
      preferences: "Tech, Gold Trading, Weekend Getaways",
      photos: ["https://images.unsplash.com/photo-1531123897727-8f129e1688ce?w=500"],
      location: sql`ST_GeogFromText('SRID=4326;POINT(36.4410 -0.7250)')`, // Karagita, Naivasha
    },
    {
      email: "brian@hisafx.com",
      passwordHash: defaultPass,
      role: "user" as const,
      tonAddress: "EQBvW8Z5huBkMJYdnfAEM5JqTNkuWX3diqYENkWsIL0XggGG",
      age: 30,
      educationLevel: "Masters",
      build: "athletic",
      preferences: "NVDA Options, Hiking, Real Estate",
      photos: ["https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=500"],
      location: sql`ST_GeogFromText('SRID=4326;POINT(36.8172 -1.2864)')`, // Westlands, Nairobi
    },
  ];

  const insertedUsers = await db
    .insert(users)
    .values(seedUsers as any)
    .onConflictDoNothing()
    .returning();

  const allUsers = insertedUsers.length > 0 ? insertedUsers : await db.select().from(users);
  console.log(`Users ready: ${allUsers.length}`);

  // 2. Seed Wallets with USDK Balances, Perp Margin & Staked Liquidity
  for (const u of allUsers) {
    await db
      .insert(wallets)
      .values({
        userId: u.id,
        usdkBalance: u.role === "admin" ? 250000 : 5000,
        perpMargin: 1500,
        binaryBalance: 1000,
        stakedUsdk: u.role === "admin" ? 100000 : 2000,
      })
      .onConflictDoNothing();
  }
  console.log("USDK Wallets & Sub-accounts seeded.");

  // 3. Seed Initial TimescaleDB Candlesticks for NVDA, EUR/USD, BTC/USD, AUX/USD
  const now = Math.floor(Date.now() / 60000) * 60000;
  const symbols = [
    { symbol: "NVDA", base: 138.5 },
    { symbol: "EUR/USD", base: 1.0845 },
    { symbol: "BTC/USD", base: 96400.0 },
    { symbol: "AUX/USD", base: 2655.0 },
  ];

  const candleBatch: any[] = [];
  for (const item of symbols) {
    let price = item.base;
    for (let i = 60; i >= 0; i--) {
      const ts = new Date(now - i * 60000);
      const delta = (Math.random() - 0.48) * (item.base * 0.002);
      const open = Number(price.toFixed(4));
      const close = Number((price + delta).toFixed(4));
      const high = Number((Math.max(open, close) + Math.abs(delta) * 0.5).toFixed(4));
      const low = Number((Math.min(open, close) - Math.abs(delta) * 0.5).toFixed(4));
      const volume = Math.floor(1500 + Math.random() * 8500);
      price = close;

      candleBatch.push({
        symbol: item.symbol,
        timeframe: "1MIN",
        timestamp: ts,
        open,
        high,
        low,
        close,
        volume,
      });
    }
  }

  await db.insert(marketCandles).values(candleBatch).onConflictDoNothing();
  console.log(`Inserted ${candleBatch.length} TimescaleDB candlesticks.`);

  // 4. Seed Soko P2P Escrow Marketplace Listings
  const seller = allUsers[0];
  await db
    .insert(sokoListings)
    .values([
      {
        sellerId: seller.id,
        title: "MacBook Pro M3 Max 36GB RAM (Nairobi Meetup / Escrow)",
        priceUsdk: 2400,
        location: sql`ST_GeogFromText('SRID=4326;POINT(36.8219 -1.2921)')`,
        escrowStatus: "OPEN",
      },
      {
        sellerId: allUsers[1]?.id || seller.id,
        title: "Starlink Standard Kit Gen 3 — Karagita / Naivasha",
        priceUsdk: 420,
        location: sql`ST_GeogFromText('SRID=4326;POINT(36.4359 -0.7172)')`,
        escrowStatus: "OPEN",
      },
      {
        sellerId: allUsers[2]?.id || seller.id,
        title: "TON Cold Storage Hardware Signer + 500 USDK Voucher",
        priceUsdk: 180,
        location: sql`ST_GeogFromText('SRID=4326;POINT(36.4410 -0.7250)')`,
        escrowStatus: "OPEN",
      },
    ] as any)
    .onConflictDoNothing();
  console.log("Soko P2P Escrow listings seeded.");

  // 5. Seed Meet Tab Guest Rentals & AirBnB Properties
  await db
    .insert(rentals)
    .values([
      {
        hostId: seller.id,
        title: "Lakefront Glass Villa — Sanctuary Farm, Naivasha",
        nightlyRateUsdk: 145,
        location: sql`ST_GeogFromText('SRID=4326;POINT(36.4180 -0.7410)')`,
      },
      {
        hostId: allUsers[1]?.id || seller.id,
        title: "Skyline Penthouse Suite — Westlands, Nairobi",
        nightlyRateUsdk: 110,
        location: sql`ST_GeogFromText('SRID=4326;POINT(36.8065 -1.2676)')`,
      },
      {
        hostId: allUsers[2]?.id || seller.id,
        title: "Acacia Sunset Cottage — Moi South Lake Rd, Karagita",
        nightlyRateUsdk: 75,
        location: sql`ST_GeogFromText('SRID=4326;POINT(36.4385 -0.7285)')`,
      },
    ] as any)
    .onConflictDoNothing();
  console.log("Meet tab guest rentals & AirBnBs seeded.");

  // 6. Seed Genesis Permissioned USDK Blockchain Ledger Block
  await db
    .insert(usdkLedger)
    .values({
      txHash: "GENESIS_USDK_10000000_UQBEm8iT1jmQDf1X_rRbFzugFXJ6ITmRigoxdfqY8qe5CXQS",
      fromUserId: null,
      toUserId: seller.id,
      amount: 10000000,
      txType: "GENESIS_RESERVE_MINT",
      metadata: JSON.stringify({
        tonMasterWallet: "EQBrs7NynkvI5km2Oom6abCZbBYqQzw5J8ATYwF8qR4Hursv",
        usdkMintAddress: "UQBEm8iT1jmQDf1X_rRbFzugFXJ6ITmRigoxdfqY8qe5CXQS",
        backing: "1:1 USD across 5 Kenyan Commercial Banks",
      }),
    })
    .onConflictDoNothing();

  console.log("Genesis USDK ledger block committed. Seed complete!");
  console.log("Test Login -> Email: admin@hisafx.com | Password: HisaFX@2026!");
}

seed();
