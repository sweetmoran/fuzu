// islands/AdminLedgerAndReserveDashboard.tsx
import { useEffect, useState } from "preact/hooks";

interface LedgerEntry {
  id: number;
  txHash: string;
  prevHash?: string;
  fromUserId: number | null;
  toUserId: number | null;
  amount: number;
  txType: string;
  metadata: string | null;
  createdAt: string;
}

interface AuditSummary {
  isValidChain: boolean;
  totalBlocksChecked: number;
  brokenAtBlockId: number | null;
  totalCirculatingUsdk: number;
  maxAuthorizedSupply: number;
  reserveRatioPercent: number;
  tonMasterWallet: string;
  usdkMintAddress: string;
  kenyanReserveBanks: string[];
}

export default function AdminLedgerAndReserveDashboard({
  userRole,
}: {
  userRole: "user" | "manager" | "admin";
}) {
  const [audit, setAudit] = useState<AuditSummary | null>(null);
  const [recentBlocks, setRecentBlocks] = useState<LedgerEntry[]>([]);
  const [loading, setLoading] = useState(false);

  // RBAC Role Management State (Admin Only)
  const [targetUserId, setTargetUserId] = useState("");
  const [newRole, setNewRole] = useState<"user" | "manager" | "admin">("manager");
  const [actionFeedback, setActionFeedback] = useState("");

  const fetchAuditReport = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/controls");
      const data = await res.json();
      if (res.ok) {
        setAudit(data.audit);
        setRecentBlocks(data.recentLedger || []);
      } else {
        setActionFeedback(data.error || "Unauthorized access to Admin controls.");
      }
    } catch (err) {
      setActionFeedback("Failed to connect to Admin ledger endpoint.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (userRole === "admin" || userRole === "manager") {
      fetchAuditReport();
    }
  }, [userRole]);

  const updateUserRole = async () => {
    if (!targetUserId) return;
    setActionFeedback("Updating RBAC role...");
    try {
      const res = await fetch("/api/admin/controls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_ROLE",
          targetUserId: Number(targetUserId),
          role: newRole,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setActionFeedback(
          `Success: User #${targetUserId} promoted/updated to ${newRole.toUpperCase()}.`
        );
      } else {
        setActionFeedback(`Error: ${data.error}`);
      }
    } catch (err) {
      setActionFeedback("Network error updating user role.");
    }
  };

  if (userRole === "user") {
    return (
      <div class="bg-[#0f131a] p-6 rounded-xl border border-rose-900/50 text-center">
        <p class="text-sm font-bold text-rose-400">
          Access Restricted: Manager or Admin Role Required
        </p>
        <p class="text-xs text-gray-400 mt-1">
          Only authorized HisaFX treasury managers and administrators can inspect the
          permissioned USDK reserve ledger.
        </p>
      </div>
    );
  }

  const supplyPercent = audit
    ? Math.min(100, (audit.totalCirculatingUsdk / audit.maxAuthorizedSupply) * 100)
    : 0;

  return (
    <div class="bg-[#0f131a] text-gray-100 rounded-xl border border-gray-800 p-6 space-y-6">
      {/* Header & Manual Re-Audit Trigger */}
      <div class="flex flex-wrap items-center justify-between gap-4 border-b border-gray-800 pb-4">
        <div>
          <div class="flex items-center gap-2">
            <h2 class="text-lg font-extrabold tracking-wide text-white">
              HisaFX Treasury & Permissioned USDK Ledger Audit
            </h2>
            <span class="px-2 py-0.5 text-[11px] font-bold uppercase rounded bg-amber-500/20 text-amber-400 border border-amber-500/40">
              {userRole}
            </span>
          </div>
          <p class="text-xs text-gray-400 mt-1">
            Real-time cryptographic verification of 1:1 USD fiat reserves across 5
            Kenyan commercial banks & TON Jetton liquidity
          </p>
        </div>

        <button
          onClick={fetchAuditReport}
          disabled={loading}
          class="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-lg text-xs font-bold transition"
        >
          {loading ? "Verifying SHA-256 Chain..." : "Run Cryptographic Chain Audit"}
        </button>
      </div>

      {actionFeedback && (
        <div class="p-3 rounded-lg bg-gray-900 border border-gray-700 text-xs text-amber-300">
          {actionFeedback}
        </div>
      )}

      {/* Top KPI Cards */}
      {audit && (
        <div class="grid md:grid-cols-3 gap-4">
          {/* Card 1: Ledger Hash Integrity */}
          <div class="bg-[#151a23] p-4 rounded-xl border border-gray-800">
            <span class="text-xs text-gray-400 block mb-1">
              Permissioned Chain Integrity
            </span>
            <div class="flex items-center gap-2">
              <span
                class={`text-lg font-extrabold ${
                  audit.isValidChain ? "text-emerald-400" : "text-rose-500"
                }`}
              >
                {audit.isValidChain ? "VERIFIED INTACT" : "TAMPER DETECTED"}
              </span>
            </div>
            <p class="text-[11px] text-gray-400 mt-2">
              Blocks Audited: {audit.totalBlocksChecked} •{" "}
              {audit.brokenAtBlockId
                ? `Broken at Block #${audit.brokenAtBlockId}`
                : "Zero hash collisions"}
            </p>
          </div>

          {/* Card 2: Circulating USDK vs 10,000,000 Supply Cap */}
          <div class="bg-[#151a23] p-4 rounded-xl border border-gray-800">
            <span class="text-xs text-gray-400 block mb-1">
              Circulating USDK Supply (1:1 USD Peg)
            </span>
            <p class="text-lg font-extrabold text-sky-400">
              {audit.totalCirculatingUsdk.toLocaleString()} /{" "}
              {audit.maxAuthorizedSupply.toLocaleString()} USDK
            </p>
            <div class="w-full bg-gray-800 h-2 rounded-full mt-2 overflow-hidden">
              <div
                class="bg-sky-500 h-full transition-all"
                style={{ width: `${supplyPercent}%` }}
              />
            </div>
            <p class="text-[11px] text-gray-400 mt-1.5">
              Fiat Reserve Backing: {audit.reserveRatioPercent.toFixed(2)}% in 5
              Kenyan Banks
            </p>
          </div>

          {/* Card 3: TON Smart Contract & Jetton Mint */}
          <div class="bg-[#151a23] p-4 rounded-xl border border-gray-800">
            <span class="text-xs text-gray-400 block mb-1">
              TON Master & USDK Mint Addresses
            </span>
            <p class="text-[11px] text-gray-300 font-mono truncate">
              Master: {audit.tonMasterWallet}
            </p>
            <p class="text-[11px] text-emerald-400 font-mono truncate mt-1">
              Jetton: {audit.usdkMintAddress}
            </p>
            <p class="text-[11px] text-gray-500 mt-2">
              CEX Central Order Book Liquidity Pool
            </p>
          </div>
        </div>
      )}

      {/* Admin-Only RBAC Role Assignment Control */}
      {userRole === "admin" && (
        <div class="bg-[#151a23] p-4 rounded-xl border border-gray-800 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h3 class="text-sm font-bold text-white">
              Role-Based Access Control (RBAC) Manager
            </h3>
            <p class="text-xs text-gray-400">
              Assign user, manager, or admin privileges across HisaFX platform
              accounts
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <input
              type="number"
              placeholder="User ID"
              value={targetUserId}
              onInput={(e) =>
                setTargetUserId((e.target as HTMLInputElement).value)
              }
              class="w-28 bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-xs"
            />
            <select
              value={newRole}
              onChange={(e) =>
                setNewRole(
                  (e.target as HTMLSelectElement).value as
                    | "user"
                    | "manager"
                    | "admin"
                )
              }
              class="bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-xs uppercase font-semibold"
            >
              <option value="user">USER</option>
              <option value="manager">MANAGER</option>
              <option value="admin">ADMIN</option>
            </select>
            <button
              onClick={updateUserRole}
              class="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-black font-bold rounded-lg text-xs"
            >
              Update Role
            </button>
          </div>
        </div>
      )}

      {/* Immutable Ledger Table */}
      <div>
        <h3 class="text-sm font-bold mb-3">
          Recent Permissioned Blockchain Ledger Blocks
        </h3>
        <div class="overflow-x-auto rounded-xl border border-gray-800">
          <table class="w-full text-left text-xs">
            <thead class="bg-gray-900 text-gray-400 uppercase">
              <tr>
                <th class="px-4 py-3">Block #</th>
                <th class="px-4 py-3">Type</th>
                <th class="px-4 py-3">Amount (USDK)</th>
                <th class="px-4 py-3">From → To</th>
                <th class="px-4 py-3">SHA-256 Tx Hash</th>
                <th class="px-4 py-3">Timestamp</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-800 bg-[#131722]">
              {recentBlocks.length === 0 ? (
                <tr>
                  <td colspan={6} class="px-4 py-6 text-center text-gray-500">
                    No ledger transactions recorded yet.
                  </td>
                </tr>
              ) : (
                recentBlocks.map((tx) => (
                  <tr key={tx.id} class="hover:bg-gray-900/60">
                    <td class="px-4 py-2.5 font-mono text-gray-300">#{tx.id}</td>
                    <td class="px-4 py-2.5">
                      <span class="px-2 py-0.5 rounded bg-blue-950 text-blue-300 border border-blue-800 font-semibold">
                        {tx.txType}
                      </span>
                    </td>
                    <td class="px-4 py-2.5 font-bold text-emerald-400">
                      {tx.amount.toLocaleString()} USDK
                    </td>
                    <td class="px-4 py-2.5 text-gray-400">
                      {tx.fromUserId ?? "MINT"} → {tx.toUserId ?? "BURN"}
                    </td>
                    <td class="px-4 py-2.5 font-mono text-gray-400">
                      {tx.txHash.slice(0, 18)}...
                    </td>
                    <td class="px-4 py-2.5 text-gray-500">
                      {new Date(tx.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
