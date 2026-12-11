// islands/UserProfileMenu.tsx
import { useState } from "preact/hooks";

interface UserProfileProps {
  user: {
    id: number;
    email: string;
    role: "user" | "manager" | "admin";
    tonAddress?: string | null;
    age?: number | null;
    educationLevel?: string | null;
    build?: string | null;
  };
  wallet: {
    usdkBalance: number;
    perpMargin: number;
    binaryBalance: number;
    stakedUsdk: number;
  };
}

export default function UserProfileMenu({ user, wallet }: UserProfileProps) {
  const [open, setOpen] = useState(false);
  const [tonAddr, setTonAddr] = useState(user.tonAddress || "");
  const [saving, setSaving] = useState(false);

  const totalEquity =
    (wallet?.usdkBalance || 0) +
    (wallet?.perpMargin || 0) +
    (wallet?.binaryBalance || 0) +
    (wallet?.stakedUsdk || 0);

  const handleSignOut = () => {
    document.cookie = "hisafx_token=; Path=/; Max-Age=0; SameSite=Lax";
    window.location.href = "/auth";
  };

  const handleSaveTonWallet = async () => {
    setSaving(true);
    await fetch("/api/social/match", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "LINK_TON", tonAddress: tonAddr }),
    });
    setSaving(false);
    setOpen(false);
  };

  return (
    <div class="relative">
      <button
        onClick={() => setOpen(!open)}
        class="flex items-center gap-3 bg-gray-900 hover:bg-gray-800 border border-gray-700 px-3 py-1.5 rounded-lg transition"
      >
        <div class="text-right hidden sm:block">
          <div class="text-xs font-bold text-emerald-400">{totalEquity.toFixed(2)} USDK</div>
          <div class="text-[11px] text-gray-400">{user.email}</div>
        </div>
        <span class="px-2 py-0.5 rounded bg-blue-950 text-blue-300 border border-blue-800 text-[10px] font-extrabold uppercase">
          {user.role}
        </span>
      </button>

      {open && (
        <div class="absolute right-0 mt-2 w-80 bg-[#12161f] border border-gray-700 rounded-xl shadow-2xl p-4 z-50 text-xs">
          <div class="border-b border-gray-800 pb-3 mb-3">
            <div class="font-bold text-sm text-white">{user.email}</div>
            <div class="text-gray-400 mt-0.5">
              Role: <span class="text-amber-400 uppercase font-semibold">{user.role}</span> • ID #{user.id}
            </div>
          </div>

          {/* Account Balances Breakdown */}
          <div class="space-y-1.5 bg-gray-900/80 p-3 rounded-lg mb-3 border border-gray-800">
            <div class="flex justify-between">
              <span class="text-gray-400">Spot USDK:</span>
              <span class="font-mono text-white">{wallet.usdkBalance.toFixed(2)} USDK</span>
            </div>
            <div class="flex justify-between">
              <span class="text-gray-400">Perp Margin:</span>
              <span class="font-mono text-indigo-400">{wallet.perpMargin.toFixed(2)} USDK</span>
            </div>
            <div class="flex justify-between">
              <span class="text-gray-400">Binaries Account:</span>
              <span class="font-mono text-emerald-400">{wallet.binaryBalance.toFixed(2)} USDK</span>
            </div>
            <div class="flex justify-between">
              <span class="text-gray-400">Staked (30%/mo):</span>
              <span class="font-mono text-amber-400">{wallet.stakedUsdk.toFixed(2)} USDK</span>
            </div>
          </div>

          {/* TON Smart Contract Wallet Link */}
          <div class="mb-3">
            <label class="block text-gray-400 mb-1">Personal TON / Gram Wallet</label>
            <div class="flex gap-1.5">
              <input
                type="text"
                value={tonAddr}
                onInput={(e) => setTonAddr((e.target as HTMLInputElement).value)}
                placeholder="EQB..."
                class="flex-1 bg-black border border-gray-700 rounded px-2 py-1.5 text-white font-mono text-[11px]"
              />
              <button
                onClick={handleSaveTonWallet}
                disabled={saving}
                class="bg-blue-600 hover:bg-blue-500 px-2.5 py-1.5 rounded font-semibold text-white"
              >
                {saving ? "..." : "Save"}
              </button>
            </div>
          </div>

          {/* Dating / Social Profile Summary */}
          <div class="text-gray-400 bg-gray-900/50 p-2 rounded mb-3">
            Profile: {user.age || "N/A"} yrs • {user.educationLevel || "Not set"} • {user.build || "Not set"}
          </div>

          <button
            onClick={handleSignOut}
            class="w-full bg-rose-600/20 hover:bg-rose-600 text-rose-400 hover:text-white border border-rose-700/50 py-2 rounded-lg font-bold transition"
          >
            Sign Out
          </button>
        </div>
      )}
    </div>
  );
}
