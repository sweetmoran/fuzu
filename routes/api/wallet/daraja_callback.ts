import { define } from "@/fresh_define.ts";
// ----------------------------------------------------------------------------
export const handler = define.handlers({
  async POST(req) {
    try {
      const url = new URL(req.url);
      const userId = Number(url.searchParams.get("userId"));
      const usdKesRate = Number(url.searchParams.get("rate") || "129.5");

      const body = await req.json();
      const stkCallback = body?.Body?.stkCallback;

      if (!stkCallback) {
        return Response.json({ ResultCode: 1, ResultDesc: "Invalid callback payload" }, { status: 400 });
      }

      if (stkCallback.ResultCode !== 0) {
        await commitLedgerBlock({
          fromUserId: null,
          toUserId: userId || null,
          amount: 0,
          txType: "DEPOSIT_FAILED_MPESA",
          metadata: JSON.stringify({
            checkoutRequestID: stkCallback.CheckoutRequestID,
            resultCode: stkCallback.ResultCode,
            resultDesc: stkCallback.ResultDesc,
          }),
        });
        return Response.json({ ResultCode: 0, ResultDesc: "Failure logged" });
      }

      // Extract M-Pesa receipt metadata items
      const items: Array<{ Name: string; Value: string | number }> = stkCallback.CallbackMetadata?.Item || [];
      const amountKes = Number(items.find((i) => i.Name === "Amount")?.Value || 0);
      const mpesaReceipt = String(items.find((i) => i.Name === "MpesaReceiptNumber")?.Value || "");
      const phone = String(items.find((i) => i.Name === "PhoneNumber")?.Value || "");

      const mintedUsdk = Number((amountKes / usdKesRate).toFixed(4));

      // Enforce 10,000,000 USDK circulating reserve cap
      await verifyCirculatingReserveCap(mintedUsdk);

      // Credit user wallet atomically
      await db
        .update(wallets)
        .set({
          usdkBalance: sql`${wallets.usdkBalance} + ${mintedUsdk}`,
        })
        .where(eq(wallets.userId, userId));

      // Commit immutable mint block to permissioned ledger
      const ledgerBlock = await commitLedgerBlock({
        fromUserId: null,
        toUserId: userId,
        amount: mintedUsdk,
        txType: "MINT_USDK_MPESA",
        metadata: JSON.stringify({
          mpesaReceipt,
          phone,
          amountKes,
          usdKesRate,
          peg: "1:1 USD",
          masterTonWallet: TON_MASTER_WALLET,
          usdkMintAddress: USDK_MINT_ADDRESS,
        }),
      });

      return Response.json({
        ResultCode: 0,
        ResultDesc: "Accepted",
        mintedUsdk,
        txHash: ledgerBlock.txHash,
      });
    } catch (err) {
      return Response.json({ ResultCode: 1, ResultDesc: (err as Error).message }, { status: 500 });
    }
  },
};

// ----------------------------------------------------------------------------



