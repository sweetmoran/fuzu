// ============================================================================
// HISAFX PAYMENT GATEWAY & AUTOMATED USDK MINTING HANDLERS
// Modules:
//  1. routes/api/wallet/daraja_stk_push.ts
//  2. routes/api/wallet/daraja_callback.ts
//  3. routes/api/wallet/jenga_webhook.ts
// ============================================================================

import { Handlers } from "$fresh/server.ts";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { eq, sql } from "drizzle-orm";
import { wallets, usdkLedger } from "../../../db/schema.ts";
import { commitLedgerBlock, verifyCirculatingReserveCap } from "../../../utils/ledger_engine.ts";

const sqlClient = neon(Deno.env.get("DATABASE_URL")!);
const db = drizzle(sqlClient);

const TON_MASTER_WALLET = "EQBrs7NynkvI5km2Oom6abCZbBYqQzw5J8ATYwF8qR4Hursv";
const USDK_MINT_ADDRESS = "UQBEm8iT1jmQDf1X_rRbFzugFXJ6ITmRigoxdfqY8qe5CXQS";
const MAX_USDK_SUPPLY = 10_000_000; // 1:1 USD backed across 5 Kenyan commercial banks

// ----------------------------------------------------------------------------
// 1. SAFARICOM DARAJA API - STK PUSH INITIATION (routes/api/wallet/daraja_stk_push.ts)
// ----------------------------------------------------------------------------
export const darajaStkPushHandler: Handlers = {
  async POST(req, ctx) {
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
// 2. SAFARICOM DARAJA CALLBACK - AUTOMATED USDK MINTING (routes/api/wallet/daraja_callback.ts)
// ----------------------------------------------------------------------------
export const darajaCallbackHandler: Handlers = {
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
// 3. EQUITY BANK KENYA JENGA API WEBHOOK (routes/api/wallet/jenga_webhook.ts)
// ----------------------------------------------------------------------------
export const jengaWebhookHandler: Handlers = {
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
};
