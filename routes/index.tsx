import { define } from "@/fresh_define.ts";
import { db } from "@/utils/etl.ts";
import { users, wallets, marketCandles, positions, usdkLedger } from "@/db/schema.ts";
import { eq, desc, and } from "drizzle-orm";
import AppShell from "@/islands/AppShell.tsx";
import PortfolioLedgerPanel from "@/islands/PortfolioLedgerPanel.tsx";
import UserProfileMenu from "@/islands/UserProfileMenu.tsx";

export const handler = define.handlers({
  async GET(ctx) {
    const authUser = ctx.state.user as { id: number } | undefined;

    if (!authUser) {
      return new Response(null, {
        status: 302,
        headers: { Location: "/auth" },
      });
    }

    const [userRecord] = await db.select().from(users).where(eq(users.id, authUser.id));
    const [walletRecord] = await db.select().from(wallets).where(eq(wallets.userId, authUser.id));

    const rawCandles = await db
      .select()
      .from(marketCandles)
      .where(and(eq(marketCandles.symbol, "NVDA"), eq(marketCandles.timeframe, "1MIN")))
      .orderBy(desc(marketCandles.timestamp))
      .limit(120);

    const formattedCandles = rawCandles.reverse().map((c) => ({
      time: Math.floor(new Date(c.timestamp).getTime() / 1000),
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: c.volume,
    }));

    const userPositions = await db
      .select()
      .from(positions)
      .where(eq(positions.userId, authUser.id))
      .orderBy(desc(positions.createdAt))
      .limit(50);

    const rawLedger = await db
      .select()
      .from(usdkLedger)
      .orderBy(desc(usdkLedger.createdAt))
      .limit(25);

    const ledgerEntries = rawLedger.map((entry) => ({
      ...entry,
      createdAt: entry.createdAt ? new Date(entry.createdAt).toISOString() : new Date().toISOString(),
    }));

    const wallet = walletRecord || {
      usdkBalance: 0,
      perpMargin: 0,
      binaryBalance: 0,
      stakedUsdk: 0,
    };

    return ctx.render(
      <div class="min-h-screen bg-[#07090c] text-gray-100">
        <div class="bg-[#0b0e11] border-b border-gray-800 px-6 py-2 flex items-center justify-between">
          <div class="text-xs text-gray-400">
            Reserve Backing: <span class="text-emerald-400 font-semibold">10,000,000 USDK (1:1 USD)</span> • TON Jetton:{" "}
            <span class="font-mono text-gray-300">UQBEm8iT...CXQS</span>
          </div>
          <UserProfileMenu user={userRecord} wallet={wallet} />
        </div>

        <AppShell
          candles={formattedCandles}
          user={userRecord}
          wallet={wallet}
          positions={userPositions}
          ledger={ledgerEntries}
        />

        <section class="max-w-7xl mx-auto px-6 pb-12">
          <PortfolioLedgerPanel
            wallet={wallet}
            positions={userPositions}
            ledger={ledgerEntries}
          />
        </section>
      </div>
    );
  },
});


