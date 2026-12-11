// islands/HisaFXApp.tsx
import { useEffect, useRef, useState } from "preact/hooks";
import { createChart, ColorType, IChartApi } from "lightweight-charts";

export default function HisaFXApp({ initialCandles = [], user = { email: "trader@hisafx.com", role: "user" } }: any) {
  const [activeTab, setActiveTab] = useState<"trade" | "wallet" | "soko" | "chat">("trade");
  const [tradeSubTab, setTradeSubTab] = useState<"chart" | "portfolio">("chart");
  const [walletSubTab, setWalletSubTab] = useState<"deposit" | "withdraw" | "stake" | "accounts">("deposit");
  const [chatSubTab, setChatSubTab] = useState<"match" | "chat" | "meet">("match");

  // Chart & Trading States
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const [asset, setAsset] = useState("NVDA");
  const [timeframe, setTimeframe] = useState("1MIN");
  const [showSMA, setShowSMA] = useState(true);
  const [showTrendline, setShowTrendline] = useState(false);
  const [orderType, setOrderType] = useState<"PERP" | "BINARY">("PERP");
  const [amount, setAmount] = useState(100);
  const [leverage, setLeverage] = useState(10);
  const [binaryTime, setBinaryTime] = useState(5);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      chartContainerRef.current?.requestFullscreen();
    } else {
      document.exitFullscreen();
    }
  };

  useEffect(() => {
    if (activeTab !== "trade" || tradeSubTab !== "chart" || !chartContainerRef.current) return;

    const chart: IChartApi = createChart(chartContainerRef.current, {
      layout: { background: { type: ColorType.Solid, color: "#0b0e11" }, textColor: "#d1d4dc" },
      grid: { vertLines: { color: "#1e222d" }, horzLines: { color: "#1e222d" } },
      width: chartContainerRef.current.clientWidth,
      height: 500,
    });

    const candleSeries = chart.addCandlestickSeries({
      upColor: "#26a69a",
      downColor: "#ef5350",
      borderVisible: false,
      wickUpColor: "#26a69a",
      wickDownColor: "#ef5350",
      priceLineVisible: true,
    });

    const data = initialCandles.length
      ? initialCandles
      : [
          { time: 1733320000, open: 138.2, high: 140.5, low: 137.9, close: 139.8, volume: 1200 },
          { time: 1733320060, open: 139.8, high: 141.2, low: 139.0, close: 140.9, volume: 1850 },
          { time: 1733320120, open: 140.9, high: 142.0, low: 140.1, close: 141.7, volume: 2100 },
        ];

    candleSeries.setData(data);

    const volumeSeries = chart.addHistogramSeries({
      priceFormat: { type: "volume" },
      priceScaleId: "",
    });
    volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    volumeSeries.setData(
      data.map((c: any) => ({
        time: c.time,
        value: c.volume,
        color: c.close >= c.open ? "rgba(38,166,154,0.4)" : "rgba(239,83,80,0.4)",
      }))
    );

    if (showSMA && data.length >= 2) {
      const sma = chart.addLineSeries({ color: "#3b82f6", lineWidth: 2 });
      sma.setData(data.map((c: any) => ({ time: c.time, value: (c.open + c.close) / 2 })));
    }

    if (showTrendline && data.length >= 2) {
      const trend = chart.addLineSeries({ color: "#f59e0b", lineWidth: 2, lineStyle: 2 });
      trend.setData([
        { time: data[0].time, value: data[0].low },
        { time: data[data.length - 1].time, value: data[data.length - 1].high },
      ]);
    }

    const onResize = () => {
      if (chartContainerRef.current) chart.applyOptions({ width: chartContainerRef.current.clientWidth });
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      chart.remove();
    };
  }, [activeTab, tradeSubTab, showSMA, showTrendline, asset, timeframe]);

  return (
    <div class="min-h-screen bg-[#07090c] text-white font-sans">
      {/* Top SPA Header */}
      <header class="flex items-center justify-between px-6 py-3 bg-[#0f131a] border-b border-gray-800">
        <div class="flex items-center gap-6">
          <span class="text-xl font-black tracking-wider text-blue-500">HISAFX</span>
          <nav class="flex gap-2">
            {(["trade", "wallet", "soko", "chat"] as const).map((t) => (
              <button
                onClick={() => setActiveTab(t)}
                class={`px-4 py-1.5 rounded text-xs font-bold uppercase ${
                  activeTab === t ? "bg-blue-600 text-white" : "text-gray-400 hover:text-white"
                }`}
              >
                {t}
              </button>
            ))}
          </nav>
        </div>
        <div class="flex items-center gap-3 text-xs">
          <span class="px-2 py-0.5 bg-amber-500/20 text-amber-400 rounded uppercase font-bold">{user.role}</span>
          <span>{user.email}</span>
        </div>
      </header>

      <main class="max-w-7xl mx-auto p-6">
        {/* TRADE TAB */}
        {activeTab === "trade" && (
          <div>
            <div class="flex gap-2 mb-4">
              <button
                onClick={() => setTradeSubTab("chart")}
                class={`px-3 py-1 rounded text-xs font-semibold ${tradeSubTab === "chart" ? "bg-gray-700" : "bg-gray-900"}`}
              >
                Terminal & Chart
              </button>
              <button
                onClick={() => setTradeSubTab("portfolio")}
                class={`px-3 py-1 rounded text-xs font-semibold ${tradeSubTab === "portfolio" ? "bg-gray-700" : "bg-gray-900"}`}
              >
                Portfolio & Ledger
              </button>
            </div>

            {tradeSubTab === "chart" ? (
              <div class="flex flex-col lg:flex-row gap-4 bg-[#0b0e11] p-4 rounded-xl border border-gray-800">
                <div class="flex-1">
                  <div class="flex flex-wrap justify-between gap-2 pb-3 border-b border-gray-800">
                    <select
                      value={asset}
                      onChange={(e) => setAsset((e.target as HTMLSelectElement).value)}
                      class="bg-gray-900 border border-gray-700 px-3 py-1 rounded text-xs"
                    >
                      <optgroup label="Forex">
                        <option>EUR/USD</option><option>GBP/USD</option><option>AUD/USD</option><option>NZD/USD</option><option>USD/JPY</option>
                      </optgroup>
                      <optgroup label="Stocks">
                        <option>MSFT</option><option>TSLA</option><option>AAPL</option><option>SPCX</option><option>ANT</option><option>NVDA</option><option>B</option>
                      </optgroup>
                      <optgroup label="Commodities & Metals">
                        <option>WTI/USD</option><option>BRT/USD</option><option>AUX/USD</option><option>XAG/USD</option><option>COPPER</option>
                      </optgroup>
                      <optgroup label="Crypto">
                        <option>BTC/USD</option><option>ETH/USD</option>
                      </optgroup>
                    </select>

                    <div class="flex gap-1">
                      {["1MIN", "1DAY", "1WEEK", "1MONTH"].map((tf) => (
                        <button
                          onClick={() => setTimeframe(tf)}
                          class={`px-2 py-1 text-xs rounded ${timeframe === tf ? "bg-blue-600" : "bg-gray-900"}`}
                        >
                          {tf}
                        </button>
                      ))}
                    </div>

                    <div class="flex gap-2">
                      <button onClick={() => setShowSMA(!showSMA)} class="px-2 py-1 text-xs bg-gray-900 border border-gray-700 rounded">
                        SMA
                      </button>
                      <button onClick={() => setShowTrendline(!showTrendline)} class="px-2 py-1 text-xs bg-gray-900 border border-gray-700 rounded">
                        Trendline
                      </button>
                      <button onClick={toggleFullscreen} class="px-2.5 py-1 text-xs bg-gray-800 rounded" title="Fullscreen">
                        ⛶
                      </button>
                    </div>
                  </div>
                  <div ref={chartContainerRef} class="w-full mt-2" />
                </div>

                {/* Right Order Menu */}
                <div class="w-full lg:w-80 bg-[#131722] p-4 rounded-lg border border-gray-800">
                  <div class="grid grid-cols-2 gap-1 bg-gray-900 p-1 rounded mb-4">
                    <button onClick={() => setOrderType("PERP")} class={`py-1.5 text-xs font-bold rounded ${orderType === "PERP" ? "bg-indigo-600" : ""}`}>
                      PERPS (10% Comm)
                    </button>
                    <button onClick={() => setOrderType("BINARY")} class={`py-1.5 text-xs font-bold rounded ${orderType === "BINARY" ? "bg-emerald-600" : ""}`}>
                      BINARIES (80% Pay)
                    </button>
                  </div>

                  <label class="text-xs text-gray-400">{orderType === "PERP" ? "Lot Size (USDK)" : "Amount (USDK)"}</label>
                  <input type="number" value={amount} onInput={(e) => setAmount(Number((e.target as HTMLInputElement).value))} class="w-full bg-gray-900 border border-gray-700 p-2 rounded mb-3 text-sm" />

                  {orderType === "PERP" ? (
                    <div class="mb-4">
                      <label class="text-xs text-gray-400">Leverage: {leverage}x</label>
                      <input type="range" min="1" max="100" value={leverage} onInput={(e) => setLeverage(Number((e.target as HTMLInputElement).value))} class="w-full" />
                      <p class="text-xs text-amber-400 mt-1">10% Commission: {(amount * 0.1).toFixed(2)} USDK</p>
                    </div>
                  ) : (
                    <div class="mb-4">
                      <label class="text-xs text-gray-400">Expiry Time (Mins)</label>
                      <input type="number" value={binaryTime} onInput={(e) => setBinaryTime(Number((e.target as HTMLInputElement).value))} class="w-full bg-gray-900 border border-gray-700 p-2 rounded text-sm" />
                      <p class="text-xs text-emerald-400 mt-1">80% Payout: {(amount * 1.8).toFixed(2)} USDK</p>
                    </div>
                  )}

                  <div class="grid grid-cols-2 gap-2">
                    <button class="bg-emerald-600 py-2.5 rounded font-bold text-xs">{orderType === "PERP" ? "LONG" : "CALL"}</button>
                    <button class="bg-rose-600 py-2.5 rounded font-bold text-xs">{orderType === "PERP" ? "SHORT" : "PUT"}</button>
                  </div>
                </div>
              </div>
            ) : (
              <div class="bg-[#0f131a] p-6 rounded-xl border border-gray-800">
                <h3 class="font-bold mb-2">Perp & Binary Sub-Accounts + Immutable USDK Ledger</h3>
                <p class="text-xs text-gray-400">Displays active trades, margin, equity, and verified USDK ledger hashes.</p>
              </div>
            )}
          </div>
        )}

        {/* WALLET TAB */}
        {activeTab === "wallet" && (
          <div class="bg-[#0f131a] p-6 rounded-xl border border-gray-800">
            <div class="flex gap-2 mb-6">
              {(["deposit", "withdraw", "stake", "accounts"] as const).map((sub) => (
                <button onClick={() => setWalletSubTab(sub)} class={`px-4 py-1.5 rounded text-xs uppercase font-bold ${walletSubTab === sub ? "bg-blue-600" : "bg-gray-800"}`}>
                  {sub}
                </button>
              ))}
            </div>
            <p class="text-xs text-gray-400 mb-2">Master TON Gram Address: EQBrs7NynkvI5km2Oom6abCZbBYqQzw5J8ATYwF8qR4Hursv</p>
            <p class="text-xs text-gray-400">USDK Jetton Mint (1:1 USD | 10M Supply): UQBEm8iT1jmQDf1X_rRbFzugFXJ6ITmRigoxdfqY8qe5CXQS</p>
          </div>
        )}

        {/* SOKO TAB */}
        {activeTab === "soko" && (
          <div class="bg-[#0f131a] p-6 rounded-xl border border-gray-800">
            <h2 class="font-bold text-lg mb-2">Soko P2P Escrow Marketplace</h2>
            <p class="text-xs text-gray-400">PostGIS distance-sorted peer-to-peer listings secured by USDK smart escrow.</p>
          </div>
        )}

        {/* CHAT / DATING / MEET TAB */}
        {activeTab === "chat" && (
          <div class="bg-[#0f131a] p-6 rounded-xl border border-gray-800">
            <div class="flex gap-2 mb-6">
              {(["match", "chat", "meet"] as const).map((sub) => (
                <button onClick={() => setChatSubTab(sub)} class={`px-4 py-1.5 rounded text-xs uppercase font-bold ${chatSubTab === sub ? "bg-pink-600" : "bg-gray-800"}`}>
                  {sub}
                </button>
              ))}
            </div>
            <p class="text-xs text-gray-300">Active Sub-Tab: {chatSubTab.toUpperCase()} — PostGIS Distance Matching, WebRTC Video Calls & USDK Rental Meetups.</p>
          </div>
        )}
      </main>
    </div>
  );
}
