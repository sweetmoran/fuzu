import { define } from "@/fresh_define.ts";
// ----------------------------------------------------------------------------
export const handler = define.handlers({
  async POST(req) {
    try {
      const rawBody = await req.text();
      const signatureHeader = req.headers.get("x-jenga-signature") || "";
      const jengaSecret = Deno.env.get("JENGA_WEBHOOK_SECRET")!;

      // Verify HMAC-SHA256 signature from Equity Bank Jenga API
      const encoder = new TextEncoder();
      const key = await crypto.subtle.importKey(
        "raw",
        encoder.encode(jengaSecret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"]
      );
      const signatureBytes = await crypto.subtle.sign("HMAC", key, encoder.encode(rawBody));
      const computedHex = Array.from(new Uint8Array(signatureBytes))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");

      if (computedHex !== signatureHeader.toLowerCase()) {
        return Response.json({ error: "Invalid Jenga HMAC-SHA256 signature" }, { status: 401 });
      }

      const payload = JSON.parse(rawBody);
      const {
        transactionReference,
        status,
        currency,
        amount,
        userId,
        kenyanReserveBankCode = "EQUITY_KE_RESERVE_01",
        usdKesRate = 129.5,
      } = payload;

      if (status !== "SUCCESS" && status !== "COMPLETED") {
        return Response.json({ received: true, status: "IGNORED_NON_SUCCESS" });
      }

      // Convert KES to USD if card/bank payment settled in KES; otherwise 1:1 USD
      const usdEquivalent = currency === "KES"
        ? Number((Number(amount) / Number(usdKesRate)).toFixed(4))
        : Number(Number(amount).toFixed(4));

      // Enforce 10,000,000 USDK circulating cap backed by 5 Kenyan commercial banks
      await verifyCirculatingReserveCap(usdEquivalent);

      await db
        .update(wallets)
        .set({
          usdkBalance: sql`${wallets.usdkBalance} + ${usdEquivalent}`,
        })
        .where(eq(wallets.userId, Number(userId)));

      const ledgerBlock = await commitLedgerBlock({
        fromUserId: null,
        toUserId: Number(userId),
        amount: usdEquivalent,
        txType: "MINT_USDK_JENGA_CARD",
        metadata: JSON.stringify({
          transactionReference,
          originalCurrency: currency,
          originalAmount: amount,
          kenyanReserveBankCode,
          maxSupplyCap: MAX_USDK_SUPPLY,
          usdkMintAddress: USDK_MINT_ADDRESS,
        }),
      });

      return Response.json({
        status: "MINTED",
        mintedUsdk: usdEquivalent,
        txHash: ledgerBlock.txHash,
      });
    } catch (err) {
      return Response.json({ error: (err as Error).message }, { status: 500 });
    }
  },
});


