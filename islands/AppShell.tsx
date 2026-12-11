// islands/AppShell.tsx
import { useState } from "preact/hooks";
import TradingTerminal from "./TradingTerminal.tsx";
import PortfolioLedgerPanel from "./PortfolioLedgerPanel.tsx";
import UserProfileMenu from "./UserProfileMenu.tsx";
import SocialMatchAndVideoIsland from "./SocialMatchAndVideoIsland.tsx";
import AdminLedgerAndReserveDashboard from "./AdminLedgerAndReserveDashboard.tsx";

interface AppShellProps {
  initialTab?: "trade" | "wallet" | "soko" | "chat" | "admin";
  candles: any[];
  user: any;
  wallet: any;
  positions: any[];
  ledger: any[];
}

export default function AppShell({
  initialTab = "trade",
  candles,
  user,
  wallet,
  positions,
  ledger,
}: AppShellProps) {
  // Default tab upon sign-in is 'trade'
  const [activeTab, setActiveTab] = useState<"trade" | "wallet" | "soko" | "chat" | "admin">(initialTab);
  const [walletSubTab, setWalletSubTab] = useState<"deposit" | "withdraw" | "stake" | "accounts">("deposit");
  const [showPortfolioDrawer, setShowPortfolioDrawer] = useState(false);

  // Deposit / Withdraw / Stake form state
  const [mpesaPhone, setMpesaPhone] = useState("254712345678");
  const [txAmount, setTxAmount] = useState(100);
  const [withdrawMethod, setWithdrawMethod] = useState<"MPESA" | "TON_WALLET" | "BANK">("MPESA");
  const [withdrawTarget, setWithdrawTarget] = useState("");
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const isPrivileged = user?.role === "manager" || user?.role === "admin";

  const triggerStkPush = async () => {
    setStatusBanner("Initiating Safaricom Daraja STK Push...");
    const res = await fetch("/api/wallet/daraja_stk_push", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: mpesaPhone, amountKes: txAmount * 130 }),
    });
    const data = await res.json();
    setStatusBanner(data.message || data.error || "STK Push sent to your phone.");
  };

  const submitStakeOrWithdraw = async (action: "STAKE" | "WITHDRAW") => {
    setStatusBanner(`Processing ${action}...`);
    const res = await fetch("/api/wallet/stake_usdk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        amountUsdk: txAmount,
        method: withdrawMethod,
        destination: withdrawTarget,
      }),
    });
    const data = await res.json();
    setStatusBanner(data.message || data.error || `${action} completed.`);
  };

  return (
    <div class="min-h-screen bg-[#07090c] text-gray-100 font-sans flex flex-col">
      {/* Top Navigation Bar */}
      <header class="flex flex-wrap items-center justify-between gap-4 px-6 py-3 bg-[#0f131a] border-b border-gray-800 sticky top-0 z-30">
        <div class="flex items-center gap-8">
          <div class="flex items-center gap-2">
            <span class="text-xl font-extrabold tracking-wider text-blue-500">HISAFX</span>
            <span class="text-[10px] px-1.5 py-0.5 rounded bg-blue-950 text-blue-300 border border-blue-800">
              TON • CEX
            </span>
          </div>

          <nav class="flex flex-wrap gap-1.5">
            {(["trade", "wallet", "soko", "chat"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                class={`px-4 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wide transition ${
                  activeTab === tab
                    ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20"
                    : "text-gray-400 hover:text-white hover:bg-gray-800/60"
                }`}
              >
                {tab}
              </button>
            ))}

            {isPrivileged && (
              <button
                onClick={() => setActiveTab("admin")}
                class={`px-4 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wide transition ${
                  activeTab === "admin"
                    ? "bg-amber-600 text-white shadow-lg shadow-amber-600/20"
                    : "text-amber-400 border border-amber-800/60 hover:bg-amber-950/40"
                }`}
              >
                Admin & Reserves
              </button>
            )}
          </nav>
        </div>

        {/* Right Controls: Portfolio Toggle & User Profile Menu */}
        <div class="flex items-center gap-3">
          {activeTab === "trade" && (
            <button
              onClick={() => setShowPortfolioDrawer(!showPortfolioDrawer)}
              class="px-3 py-1.5 rounded-lg bg-gray-900 border border-gray-700 hover:border-blue-500 text-xs font-semibold text-gray-200"
            >
              {showPortfolioDrawer ? "Hide Portfolio & Ledger" : "Portfolio & Ledger"}
            </button>
          )}
          <UserProfileMenu user={user} wallet={wallet} />
        </div>
      </header>

      {/* Global Notification Banner */}
      {statusBanner && (
        <div class="bg-blue-950/80 border-b border-blue-800 px-6 py-2 text-xs text-blue-200 flex justify-between items-center">
          <span>{statusBanner}</span>
          <button onClick={() => setStatusBanner(null)} class="text-blue-400 hover:text-white font-bold">
            ✕
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <main class="p-4 lg:p-6 max-w-[1440px] w-full mx-auto flex-1 space-y-6">
        {/* 1. TRADE TAB (Default upon sign-in) */}
        {activeTab === "trade" && (
          <div class="space-y-6">
            <TradingTerminal initialCandles={candles} />
            <PortfolioLedgerPanel
              wallet={wallet}
              positions={positions}
              ledger={ledger}
            />
          </div>
        )}

        {/* 2. WALLET TAB (Web3 TON Smart Contract Wallet + M-Pesa + Jenga) */}
        {activeTab === "wallet" && (
          <div class="bg-[#0f131a] p-6 rounded-xl border border-gray-800 space-y-6">
            <div class="flex flex-wrap items-center justify-between gap-4 border-b border-gray-800 pb-4">
              <div class="flex gap-2">
                {(["deposit", "withdraw", "stake", "accounts"] as const).map((sub) => (
                  <button
                    key={sub}
                    onClick={() => setWalletSubTab(sub)}
                    class={`px-4 py-1.5 rounded-lg text-xs font-bold uppercase ${
                      walletSubTab === sub ? "bg-blue-600 text-white" : "bg-gray-900 text-gray-400 hover:text-white"
                    }`}
                  >
                    {sub}
                  </button>
                ))}
              </div>
              <div class="text-xs text-gray-400">
                Available Spot Balance:{" "}
                <span class="text-emerald-400 font-bold text-sm">
                  {Number(wallet?.usdkBalance || 0).toFixed(2)} USDK
                </span>
              </div>
            </div>

            {walletSubTab === "deposit" && (
              <div class="grid md:grid-cols-3 gap-5">
                <div class="p-5 bg-gray-900/90 rounded-xl border border-gray-800 space-y-3">
                  <h3 class="font-bold text-emerald-400 text-sm">Safaricom M-Pesa (Daraja STK Push)</h3>
                  <p class="text-xs text-gray-400">Instant KES to 1:1 USD-pegged USDK minting.</p>
                  <input
                    type="text"
                    value={mpesaPhone}
                    onInput={(e) => setMpesaPhone((e.target as HTMLInputElement).value)}
                    placeholder="2547XXXXXXXX"
                    class="w-full bg-black border border-gray-700 p-2.5 rounded text-sm"
                  />
                  <input
                    type="number"
                    value={txAmount}
                    onInput={(e) => setTxAmount(Number((e.target as HTMLInputElement).value))}
                    placeholder="Amount in USDK"
                    class="w-full bg-black border border-gray-700 p-2.5 rounded text-sm"
                  />
                  <button
                    onClick={triggerStkPush}
                    class="w-full bg-emerald-600 hover:bg-emerald-500 py-2.5 rounded-lg text-xs font-bold uppercase"
                  >
                    Send M-Pesa STK Push
                  </button>
                </div>

                <div class="p-5 bg-gray-900/90 rounded-xl border border-gray-800 flex flex-col justify-between">
                  <div class="space-y-2">
                    <h3 class="font-bold text-rose-400 text-sm">Equity Bank Kenya (Jenga Card API)</h3>
                    <p class="text-xs text-gray-400">
                      Visa / Mastercard / Equity Direct backed by 5 Kenyan commercial bank reserve accounts.
                    </p>
                  </div>
                  <button
                    onClick={() => setStatusBanner("Redirecting to Equity Jenga Secure Checkout...")}
                    class="w-full bg-rose-600 hover:bg-rose-500 py-2.5 rounded-lg text-xs font-bold uppercase mt-6"
                  >
                    Deposit via Jenga Card API
                  </button>
                </div>

                <div class="p-5 bg-gray-900/90 rounded-xl border border-gray-800 space-y-2">
                  <h3 class="font-bold text-sky-400 text-sm">TON Gram & USDK Jetton Deposit</h3>
                  <p class="text-[11px] text-gray-400">Platform Master TON Gram Address:</p>
                  <div class="p-2 bg-black rounded border border-gray-800 text-[11px] font-mono text-sky-300 break-all">
                    EQBrs7NynkvI5km2Oom6abCZbBYqQzw5J8ATYwF8qR4Hursv
                  </div>
                  <p class="text-[11px] text-gray-400 pt-1">USDK Jetton Master Mint (10,000,000 Supply):</p>
                  <div class="p-2 bg-black rounded border border-gray-800 text-[11px] font-mono text-amber-300 break-all">
                    UQBEm8iT1jmQDf1X_rRbFzugFXJ6ITmRigoxdfqY8qe5CXQS
                  </div>
                </div>
              </div>
            )}

            {walletSubTab === "withdraw" && (
              <div class="max-w-lg bg-gray-900/90 p-5 rounded-xl border border-gray-800 space-y-4">
                <h3 class="font-bold text-sm">Withdraw USDK (1:1 USD Pegged)</h3>
                <div class="grid grid-cols-3 gap-2">
                  {(["MPESA", "TON_WALLET", "BANK"] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => setWithdrawMethod(m)}
                      class={`py-2 rounded text-xs font-bold border ${
                        withdrawMethod === m ? "bg-blue-600 border-blue-500" : "bg-black border-gray-800 text-gray-400"
                      }`}
                    >
                      {m.replace("_", " ")}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={withdrawTarget}
                  onInput={(e) => setWithdrawTarget((e.target as HTMLInputElement).value)}
                  placeholder={
                    withdrawMethod === "MPESA"
                      ? "Safaricom Number (2547...)"
                      : withdrawMethod === "TON_WALLET"
                      ? "Destination TON Address (EQ... / UQ...)"
                      : "Bank Account & Swift/Branch Code"
                  }
                  class="w-full bg-black border border-gray-700 p-2.5 rounded text-sm"
                />
                <input
                  type="number"
                  value={txAmount}
                  onInput={(e) => setTxAmount(Number((e.target as HTMLInputElement).value))}
                  class="w-full bg-black border border-gray-700 p-2.5 rounded text-sm"
                />
                <button
                  onClick={() => submitStakeOrWithdraw("WITHDRAW")}
                  class="w-full bg-blue-600 hover:bg-blue-500 py-2.5 rounded-lg text-xs font-bold uppercase"
                >
                  Confirm Withdrawal
                </button>
              </div>
            )}

            {walletSubTab === "stake" && (
              <div class="max-w-lg bg-gray-900/90 p-5 rounded-xl border border-gray-800 space-y-4">
                <div class="flex items-center justify-between">
                  <h3 class="font-bold text-base">Stake USDK Liquidity Pool</h3>
                  <span class="px-2.5 py-1 rounded bg-emerald-950 text-emerald-400 text-xs font-bold">
                    30% Monthly Yield
                  </span>
                </div>
                <p class="text-xs text-gray-400">
                  Provide liquidity to the HisaFX Perpetuals & Binary Central Market Order Book. Currently staked:{" "}
                  <strong class="text-white">{Number(wallet?.stakedUsdk || 0).toFixed(2)} USDK</strong>.
                </p>
                <input
                  type="number"
                  value={txAmount}
                  onInput={(e) => setTxAmount(Number((e.target as HTMLInputElement).value))}
                  class="w-full bg-black border border-gray-700 p-2.5 rounded text-sm"
                />
                <button
                  onClick={() => submitStakeOrWithdraw("STAKE")}
                  class="w-full bg-emerald-600 hover:bg-emerald-500 py-2.5 rounded-lg text-xs font-bold uppercase"
                >
                  Stake USDK Now
                </button>
              </div>
            )}

            {walletSubTab === "accounts" && (
              <div class="grid md:grid-cols-2 gap-4">
                <div class="p-4 bg-gray-900 rounded-xl border border-gray-800">
                  <span class="text-xs text-gray-400 uppercase">Smart Contract Master Reserve</span>
                  <p class="font-mono text-xs text-sky-400 break-all mt-1">
                    EQBrs7NynkvI5km2Oom6abCZbBYqQzw5J8ATYwF8qR4Hursv
                  </p>
                  <p class="text-xs text-gray-500 mt-2">
                    Total USDK Supply: 10,000,000 USDK • Backed 1:1 across 5 Kenyan Commercial Banks
                  </p>
                </div>
                <div class="p-4 bg-gray-900 rounded-xl border border-gray-800">
                  <span class="text-xs text-gray-400 uppercase">Connected User TON Account</span>
                  <p class="font-mono text-xs text-emerald-400 break-all mt-1">
                    {user?.tonAddress || "Not linked — open Profile Menu to connect TON wallet"}
                  </p>
                  <p class="text-xs text-gray-500 mt-2">
                    Sub-Accounts: Perp Margin ({Number(wallet?.perpMargin || 0).toFixed(2)} USDK) • Binaries (
                    {Number(wallet?.binaryBalance || 0).toFixed(2)} USDK)
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 3. SOKO P2P MARKETPLACE & ESCROW TAB */}
        {activeTab === "soko" && (
          <div class="bg-[#0f131a] p-6 rounded-xl border border-gray-800 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 class="text-lg font-bold">Soko Peer-to-Peer Escrow Marketplace</h2>
                <p class="text-xs text-gray-400">
                  Buy and sell items locally with PostGIS distance tracking and USDK smart-escrow protection.
                </p>
              </div>
              <span class="px-3 py-1 rounded-full bg-emerald-950 text-emerald-400 border border-emerald-800 text-xs font-semibold">
                Escrow Protected by USDK Ledger
              </span>
            </div>
            <PortfolioLedgerPanel wallet={wallet} positions={[]} ledger={ledger.slice(0, 8)} />
          </div>
        )}

        {/* 4. CHAT TAB (Match + WebRTC Video + Meet AirBnB/Rentals) */}
        {activeTab === "chat" && (
          <SocialMatchAndVideoIsland currentUserId={user?.id || 1} />
        )}

        {/* 5. ADMIN & MANAGER LEDGER AUDIT / RESERVE DASHBOARD */}
        {activeTab === "admin" && isPrivileged && (
          <AdminLedgerAndReserveDashboard userRole={(user?.role as "user" | "manager" | "admin") || "user"} />
        )}
      </main>
    </div>
  );
}
