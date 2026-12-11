import { define } from "@/fresh_define.ts";
// ----------------------------------------------------------------------------
export const handler = define.handlers({
  async POST(ctx) { const req = ctx.req;
    try {
      const user = ctx.state.user as { id: number; email: string } | undefined;
      if (!user) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }

      const { phoneNumber, amountKes, usdKesRate = 129.5 } = await req.json();

      if (!phoneNumber || !amountKes || amountKes <= 0) {
        return Response.json({ error: "Valid phoneNumber (2547XXXXXXXX) and amountKes required" }, { status: 400 });
      }

      const estimatedUsdk = Number((amountKes / usdKesRate).toFixed(4));
      await verifyCirculatingReserveCap(estimatedUsdk);

      const consumerKey = Deno.env.get("DARAJA_CONSUMER_KEY")!;
      const consumerSecret = Deno.env.get("DARAJA_CONSUMER_SECRET")!;
      const shortcode = Deno.env.get("DARAJA_SHORTCODE") || "174379";
      const passkey = Deno.env.get("DARAJA_PASSKEY")!;
      const callbackUrl = Deno.env.get("DARAJA_CALLBACK_URL") || "https://hisafx.com/api/wallet/daraja_callback";
      const darajaBaseUrl = Deno.env.get("DARAJA_ENV") === "production"
        ? "https://api.safaricom.co.ke"
        : "https://sandbox.safaricom.co.ke";

      // Step 1: Obtain OAuth2 Bearer Token
      const authHeader = btoa(`${consumerKey}:${consumerSecret}`);
      const tokenRes = await fetch(`${darajaBaseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
        headers: { Authorization: `Basic ${authHeader}` },
      });
      if (!tokenRes.ok) {
        return Response.json({ error: "Failed to authenticate with Safaricom Daraja OAuth2" }, { status: 502 });
      }
      const { access_token } = await tokenRes.json();

      // Step 2: Format Timestamp (YYYYMMDDHHMMSS) and Base64 STK Password
      const now = new Date();
      const timestamp = now.getFullYear().toString() +
        String(now.getMonth() + 1).padStart(2, "0") +
        String(now.getDate()).padStart(2, "0") +
        String(now.getHours()).padStart(2, "0") +
        String(now.getMinutes()).padStart(2, "0") +
        String(now.getSeconds()).padStart(2, "0");

      const password = btoa(`${shortcode}${passkey}${timestamp}`);

      // Step 3: Trigger M-Pesa Express STK Push
      const stkPayload = {
        BusinessShortCode: shortcode,
        Password: password,
        Timestamp: timestamp,
        TransactionType: "CustomerPayBillOnline",
        Amount: Math.ceil(amountKes),
        PartyA: phoneNumber,
        PartyB: shortcode,
        PhoneNumber: phoneNumber,
        CallBackURL: `${callbackUrl}?userId=${user.id}&rate=${usdKesRate}`,
        AccountReference: `HISAFX-${user.id}`,
        TransactionDesc: "Mint USDK Stablecoin 1:1 USD",
      };

      const stkRes = await fetch(`${darajaBaseUrl}/mpesa/stkpush/v1/processrequest`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(stkPayload),
      });

      const stkData = await stkRes.json();
      if (!stkRes.ok || stkData.ResponseCode !== "0") {
        return Response.json({ error: "Daraja STK Push failed", details: stkData }, { status: 400 });
      }

      // Record pending deposit intent in immutable ledger
      await commitLedgerBlock({
        fromUserId: null,
        toUserId: user.id,
        amount: estimatedUsdk,
        txType: "DEPOSIT_PENDING_MPESA",
        metadata: JSON.stringify({
          checkoutRequestID: stkData.CheckoutRequestID,
          merchantRequestID: stkData.MerchantRequestID,
          phoneNumber,
          amountKes,
          usdKesRate,
          usdkMint: USDK_MINT_ADDRESS,
        }),
      });

      return Response.json({
        status: "STK_PUSH_SENT",
        checkoutRequestID: stkData.CheckoutRequestID,
        customerMessage: stkData.CustomerMessage,
        estimatedUsdk,
      });
    } catch (err) {
      return Response.json({ error: (err as Error).message }, { status: 500 });
    }
  },
};

// ----------------------------------------------------------------------------



