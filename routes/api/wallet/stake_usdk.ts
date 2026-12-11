import { define } from "@/fresh_define.ts";
// ----------------------------------------------------------------------------
export const handler = define.handlers({
  async POST(ctx) { const req = ctx.req;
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



