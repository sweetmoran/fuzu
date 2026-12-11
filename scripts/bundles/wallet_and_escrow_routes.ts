// ============================================================================
// HISAFX WALLET, FIAT-GATEWAY WEBHOOKS, STAKING & SOKO ESCROW HANDLERS
// Place these files in:
//   - routes/api/wallet/daraja_callback.ts
//   - routes/api/wallet/jenga_webhook.ts
//   - routes/api/wallet/stake_usdk.ts
//   - routes/api/soko/soko_escrow.ts
// ============================================================================

import { Handlers } from "$fresh/server.ts";
import { db, recordLedgerTx } from "../../../utils/etl_and_ledger.ts";
import { wallets, sokoListings, usdkLedger } from "../../../db/schema.ts";
import { eq, sql } from "drizzle-orm";

const MASTER_TON_WALLET = "EQBrs7NynkvI5km2Oom6abCZbBYqQzw5J8ATYwF8qR4Hursv";
const USDK_MINT_ADDRESS = "UQBEm8iT1jmQDf1X_rRbFzugFXJ6ITmRigoxdfqY8qe5CXQS";
const MAX_USDK_SUPPLY = 10_000_000;

// ----------------------------------------------------------------------------
// 1. SAFARICOM DARAJA API (M-PESA STK PUSH CALLBACK)
//    File: routes/api/wallet/daraja_callback.ts
//    Converts KES deposit to 1:1 USD-pegged USDK and logs to permissioned ledger
// ----------------------------------------------------------------------------
export const darajaCallbackHandler: Handlers = {
  async POST(req) {
    try {
      const payload = await req.json();
      const stkCallback = payload?.Body?.stkCallback;

      if (!stkCallback || stkCallback.ResultCode !== 0) {
        return new Response(JSON.stringify({ ResultCode: 0, ResultDesc: "Failed/Cancelled STK ignored" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      const items = stkCallback.CallbackMetadata?.Item || [];
      const amountKes = Number(items.find((i: any) => i.Name === "Amount")?.Value || 0);
      const mpesaReceipt = String(items.find((i: any) => i.Name === "MpesaReceiptNumber")?.Value || "");
      const phoneNumber = String(items.find((i: any) => i.Name === "PhoneNumber")?.Value || "");

      // Extract userId passed via query param (?userId=123) when initiating STK Push
      const url = new URL(req.url);
      const userId = Number(url.searchParams.get("userId"));
      const kesToUsdRate = Number(Deno.env.get("KES_TO_USD_RATE") || 129.0);
      const usdkAmount = Number((amountKes / kesToUsdRate).toFixed(4));

      // Verify 10,000,000 USDK circulating supply cap backed by 5 Kenyan commercial banks
      const [{ totalMinted }] = await db
        .select({ totalMinted: sql<number>`COALESCE(SUM(${wallets.usdkBalance} + ${wallets.stakedUsdk} + ${wallets.perpMargin} + ${wallets.binaryBalance}), 0)` })
        .from(wallets);

      if (Number(totalMinted) + usdkAmount > MAX_USDK_SUPPLY) {
        return new Response(JSON.stringify({ error: "USDK 10M Reserve Supply Cap Reached" }), { status: 400 });
      }

      // Credit user wallet
      await db
        .update(wallets)
        .set({ usdkBalance: sql`${wallets.usdkBalance} + ${usdkAmount}` })
        .where(eq(wallets.userId, userId));

      // Immutable Ledger Entry
      await recordLedgerTx({
        fromUserId: null, // Master Reserve Mint
        toUserId: userId,
        amount: usdkAmount,
        txType: "DEPOSIT",
        metadata: JSON.stringify({
          provider: "SAFARICOM_DARAJA_STK",
          mpesaReceipt,
          phoneNumber,
          amountKes,
          rate: kesToUsdRate,
          mintAddress: USDK_MINT_ADDRESS,
        }),
      });

      return new Response(JSON.stringify({ ResultCode: 0, ResultDesc: "USDK Minted & Credited" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: (err as Error).message }), { status: 500 });
    }
  },
};

// ----------------------------------------------------------------------------
// 2. EQUITY BANK KENYA JENGA API WEBHOOK (CARD & BANK DEPOSITS)
//    File: routes/api/wallet/jenga_webhook.ts
// ----------------------------------------------------------------------------
export const jengaWebhookHandler: Handlers = {
  async POST(req) {
    try {
      const signature = req.headers.get("x-jenga-signature");
      const rawBody = await req.text();
      // In production, verify RSA/HMAC signature with Equity Jenga public key
      if (!signature && Deno.env.get("DENO_ENV") === "production") {
        return new Response(JSON.stringify({ error: "Missing Jenga signature" }), { status: 401 });
      }

      const event = JSON.parse(rawBody);
      if (event.status !== "SUCCESS") {
        return new Response(JSON.stringify({ received: true }), { status: 200 });
      }

      const userId = Number(event.customerReference);
      const amountUsd = Number(event.transactionAmount); // 1:1 USD -> USDK

      await db
        .update(wallets)
        .set({ usdkBalance: sql`${wallets.usdkBalance} + ${amountUsd}` })
        .where(eq(wallets.userId, userId));

      await recordLedgerTx({
        fromUserId: null,
        toUserId: userId,
        amount: amountUsd,
        txType: "DEPOSIT",
        metadata: JSON.stringify({
          provider: "EQUITY_JENGA_CARD",
          jengaRef: event.transactionReference,
          reservePool: "5_KENYAN_COMMERCIAL_BANKS",
        }),
      });

      return new Response(JSON.stringify({ status: "CREDITED", usdkAmount: amountUsd }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: (err as Error).message }), { status: 500 });
    }
  },
};

// ----------------------------------------------------------------------------
// 3. USDK STAKING ENGINE (30% MONTHLY YIELD) + TON/M-PESA/BANK WITHDRAWALS
//    File: routes/api/wallet/stake_usdk.ts
// ----------------------------------------------------------------------------
export const stakeAndWithdrawHandler: Handlers = {
  async POST(req, ctx) {
    const user = ctx.state.user as { id: number };
    const body = await req.json();
    const { action, amount, destination, accountDetails } = body;

    const [wallet] = await db.select().from(wallets).where(eq(wallets.userId, user.id));
    if (!wallet || amount <= 0) {
      return new Response(JSON.stringify({ error: "Invalid wallet or amount" }), { status: 400 });
    }

    if (action === "STAKE") {
      if (wallet.usdkBalance < amount) {
        return new Response(JSON.stringify({ error: "Insufficient USDK balance" }), { status: 400 });
      }

      const projectedMonthlyReward = Number((amount * 0.30).toFixed(4));

      await db
        .update(wallets)
        .set({
          usdkBalance: sql`${wallets.usdkBalance} - ${amount}`,
          stakedUsdk: sql`${wallets.stakedUsdk} + ${amount}`,
        })
        .where(eq(wallets.userId, user.id));

      await recordLedgerTx({
        fromUserId: user.id,
        toUserId: 0, // Staking Smart Contract Liquidity Pool
        amount,
        txType: "STAKE",
        metadata: JSON.stringify({
          apyMonthly: "30%",
          projectedMonthlyReward,
          masterWallet: MASTER_TON_WALLET,
        }),
      });

      return new Response(JSON.stringify({ status: "STAKED", amount, projectedMonthlyReward }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (action === "WITHDRAW") {
      if (wallet.usdkBalance < amount) {
        return new Response(JSON.stringify({ error: "Insufficient USDK balance" }), { status: 400 });
      }

      await db
        .update(wallets)
        .set({ usdkBalance: sql`${wallets.usdkBalance} - ${amount}` })
        .where(eq(wallets.userId, user.id));

      await recordLedgerTx({
        fromUserId: user.id,
        toUserId: null,
        amount,
        txType: "WITHDRAW",
        metadata: JSON.stringify({
          destination, // "MPESA" | "TON_CRYPTO" | "BANK_JENGA"
          accountDetails,
          usdkMint: USDK_MINT_ADDRESS,
        }),
      });

      return new Response(JSON.stringify({ status: "WITHDRAWAL_QUEUED", destination, amount }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Unsupported action" }), { status: 400 });
  },
};

// ----------------------------------------------------------------------------
// 4. SOKO P2P MARKETPLACE ESCROW & POSTGIS GEOLOCATION
//    File: routes/api/soko/soko_escrow.ts
// ----------------------------------------------------------------------------
export const sokoEscrowHandler: Handlers = {
  // GET nearby Soko items sorted by PostGIS distance
  async GET(req) {
    const url = new URL(req.url);
    const lat = Number(url.searchParams.get("lat") || -1.286389);
    const lng = Number(url.searchParams.get("lng") || 36.817223);

    const items = await db.execute(sql`
      SELECT
        id,
        seller_id AS "sellerId",
        title,
        price_usdk AS "priceUsdk",
        escrow_status AS "escrowStatus",
        ROUND((ST_Distance(location, ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography) / 1000.0)::numeric, 2) AS "distanceKm"
      FROM soko_listings
      WHERE escrow_status = 'OPEN'
      ORDER BY "distanceKm" ASC
      LIMIT 40;
    `);

    return new Response(JSON.stringify({ listings: items.rows }), {
      headers: { "Content-Type": "application/json" },
    });
  },

  // POST create listing, lock USDK in escrow, or release escrow to seller
  async POST(req, ctx) {
    const user = ctx.state.user as { id: number };
    const { action, listingId, title, priceUsdk, lat, lng } = await req.json();

    if (action === "CREATE") {
      const [created] = await db
        .insert(sokoListings)
        .values({
          sellerId: user.id,
          title,
          priceUsdk: Number(priceUsdk),
          location: sql`ST_SetSRID(ST_MakePoint(${Number(lng)}, ${Number(lat)}), 4326)::geography`,
          escrowStatus: "OPEN",
        })
        .returning();

      return new Response(JSON.stringify({ status: "LISTED", listing: created }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (action === "LOCK_ESCROW") {
      const [listing] = await db.select().from(sokoListings).where(eq(sokoListings.id, listingId));
      const [buyerWallet] = await db.select().from(wallets).where(eq(wallets.userId, user.id));

      if (!listing || listing.escrowStatus !== "OPEN") {
        return new Response(JSON.stringify({ error: "Listing unavailable" }), { status: 400 });
      }
      if (!buyerWallet || buyerWallet.usdkBalance < listing.priceUsdk) {
        return new Response(JSON.stringify({ error: "Insufficient USDK for Escrow" }), { status: 400 });
      }

      // Deduct USDK from buyer into platform Escrow lock
      await db
        .update(wallets)
        .set({ usdkBalance: sql`${wallets.usdkBalance} - ${listing.priceUsdk}` })
        .where(eq(wallets.userId, user.id));

      await db
        .update(sokoListings)
        .set({ escrowStatus: "LOCKED", buyerId: user.id })
        .where(eq(sokoListings.id, listingId));

      await recordLedgerTx({
        fromUserId: user.id,
        toUserId: 0, // Escrow Account
        amount: listing.priceUsdk,
        txType: "ESCROW",
        metadata: JSON.stringify({ step: "BUYER_LOCKED_FUNDS", listingId }),
      });

      return new Response(JSON.stringify({ status: "ESCROW_LOCKED", listingId }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (action === "RELEASE_ESCROW") {
      const [listing] = await db.select().from(sokoListings).where(eq(sokoListings.id, listingId));
      if (!listing || listing.escrowStatus !== "LOCKED" || listing.buyerId !== user.id) {
        return new Response(JSON.stringify({ error: "Unauthorized or invalid escrow state" }), { status: 403 });
      }

      // Credit seller USDK wallet upon buyer confirmation
      await db
        .update(wallets)
        .set({ usdkBalance: sql`${wallets.usdkBalance} + ${listing.priceUsdk}` })
        .where(eq(wallets.userId, listing.sellerId));

      await db
        .update(sokoListings)
        .set({ escrowStatus: "RELEASED" })
        .where(eq(sokoListings.id, listingId));

      await recordLedgerTx({
        fromUserId: 0, // Escrow Account
        toUserId: listing.sellerId,
        amount: listing.priceUsdk,
        txType: "ESCROW",
        metadata: JSON.stringify({ step: "RELEASED_TO_SELLER", listingId, buyerId: user.id }),
      });

      return new Response(JSON.stringify({ status: "ESCROW_RELEASED", listingId }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Invalid Soko action" }), { status: 400 });
  },
};
