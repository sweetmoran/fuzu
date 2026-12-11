// Perpetuals (10% Commission) & Fixed-Time Binaries (80% Payout)
// ============================================================================
import { define } from "@/fresh_define.ts";
import { db } from "../../../utils/etl.ts";
import { positions, wallets, marketCandles } from "../../../db/schema.ts";
import { recordLedgerEntry } from "../../../utils/ledger.ts";
import { eq, desc, sql } from "drizzle-orm";
import { AuthState } from "../../_middleware.ts";

export const handler = define.handlers({
  async POST(ctx) { const req = ctx.req;
    try {
      const user = ctx.state.user!;
      const { symbol, type, side, amount, leverage = 1, expiryMinutes = 5 } = await req.json();

      if (!symbol || !type || !side || amount <= 0) {
        return new Response(JSON.stringify({ error: "Invalid order parameters" }), { status: 400 });
      }

      // 1. Fetch latest market candle price from TimescaleDB
      const [latestCandle] = await db
        .select()
        .from(marketCandles)
        .where(eq(marketCandles.symbol, symbol))
        .orderBy(desc(marketCandles.timestamp))
        .limit(1);

      const entryPrice = latestCandle ? latestCandle.close : 1.0;

      // 2. Verify user sub-account balance
      const [wallet] = await db.select().from(wallets).where(eq(wallets.userId, user.id));
      if (!wallet) {
        return new Response(JSON.stringify({ error: "Wallet not found" }), { status: 404 });
      }

      if (type === "PERP") {
        // Perpetuals: 10% commission charged upfront
        const commission = Number((amount * 0.10).toFixed(4));
        const totalRequired = amount + commission;

        if (wallet.perpMargin < totalRequired) {
          return new Response(
            JSON.stringify({ error: `Insufficient Perp Margin. Required: ${totalRequired} USDK` }),
            { status: 400 }
          );
        }

        // Deduct margin + 10% commission
        await db
          .update(wallets)
          .set({ perpMargin: sql`${wallets.perpMargin} - ${totalRequired}` })
          .where(eq(wallets.userId, user.id));

        const [pos] = await db
          .insert(positions)
          .values({
            userId: user.id,
            symbol,
            type: "PERP",
            side, // LONG or SHORT
            amount,
            leverage,
            entryPrice,
            commissionOrPayout: commission,
            isOpen: true,
          })
          .returning();

        // Record immutable transaction on USDK permissioned blockchain ledger
        await recordLedgerEntry({
          fromUserId: user.id,
          toUserId: 0, // Master USDK Liquidity Pool (UQBEm8iT1jmQDf1X_rRbFzugFXJ6ITmRigoxdfqY8qe5CXQS)
          amount: totalRequired,
          txType: "PERP_OPEN_10PCT_COMM",
          metadata: JSON.stringify({ positionId: pos.id, symbol, side, leverage, entryPrice, commission }),
        });

        return new Response(JSON.stringify({ position: pos, commission }), { status: 201 });
      }

      if (type === "BINARY") {
        // Fixed-Time Binaries: 80% fixed payout on win
        if (wallet.binaryBalance < amount) {
          return new Response(JSON.stringify({ error: "Insufficient Binary Account balance" }), { status: 400 });
        }

        const expectedPayout = Number((amount * 1.80).toFixed(4));
        const expiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000);

        await db
          .update(wallets)
          .set({ binaryBalance: sql`${wallets.binaryBalance} - ${amount}` })
          .where(eq(wallets.userId, user.id));

        const [pos] = await db
          .insert(positions)
          .values({
            userId: user.id,
            symbol,
            type: "BINARY",
            side, // CALL or PUT
            amount,
            leverage: 1,
            entryPrice,
            commissionOrPayout: expectedPayout,
            expiresAt,
            isOpen: true,
          })
          .returning();

        await recordLedgerEntry({
          fromUserId: user.id,
          toUserId: 0,
          amount,
          txType: "BINARY_OPEN_80PCT_PAYOUT",
          metadata: JSON.stringify({ positionId: pos.id, symbol, side, entryPrice, expiresAt }),
        });

        return new Response(JSON.stringify({ position: pos, expectedPayout }), { status: 201 });
      }

      return new Response(JSON.stringify({ error: "Unsupported trade type" }), { status: 400 });
    } catch (err) {
      return new Response(JSON.stringify({ error: (err as Error).message }), { status: 500 });
    }
  },
};

// ============================================================================



