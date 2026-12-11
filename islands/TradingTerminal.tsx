import { useEffect, useRef, useState } from "preact/hooks";
import { createChart, ColorType, type IChartApi, type ISeriesApi } from "lightweight-charts";

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

const ASSET_GROUPS: Record<string, string[]> = {
  "Currency Pairs": ["EUR/USD", "GBP/USD", "AUD/USD", "NZD/USD", "USD/JPY"],
  "Stocks": ["MSFT", "TSLA", "AAPL", "SPCX", "ANT", "NVDA", "B"],
  "Commodities": ["WTI/USD", "BRT/USD"],
  "Cryptocurrencies": ["BTC/USD", "ETH/USD"],
  "Metals & Indices": ["AUX/USD", "XAG/USD", "COPPER", "US500", "NAS100"],
};

export default function TradingTerminal({
  initialCandles = [],
  onOrderExecuted,
}: {
  initialCandles?: Candle[];
  onOrderExecuted?: () => void;
}) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);

  const [selectedAsset, setSelectedAsset] = useState("NVDA");
  const [timeframe, setTimeframe] = useState<"1MIN" | "1DAY" | "1WEEK" | "1MONTH">("1MIN");
  const [showSMA, setShowSMA] = useState(true);
  const [showTrendline, setShowTrendline] = useState(false);
  const [candles, setCandles] = useState<Candle[]>(initialCandles);

  const [tradeMode, setTradeMode] = useState<"PERP" | "BINARY">("PERP");
  const [amount, setAmount] = useState(100);
  const [leverage, setLeverage] = useState(10);
  const [expiryMinutes, setExpiryMinutes] = useState(5);
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const getActiveCandles = (): Candle[] => {
    if (candles && candles.length > 0) return candles;
    const now = Math.floor(Date.now() / 1000);
    let price = selectedAsset.includes("BTC") ? 94500 : selectedAsset.includes("EUR") ? 1.085 : 138.5;
    return Array.from({ length: 60 }, (_, i) => {
      const time = now - (60 - i) * 60;
      const delta = (Math.random() - 0.48) * (price * 0.004);
      const open = Number(price.toFixed(4));
      const close = Number((price + delta).toFixed(4));
      const high = Number((Math.max(open, close) + Math.abs(delta) * 0.6).toFixed(4));
      const low = Number((Math.min(open, close) - Math.abs(delta) * 0.6).toFixed(4));
      price = close;
      return { time, open, high, low, close, volume: Math.floor(1500 + Math.random() * 8500) };
    });
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      wrapperRef.current?.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  useEffect(() => {
    if (!chartContainerRef.current) return;
    const activeData = getActiveCandles();

    const chart = createChart(chartContainerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: "#0b0e11" },
        textColor: "#d1d4dc",
      },
      grid: {
        vertLines: { color: "#1e222d" },
        horzLines: { color: "#1e222d" },
      },
      crosshair: { mode: 1 },
      rightPriceScale: { borderColor: "#2B2B43" },
      timeScale: { borderColor: "#2B2B43", timeVisible: true, secondsVisible: false },
      width: chartContainerRef.current.clientWidth,
      height: 500,
    });
    chartRef.current = chart;

    const candleSeries = chart.addCandlestickSeries({
      upColor: "#26a69a",
      downColor: "#ef5350",
      borderVisible: false,
      wickUpColor: "#26a69a",
      wickDownColor: "#ef5350",
      priceLineVisible: true,
      lastValueVisible: true,
    });
    candleSeries.setData(activeData as any);
    candleSeriesRef.current = candleSeries;

    const volumeSeries = chart.addHistogramSeries({
      color: "#26a69a",
      priceFormat: { type: "volume" },
      priceScaleId: "",
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    });
    volumeSeries.setData(
      activeData.map((c) => ({
        time: c.time as any,
        value: c.volume,
        color: c.close >= c.open ? "rgba(38, 166, 154, 0.45)" : "rgba(239, 83, 80, 0.45)",
      }))
    );

    if (showSMA && activeData.length >= 7) {
      const smaSeries = chart.addLineSeries({
        color: "#3b82f6",
        lineWidth: 2,
        title: "SMA 7",
      });
      const smaData = activeData.slice(6).map((_, idx) => {
        const slice = activeData.slice(idx, idx + 7);
        const avg = slice.reduce((sum, item) => sum + item.close, 0) / 7;
        return { time: activeData[idx + 6].time as any, value: Number(avg.toFixed(4)) };
      });
      smaSeries.setData(smaData);
    }

    if (showTrendline && activeData.length >= 10) {
      const trendSeries = chart.addLineSeries({
        color: "#f59e0b",
        lineWidth: 2,
        lineStyle: 2,
        title: "Trendline",
      });
      const first = activeData[0];
      const last = activeData[activeData.length - 1];
      trendSeries.setData([
        { time: first.time as any, value: first.low },
        { time: last.time as any, value: last.close },
      ]);
    }

    const handleResize = () => {
      if (chartContainerRef.current) {
        chart.applyOptions({ width: chartContainerRef.current.clientWidth });
      }
    };
    window.addEventListener("resize", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
      chart.remove();
    };
  }, [candles, selectedAsset, timeframe, showSMA, showTrendline]);

  const executeOrder = async (side: "LONG" | "SHORT" | "CALL" | "PUT") => {
    setSubmitting(true);
    setStatusMsg(null);
    const activeData = getActiveCandles();
    const currentPrice = activeData[activeData.length - 1]?.close || 100;

    try {
      const res = await fetch("/api/trade/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: selectedAsset,
          type: tradeMode,
          side,
          amount,
          leverage: tradeMode === "PERP" ? leverage : 1,
          entryPrice: currentPrice,
          expiryMinutes: tradeMode === "BINARY" ? expiryMinutes : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg(`Error: ${data.error || "Order rejected"}`);
      } else {
        setStatusMsg(
          `${tradeMode} ${side} opened @ ${currentPrice} (${
            tradeMode === "PERP"
              ? `10% Comm: ${(amount * 0.1).toFixed(2)} USDK`
              : `80% Payout: ${(amount * 1.8).toFixed(2)} USDK`
          })`
        );
        onOrderExecuted?.();
      }
    } catch {
      setStatusMsg("Network error executing order.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      ref={wrapperRef}
      class="flex flex-col lg:flex-row gap-4 bg-[#0b0e11] text-gray-100 p-4 rounded-xl border border-gray-800"
    >
      <div class="flex-1 flex flex-col min-w-0">
        <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gray-800">
          <div class="flex items-center gap-2">
            <span class="text-xs uppercase tracking-wider text-gray-400 font-semibold">Asset:</span>
            <select
              value={selectedAsset}
              onChange={(e) => {
                setSelectedAsset((e.target as HTMLSelectElement).value);
                setCandles([]);
              }}
              class="bg-[#131722] border border-gray-700 px-3 py-1.5 rounded-lg text-sm font-bold text-white"
            >
              {Object.entries(ASSET_GROUPS).map(([group, symbols]) => (
                <optgroup key={group} label={group}>
                  {symbols.map((sym) => (
                    <option key={sym} value={sym}>
                      {sym}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          <div class="flex items-center gap-1 bg-[#131722] p-1 rounded-lg border border-gray-800">
            {(["1MIN", "1DAY", "1WEEK", "1MONTH"] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                class={`px-2.5 py-1 text-xs font-semibold rounded transition ${
                  timeframe === tf ? "bg-blue-600 text-white" : "text-gray-400 hover:text-white"
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          <div class="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSMA(!showSMA)}
              class={`px-2.5 py-1 text-xs rounded-lg border font-medium ${
                showSMA ? "border-blue-500 bg-blue-500/10 text-blue-400" : "border-gray-700 text-gray-400"
              }`}
            >
              SMA
            </button>
            <button
              type="button"
              onClick={() => setShowTrendline(!showTrendline)}
              class={`px-2.5 py-1 text-xs rounded-lg border font-medium ${
                showTrendline ? "border-amber-500 bg-amber-500/10 text-amber-400" : "border-gray-700 text-gray-400"
              }`}
            >
              Trendlines
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              title="Toggle Fullscreen Chart"
              class="px-2.5 py-1 bg-[#131722] hover:bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-200"
            >
              ⤢
            </button>
          </div>
        </div>

        <div ref={chartContainerRef} class="w-full mt-2 rounded overflow-hidden" />
      </div>

      <div class="w-full lg:w-80 bg-[#131722] p-4 rounded-xl border border-gray-800 flex flex-col justify-between">
        <div>
          <div class="grid grid-cols-2 gap-1 bg-[#0b0e11] p-1 rounded-lg mb-4 border border-gray-800">
            <button
              type="button"
              onClick={() => setTradeMode("PERP")}
              class={`py-2 text-xs font-bold rounded-md transition ${
                tradeMode === "PERP" ? "bg-indigo-600 text-white" : "text-gray-400 hover:text-white"
              }`}
            >
              PERPS (10% Fee)
            </button>
            <button
              type="button"
              onClick={() => setTradeMode("BINARY")}
              class={`py-2 text-xs font-bold rounded-md transition ${
                tradeMode === "BINARY" ? "bg-emerald-600 text-white" : "text-gray-400 hover:text-white"
              }`}
            >
              BINARIES (80%)
            </button>
          </div>

          <label class="block text-xs text-gray-400 mb-1">
            {tradeMode === "PERP" ? "Lot Size (USDK)" : "Stake Amount (USDK)"}
          </label>
          <input
            type="number"
            min="1"
            value={amount}
            onInput={(e) => setAmount(Number((e.target as HTMLInputElement).value))}
            class="w-full bg-[#0b0e11] border border-gray-700 rounded-lg px-3 py-2 mb-4 text-sm text-white"
          />

          {tradeMode === "PERP" ? (
            <div class="mb-4">
              <div class="flex justify-between text-xs text-gray-400 mb-1">
                <span>Leverage</span>
                <span class="text-indigo-400 font-bold">{leverage}x</span>
              </div>
              <input
                type="range"
                min="1"
                max="100"
                value={leverage}
                onInput={(e) => setLeverage(Number((e.target as HTMLInputElement).value))}
                class="w-full accent-indigo-500"
              />
              <div class="mt-3 p-2.5 rounded-lg bg-[#0b0e11] border border-gray-800 text-xs space-y-1">
                <div class="flex justify-between">
                  <span class="text-gray-400">Position Exposure:</span>
                  <span class="font-semibold">{(amount * leverage).toLocaleString()} USDK</span>
                </div>
                <div class="flex justify-between text-amber-400">
                  <span>Commission (10%):</span>
                  <span class="font-semibold">{(amount * 0.1).toFixed(2)} USDK</span>
                </div>
              </div>
            </div>
          ) : (
            <div class="mb-4">
              <label class="block text-xs text-gray-400 mb-1">Fixed Expiration Time</label>
              <select
                value={expiryMinutes}
                onChange={(e) => setExpiryMinutes(Number((e.target as HTMLSelectElement).value))}
                class="w-full bg-[#0b0e11] border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
              >
                <option value={1}>1 Minute</option>
                <option value={5}>5 Minutes</option>
                <option value={15}>15 Minutes</option>
                <option value={60}>1 Hour</option>
              </select>
              <div class="mt-3 p-2.5 rounded-lg bg-[#0b0e11] border border-gray-800 text-xs space-y-1">
                <div class="flex justify-between text-emerald-400">
                  <span>Fixed Payout (80%):</span>
                  <span class="font-bold">+{(amount * 0.8).toFixed(2)} USDK</span>
                </div>
                <div class="flex justify-between text-gray-300">
                  <span>Total Return:</span>
                  <span class="font-semibold">{(amount * 1.8).toFixed(2)} USDK</span>
                </div>
              </div>
            </div>
          )}

          {statusMsg && (
            <div class="mb-3 p-2 rounded bg-blue-950/60 border border-blue-700 text-xs text-blue-200">
              {statusMsg}
            </div>
          )}
        </div>

        {tradeMode === "PERP" ? (
          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => executeOrder("LONG")}
              class="bg-emerald-600 hover:bg-emerald-500 py-3 rounded-lg font-bold text-sm transition"
            >
              BUY / LONG
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => executeOrder("SHORT")}
              class="bg-rose-600 hover:bg-rose-500 py-3 rounded-lg font-bold text-sm transition"
            >
              SELL / SHORT
            </button>
          </div>
        ) : (
          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => executeOrder("CALL")}
              class="bg-emerald-600 hover:bg-emerald-500 py-3 rounded-lg font-bold text-sm transition"
            >
              HIGHER (CALL)
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => executeOrder("PUT")}
              class="bg-rose-600 hover:bg-rose-500 py-3 rounded-lg font-bold text-sm transition"
            >
              LOWER (PUT)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
