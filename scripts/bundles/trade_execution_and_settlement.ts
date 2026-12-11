// ============================================================================
// FILE 1: routes/api/trade/execute.ts
// Perpetuals (10% Commission) & Fixed-Time Binaries (80% Payout)
// ============================================================================
import { Handlers } from "$fresh/server.ts";
import { db } from "../../../utils/etl.ts";
import { positions, wallets, marketCandles } from "../../../db/schema.ts";
import { recordLedgerEntry } from "../../../utils/ledger.ts";
import { eq, desc, sql } from "drizzle-orm";
import { AuthState } from "../../_middleware.ts";

export const executeHandler: Handlers<unknown, AuthState> = {
  async POST(req, ctx) {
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
// FILE 2: routes/api/trade/close.ts
// Settles Perpetual PnL or Binary Expiration against CEX Liquidity Pool
// ============================================================================
export const closeHandler: Handlers<unknown, AuthState> = {
  async POST(req, ctx) {
    try {
      const user = ctx.state.user!;
      const { positionId } = await req.json();

      const [pos] = await db.select().from(positions).where(eq(positions.id, positionId));
      if (!pos || !pos.isOpen || pos.userId !== user.id) {
        return new Response(JSON.stringify({ error: "Active position not found" }), { status: 404 });
      }

      // Fetch current close price from TimescaleDB
      const [latestCandle] = await db
        .select()
        .from(marketCandles)
        .where(eq(marketCandles.symbol, pos.symbol))
        .orderBy(desc(marketCandles.timestamp))
        .limit(1);

      const exitPrice = latestCandle ? latestCandle.close : pos.entryPrice;
      let realizedReturn = 0;
      let pnl = 0;

      if (pos.type === "PERP") {
        const priceDiffRatio = (exitPrice - pos.entryPrice) / pos.entryPrice;
        const direction = pos.side === "LONG" ? 1 : -1;
        pnl = Number((pos.amount * (pos.leverage || 1) * priceDiffRatio * direction).toFixed(4));
        realizedReturn = Math.max(0, pos.amount + pnl);

        await db
          .update(wallets)
          .set({ perpMargin: sql`${wallets.perpMargin} + ${realizedReturn}` })
          .where(eq(wallets.userId, user.id));
      } else {
        // BINARY settlement
        const isWin =
          (pos.side === "CALL" && exitPrice > pos.entryPrice) ||
          (pos.side === "PUT" && exitPrice < pos.entryPrice);

        realizedReturn = isWin ? pos.commissionOrPayout : 0; // 1.80x stake (80% profit)
        pnl = isWin ? pos.amount * 0.80 : -pos.amount;

        if (realizedReturn > 0) {
          await db
            .update(wallets)
            .set({ binaryBalance: sql`${wallets.binaryBalance} + ${realizedReturn}` })
            .where(eq(wallets.userId, user.id));
        }
      }

      await db
        .update(positions)
        .set({ isOpen: false, pnl })
        .where(eq(positions.id, pos.id));

      // Immutable ledger settlement record
      await recordLedgerEntry({
        fromUserId: 0, // Master Liquidity Pool
        toUserId: user.id,
        amount: realizedReturn,
        txType: `${pos.type}_SETTLEMENT`,
        metadata: JSON.stringify({ positionId: pos.id, exitPrice, pnl, realizedReturn }),
      });

      return new Response(
        JSON.stringify({ message: "Position closed", exitPrice, pnl, realizedReturn }),
        { status: 200 }
      );
    } catch (err) {
      return new Response(JSON.stringify({ error: (err as Error).message }), { status: 500 });
    }
  },
};
