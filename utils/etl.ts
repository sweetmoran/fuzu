import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { sql } from "drizzle-orm";
import { marketCandles } from "@/db/schema.ts";

const sqlClient = neon(Deno.env.get("DATABASE_URL")!);
export const db = drizzle(sqlClient);

const ASSETS = ["NVDA", "MSFT", "TSLA", "AAPL", "EURUSD", "BTCUSD"];

export async function runAlphaVantageETL(symbol: string) {
  const apiKey = Deno.env.get("ALPHAVANTAGE_API_KEY");
  if (!apiKey) return;

  const endpoint = new URL("https://alphavantage.co");
  endpoint.searchParams.set("function", "TIME_SERIES_INTRADAY");
  endpoint.searchParams.set("symbol", symbol);
  endpoint.searchParams.set("interval", "1min");
  endpoint.searchParams.set("apikey", apiKey);

  const res = await fetch(endpoint.toString());
  const data = await res.json();
  const timeSeries = data["Time Series (1min)"];

  if (!timeSeries) return;

  const records = Object.entries(timeSeries).map(([timeStr, values]: [string, any]) => ({
    symbol,
    timeframe: "1MIN",
    timestamp: new Date(timeStr),
    open: parseFloat(values["1. open"]),
    high: parseFloat(values["2. high"]),
    low: parseFloat(values["3. low"]),
    close: parseFloat(values["4. close"]),
    volume: parseFloat(values["5. volume"]),
  }));

  await db
    .insert(marketCandles)
    .values(records)
    .onConflictDoUpdate({
      target: [marketCandles.symbol, marketCandles.timestamp],
      set: {
        high: sql`excluded.high`,
        low: sql`excluded.low`,
        close: sql`excluded.close`,
        volume: sql`excluded.volume`,
      },
    });
}

const runAllETL = async () => {
  for (const symbol of ASSETS) {
    try {
      await runAlphaVantageETL(symbol);
    } catch (err) {
      console.error(`[ETL] Error fetching ${symbol}:`, err);
    }
  }
};

// Guard Deno.cron so Vite SSR dev mode works cleanly while Deno Deploy uses native Deno.cron
if (typeof Deno !== "undefined" && typeof Deno.cron === "function") {
  Deno.cron("Fetch AlphaVantage Intraday Data", "*/5 * * * *", runAllETL);
} else {
  setInterval(runAllETL, 5 * 60 * 1000);
}
