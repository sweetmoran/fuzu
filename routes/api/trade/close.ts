import { define } from "@/fresh_define.ts";
// Settles Perpetual PnL or Binary Expiration against CEX Liquidity Pool
// ============================================================================
export const handler = define.handlers({
  async POST(ctx) { const req = ctx.req;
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
});


