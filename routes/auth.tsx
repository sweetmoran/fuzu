import type { PageProps } from "fresh";
import AuthFormIsland from "@/islands/AuthFormIsland.tsx";

export default function AuthPage(_props: PageProps) {
  return (
    <div class="min-h-screen bg-[#07090c] text-gray-100 flex flex-col justify-between font-sans">
      <header class="px-6 py-4 border-b border-gray-800/80 flex items-center justify-between bg-[#0b0e11]">
        <div class="flex items-center gap-3">
          <div class="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center font-black text-white">
            H
          </div>
          <span class="text-xl font-extrabold tracking-wider text-white">
            HISAFX
          </span>
          <span class="hidden sm:inline-block text-xs px-2 py-0.5 rounded bg-blue-950 text-blue-400 border border-blue-800">
            TON USDK CEX • SOKO • SOCIAL
          </span>
        </div>
        <div class="text-xs text-gray-400">
          1 USDK = 1.00 USD • 10,000,000 USDK Reserve Audited
        </div>
      </header>

      <main class="flex-1 flex items-center justify-center p-4">
        <div class="w-full max-w-4xl grid md:grid-cols-5 bg-[#0f131a] border border-gray-800 rounded-2xl overflow-hidden shadow-2xl">
          <div class="md:col-span-2 bg-gradient-to-br from-blue-950 via-[#0d1526] to-[#0b0e11] p-6 flex flex-col justify-between border-b md:border-b-0 md:border-r border-gray-800">
            <div>
              <h1 class="text-2xl font-bold text-white mb-2">
                Trade, Earn & Connect on HisaFX
              </h1>
              <p class="text-xs text-gray-300 leading-relaxed mb-6">
                Access institutional-grade perpetuals (10% fee), fixed-time binaries (80% payout), P2P Soko escrow, and PostGIS-matched social connections—all powered by the USDK TON Jetton.
              </p>

              <div class="space-y-3 text-xs">
                <div class="p-3 rounded-lg bg-black/40 border border-gray-800">
                  <div class="text-gray-400 mb-0.5">Master TON Gram Treasury</div>
                  <div class="font-mono text-[10px] text-sky-400 break-all">
                    EQBrs7NynkvI5km2Oom6abCZbBYqQzw5J8ATYwF8qR4Hursv
                  </div>
                </div>
                <div class="p-3 rounded-lg bg-black/40 border border-gray-800">
                  <div class="text-gray-400 mb-0.5">USDK Jetton Mint Address</div>
                  <div class="font-mono text-[10px] text-emerald-400 break-all">
                    UQBEm8iT1jmQDf1X_rRbFzugFXJ6ITmRigoxdfqY8qe5CXQS
                  </div>
                </div>
                <div class="p-3 rounded-lg bg-black/40 border border-gray-800">
                  <div class="text-gray-400 mb-0.5">Fiat Backing & Staking</div>
                  <div class="text-gray-200">
                    100% USD reserves across 5 Kenyan commercial banks • 30% monthly USDK staking yield
                  </div>
                </div>
              </div>
            </div>

            <div class="mt-6 pt-4 border-t border-gray-800/80 text-[11px] text-gray-400">
              Upon sign-in, you will land directly on the <span class="text-blue-400 font-semibold">Trade</span> terminal.
            </div>
          </div>

          <div class="md:col-span-3 p-6 sm:p-8">
            <AuthFormIsland />
          </div>
        </div>
      </main>

      <footer class="px-6 py-3 border-t border-gray-800/80 text-center text-xs text-gray-500">
        © {new Date().getFullYear()} HisaFX (hisafx.com) • Powered by Deno Deploy, Neon Postgres & TON
      </footer>
    </div>
  );
}
