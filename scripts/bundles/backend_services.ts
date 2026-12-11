// utils/backend_services.ts
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { marketCandles, usdkLedger } from "../db/schema.ts";
import { desc, sql } from "drizzle-orm";

const sqlClient = neon(Deno.env.get("DATABASE_URL")!);
export const db = drizzle(sqlClient);

// 1. AlphaVantage ETL Pipeline (Composite PK Upsert)
const ASSETS = [
  "EUR/USD", "GBP/USD", "AUD/USD", "NZD/USD", "USD/JPY",
  "MSFT", "TSLA", "AAPL", "SPCX", "ANT", "NVDA", "B",
  "WTI/USD", "BRT/USD", "BTC/USD", "ETH/USD", "AUX/USD", "XAG/USD"
];

export async function runAlphaVantageETL(symbol: string) {
  const apiKey = Deno.env.get("ALPHAVANTAGE_API_KEY");
  const cleanSymbol = symbol.replace("/", "");
  const url = `https://www.alphavantage.co/query?function=TIME_SERIES_INTRADAY&symbol=${cleanSymbol}&interval=1min&apikey=${apiKey}`;

  const res = await fetch(url);
  const data = await res.json();
  const series = data["Time Series (1min)"];
  if (!series) return;

  const rows = Object.entries(series).map(([ts, val]: [string, any]) => ({
    symbol,
    timeframe: "1MIN",
    timestamp: new Date(ts),
    open: parseFloat(val["1. open"]),
    high: parseFloat(val["2. high"]),
    low: parseFloat(val["3. low"]),
    close: parseFloat(val["4. close"]),
    volume: parseFloat(val["5. volume"]),
  }));

  await db.insert(marketCandles).values(rows).onConflictDoUpdate({
    target: [marketCandles.symbol, marketCandles.timestamp],
    set: {
      high: sql`excluded.high`,
      low: sql`excluded.low`,
      close: sql`excluded.close`,
      volume: sql`excluded.volume`,
    },
  });
}

Deno.cron("AlphaVantage Intraday ETL", "*/5 * * * *", async () => {
  for (const asset of ASSETS) {
    await runAlphaVantageETL(asset);
  }
});

// 2. Permissioned In-App Blockchain Ledger (Immutable Hash Chain)
export async function recordLedgerTransaction(params: {
  fromUserId: number | null;
  toUserId: number | null;
  amount: number;
  txType: string;
  metadata?: string;
}) {
  const lastEntry = await db.select().from(usdkLedger).orderBy(desc(usdkLedger.id)).limit(1);
  const prevHash = lastEntry[0]?.txHash ?? "0000000000000000000000000000000000000000000000000000000000000000";
  const payload = JSON.stringify({ ...params, prevHash, timestamp: Date.now() });
  const hashBuffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  const txHash = Array.from(new Uint8Array(hashBuffer)).map((b) => b.toString(16).padStart(2, "0")).join("");

  await db.insert(usdkLedger).values({
    txHash,
    prevHash,
    fromUserId: params.fromUserId,
    toUserId: params.toUserId,
    amount: params.amount,
    txType: params.txType,
    metadata: params.metadata ?? "",
  });

  return txHash;
}

// 3. Safaricom Daraja STK Push Integration
export async function initiateDarajaSTKPush(phone254: string, amountKes: number, accountRef: string) {
  const key = Deno.env.get("DARAJA_CONSUMER_KEY")!;
  const secret = Deno.env.get("DARAJA_CONSUMER_SECRET")!;
  const shortcode = Deno.env.get("DARAJA_SHORTCODE")!;
  const passkey = Deno.env.get("DARAJA_PASSKEY")!;

  const auth = btoa(`${key}:${secret}`);
  const tokenRes = await fetch("https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials", {
    headers: { Authorization: `Basic ${auth}` },
  });
  const { access_token } = await tokenRes.json();

  const timestamp = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
  const password = btoa(`${shortcode}${passkey}${timestamp}`);

  const stkRes = await fetch("https://sandbox.safaricom.co.ke/mpesa/stkpush/v1/processrequest", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      BusinessShortCode: shortcode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: "CustomerPayBillOnline",
      Amount: Math.round(amountKes),
      PartyA: phone254,
      PartyB: shortcode,
      PhoneNumber: phone254,
      CallBackURL: "https://hisafx.com/api/wallet/daraja-callback",
      AccountReference: accountRef,
      TransactionDesc: "HisaFX USDK Deposit",
    }),
  });

  return await stkRes.json();
}
