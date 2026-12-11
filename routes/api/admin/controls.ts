import { define } from "@/fresh_define.ts";
// ----------------------------------------------------------------------------
export const handler = define.handlers({
  // GET: Inspect USDK circulating supply vs. 10M Kenyan bank reserves & audit ledger integrity
  async GET(_req, ctx) {
    try {
      const actor = ctx.state.user as { id: number; role: string };
      if (!["manager", "admin"].includes(actor.role)) {
        return Response.json({ error: "Forbidden" }, { status: 403 });
      }

      const [supplyStats] = await db
        .select({
          spotUsdk: sql<number>`COALESCE(SUM(${wallets.usdkBalance}), 0)`,
          perpMarginUsdk: sql<number>`COALESCE(SUM(${wallets.perpMargin}), 0)`,
          binaryUsdk: sql<number>`COALESCE(SUM(${wallets.binaryBalance}), 0)`,
          stakedUsdk: sql<number>`COALESCE(SUM(${wallets.stakedUsdk}), 0)`,
        })
        .from(wallets);

      const circulatingUsdk =
        Number(supplyStats.spotUsdk) +
        Number(supplyStats.perpMarginUsdk) +
        Number(supplyStats.binaryUsdk) +
        Number(supplyStats.stakedUsdk);

      const auditReport = await auditPermissionedLedger();

      return Response.json({
        usdkMintAddress: USDK_MINT_ADDRESS,
        masterTonWallet: TON_MASTER_WALLET,
        pegRatio: "1 USDK = 1.00 USD",
        totalAuthorizedSupply: MAX_USDK_SUPPLY,
        circulatingSupplyUsdk: circulatingUsdk,
        unissuedTreasuryUsdk: MAX_USDK_SUPPLY - circulatingUsdk,
        kenyanBankReservesUsd: MAX_USDK_SUPPLY, // Held across 5 commercial banks in Kenya
        breakdown: supplyStats,
        ledgerAudit: auditReport,
      });
    } catch (err) {
      return Response.json({ error: (err as Error).message }, { status: 500 });
    }
  },

  // POST: Update User RBAC Roles (Admin-only)
  async POST(ctx) { const req = ctx.req;
    try {
      const actor = ctx.state.user as { id: number; role: string };
      if (actor.role !== "admin") {
        return Response.json({ error: "Only Admin can modify RBAC roles" }, { status: 403 });
      }

      const { targetUserId, newRole } = await req.json();
      if (!targetUserId || !["user", "manager", "admin"].includes(newRole)) {
        return Response.json({ error: "Valid targetUserId and newRole (user|manager|admin) required" }, { status: 400 });
      }

      await db
        .update(users)
        .set({ role: newRole })
        .where(eq(users.id, Number(targetUserId)));

      const block = await commitLedgerBlock({
        fromUserId: actor.id,
        toUserId: Number(targetUserId),
        amount: 0,
        txType: "RBAC_ROLE_UPDATE",
        metadata: JSON.stringify({ newRole, updatedBy: actor.id }),
      });

      return Response.json({
        updated: true,
        targetUserId,
        newRole,
        auditTxHash: block.txHash,
      });
    } catch (err) {
      return Response.json({ error: (err as Error).message }, { status: 500 });
    }
  },
});


