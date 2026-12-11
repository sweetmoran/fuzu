// ============================================================================
// FILE: islands/PortfolioLedgerPanel.tsx
// Displays perp_account & binaries_account active trades, margin, equity,
// and immutable USDK permissioned ledger history
// ============================================================================
import { useState } from "preact/hooks";

interface PositionItem {
  id: number;
  symbol: string;
  type: "PERP" | "BINARY";
  side: string;
  amount: number;
  leverage: number;
  entryPrice: number;
  commissionOrPayout: number;
  isOpen: boolean;
  pnl: number;
}

interface LedgerItem {
  id: number;
  txHash: string;
  txType: string;
  amount: number;
  createdAt: string;
}

export default function PortfolioLedgerPanel({
  wallet,
  positions,
  ledger,
}: {
  wallet: { usdkBalance: number; perpMargin: number; binaryBalance: number; stakedUsdk: number };
  positions: PositionItem[];
  ledger: LedgerItem[];
}) {
  const [subTab, setSubTab] = useState<"active" | "history" | "ledger">("active");
  const [closingId, setClosingId] = useState<number | null>(null);

  const activePositions = positions.filter((p) => p.isOpen);
  const closedPositions = positions.filter((p) => !p.isOpen);

  const unrealizedPnl = activePositions.reduce((sum, p) => sum + (p.pnl || 0), 0);
  const totalEquity = wallet.perpMargin + wallet.binaryBalance + unrealizedPnl;

  const handleClosePosition = async (positionId: number) => {
    setClosingId(positionId);
    try {
      const res = await fetch("/api/trade/close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ positionId }),
      });
      if (res.ok) {
        window.location.reload();
      }
    } finally {
      setClosingId(null);
    }
  };

  return (
    <div class="bg-[#0f131a] border border-gray-800 rounded-xl p-5 mt-4 text-gray-100">
      {/* Top Account Summary Cards (perp_account & binaries_account) */}
      <div class="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <div class="bg-[#131722] p-4 rounded-lg border border-gray-800">
          <span class="text-xs text-gray-400 uppercase">Total CEX Equity</span>
          <p class="text-xl font-bold text-white mt-1">{totalEquity.toFixed(2)} USDK</p>
          <span class="text-xs text-emerald-400">1 USDK = $1.00 USD</span>
        </div>

        <div class="bg-[#131722] p-4 rounded-lg border border-indigo-900/60">
          <span class="text-xs text-indigo-400 uppercase font-semibold">Perp Account Margin</span>
          <p class="text-xl font-bold text-white mt-1">{wallet.perpMargin.toFixed(2)} USDK</p>
          <span class="text-xs text-gray-400">10% Commission Tier</span>
        </div>

        <div class="bg-[#131722] p-4 rounded-lg border border-emerald-900/60">
          <span class="text-xs text-emerald-400 uppercase font-semibold">Binaries Account</span>
          <p class="text-xl font-bold text-white mt-1">{wallet.binaryBalance.toFixed(2)} USDK</p>
          <span class="text-xs text-gray-400">80% Fixed Payout</span>
        </div>

        <div class="bg-[#131722] p-4 rounded-lg border border-gray-800">
          <span class="text-xs text-gray-400 uppercase">Unrealized PnL</span>
          <p class={`text-xl font-bold mt-1 ${unrealizedPnl >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
            {unrealizedPnl >= 0 ? "+" : ""}
            {unrealizedPnl.toFixed(2)} USDK
          </p>
          <span class="text-xs text-gray-400">{activePositions.length} Open Trades</span>
        </div>
      </div>

      {/* Portfolio Sub-Tabs */}
      <div class="flex gap-2 border-b border-gray-800 pb-3 mb-4">
        <button
          onClick={() => setSubTab("active")}
          class={`px-4 py-1.5 rounded text-xs font-bold ${
            subTab === "active" ? "bg-blue-600 text-white" : "bg-gray-900 text-gray-400"
          }`}
        >
          Active Positions ({activePositions.length})
        </button>
        <button
          onClick={() => setSubTab("history")}
          class={`px-4 py-1.5 rounded text-xs font-bold ${
            subTab === "history" ? "bg-blue-600 text-white" : "bg-gray-900 text-gray-400"
          }`}
        >
          Trade History ({closedPositions.length})
        </button>
        <button
          onClick={() => setSubTab("ledger")}
          class={`px-4 py-1.5 rounded text-xs font-bold ${
            subTab === "ledger" ? "bg-blue-600 text-white" : "bg-gray-900 text-gray-400"
          }`}
        >
          Permissioned USDK Ledger ({ledger.length})
        </button>
      </div>

      {/* Active Trades Table */}
      {subTab === "active" && (
        <div class="overflow-x-auto">
          <table class="w-full text-left text-xs">
            <thead class="text-gray-400 border-b border-gray-800">
              <tr>
                <th class="py-2">Asset</th>
                <th>Mode</th>
                <th>Side</th>
                <th>Size / Stake</th>
                <th>Entry Price</th>
                <th>Fee / Est. Payout</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-800">
              {activePositions.map((pos) => (
                <tr key={pos.id} class="hover:bg-gray-900/50">
                  <td class="py-3 font-bold">{pos.symbol}</td>
                  <td>
                    <span class="px-2 py-0.5 rounded bg-gray-800">{pos.type}</span>
                  </td>
                  <td class={pos.side === "LONG" || pos.side === "CALL" ? "text-emerald-400" : "text-rose-400"}>
                    {pos.side} {pos.type === "PERP" ? `(${pos.leverage}x)` : ""}
                  </td>
                  <td>{pos.amount.toFixed(2)} USDK</td>
                  <td>{pos.entryPrice}</td>
                  <td>{pos.commissionOrPayout.toFixed(2)} USDK</td>
                  <td>
                    <button
                      disabled={closingId === pos.id}
                      onClick={() => handleClosePosition(pos.id)}
                      class="px-3 py-1 bg-rose-600 hover:bg-rose-500 rounded font-bold text-white"
                    >
                      {closingId === pos.id ? "Settling..." : "Close & Settle"}
                    </button>
                  </td>
                </tr>
              ))}
              {activePositions.length === 0 && (
                <tr>
                  <td colSpan={7} class="py-6 text-center text-gray-500">
                    No active perpetual or binary trades.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Closed Trade History */}
      {subTab === "history" && (
        <div class="overflow-x-auto">
          <table class="w-full text-left text-xs">
            <thead class="text-gray-400 border-b border-gray-800">
              <tr>
                <th class="py-2">Asset</th>
                <th>Mode</th>
                <th>Side</th>
                <th>Stake</th>
                <th>Realized PnL</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-800">
              {closedPositions.map((pos) => (
                <tr key={pos.id}>
                  <td class="py-2.5 font-bold">{pos.symbol}</td>
                  <td>{pos.type}</td>
                  <td>{pos.side}</td>
                  <td>{pos.amount.toFixed(2)} USDK</td>
                  <td class={pos.pnl >= 0 ? "text-emerald-400 font-bold" : "text-rose-400 font-bold"}>
                    {pos.pnl >= 0 ? "+" : ""}
                    {pos.pnl.toFixed(2)} USDK
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Immutable USDK Blockchain Ledger */}
      {subTab === "ledger" && (
        <div class="overflow-x-auto">
          <table class="w-full text-left text-xs font-mono">
            <thead class="text-gray-400 border-b border-gray-800">
              <tr>
                <th class="py-2">SHA-256 Tx Hash</th>
                <th>Type</th>
                <th>Amount (USDK)</th>
                <th>Timestamp</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-800">
              {ledger.map((tx) => (
                <tr key={tx.id}>
                  <td class="py-2.5 text-sky-400">{tx.txHash.slice(0, 20)}...</td>
                  <td>{tx.txType}</td>
                  <td class="font-bold">{tx.amount.toFixed(4)} USDK</td>
                  <td class="text-gray-400">{new Date(tx.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
