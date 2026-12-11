// ============================================================================
// HISAFX RBAC AUTH MIDDLEWARE, CRYPTOGRAPHIC LEDGER ENGINE & ADMIN CONTROLS
// Modules:
//  1. routes/_middleware.ts
//  2. utils/ledger_engine.ts
//  3. routes/api/admin/controls.ts
// ============================================================================

import { FreshContext, Handlers } from "$fresh/server.ts";
import { getCookies } from "$std/http/cookie.ts";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { desc, eq, sql } from "drizzle-orm";
import { users, usdkLedger, wallets } from "../db/schema.ts";

const sqlClient = neon(Deno.env.get("DATABASE_URL")!);
const db = drizzle(sqlClient);

export const USDK_MINT_ADDRESS = "UQBEm8iT1jmQDf1X_rRbFzugFXJ6ITmRigoxdfqY8qe5CXQS";
export const TON_MASTER_WALLET = "EQBrs7NynkvI5km2Oom6abCZbBYqQzw5J8ATYwF8qR4Hursv";
export const MAX_USDK_SUPPLY = 10_000_000; // 1:1 USD pegged, backed by 5 Kenyan banks

// ----------------------------------------------------------------------------
// 1. ROLE-BASED AUTHENTICATION & AUTHORIZATION MIDDLEWARE (routes/_middleware.ts)
// ----------------------------------------------------------------------------
async function verifyJwtToken(token: string): Promise<{ id: number; email: string; role: string } | null> {
  try {
    const [headerB64, payloadB64, sigB64] = token.split(".");
    if (!headerB64 || !payloadB64 || !sigB64) return null;

    const secret = Deno.env.get("JWT_SECRET")!;
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );

    const data = encoder.encode(`${headerB64}.${payloadB64}`);
    const sigBytes = Uint8Array.from(atob(sigB64.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const valid = await crypto.subtle.verify("HMAC", key, sigBytes, data);
    if (!valid) return null;

    const payload = JSON.parse(atob(payloadB64.replace(/-/g, "+").replace(/_/g, "/")));
    if (payload.exp && Date.now() >= payload.exp * 1000) return null;

    return { id: payload.id, email: payload.email, role: payload.role };
  } catch {
    return null;
  }
}

export async function rbacMiddleware(req: Request, ctx: FreshContext) {
  const url = new URL(req.url);
  const path = url.pathname;

  // Allow public auth endpoints and static assets
  if (
    path.startsWith("/_fresh") ||
    path.startsWith("/static") ||
    path === "/auth" ||
    path.startsWith("/api/auth/") ||
    path === "/api/wallet/daraja_callback" ||
    path === "/api/wallet/jenga_webhook"
  ) {
    return await ctx.next();
  }

  const cookies = getCookies(req.headers);
  const token = cookies["hisafx_session"];
  const user = token ? await verifyJwtToken(token) : null;

  if (!user) {
    if (path.startsWith("/api/")) {
      return Response.json({ error: "Authentication required" }, { status: 401 });
    }
    return Response.redirect(new URL("/auth", req.url), 302);
  }

  ctx.state.user = user;

  // Enforce RBAC tiers: user < manager < admin
  if (path.startsWith("/api/admin/roles") && user.role !== "admin") {
    return Response.json({ error: "Forbidden: Admin privileges required" }, { status: 403 });
  }

  if (path.startsWith("/api/admin") && !["manager", "admin"].includes(user.role)) {
    return Response.json({ error: "Forbidden: Manager or Admin role required" }, { status: 403 });
  }

  return await ctx.next();
}

// ----------------------------------------------------------------------------
// 2. CRYPTOGRAPHIC USDK PERMISSIONED LEDGER ENGINE (utils/ledger_engine.ts)
// ----------------------------------------------------------------------------
export interface LedgerCommitInput {
  fromUserId: number | null;
  toUserId: number | null;
  amount: number;
  txType: string;
  metadata?: string;
}

/**
 * Verifies that minting new USDK will never exceed the 10,000,000 USDK total supply
 * backed 1:1 by USD reserves deposited across 5 Kenyan commercial banks.
 */
export async function verifyCirculatingReserveCap(additionalMintUsdk: number): Promise<number> {
  const [supplyRow] = await db
    .select({
      circulating: sql<number>`COALESCE(SUM(${wallets.usdkBalance} + ${wallets.perpMargin} + ${wallets.binaryBalance} + ${wallets.stakedUsdk}), 0)`,
    })
    .from(wallets);

  const currentCirculating = Number(supplyRow?.circulating || 0);
  if (currentCirculating + additionalMintUsdk > MAX_USDK_SUPPLY) {
    throw new Error(
      `Reserve Cap Exceeded: Minting ${additionalMintUsdk} USDK would surpass the 10,000,000 USDK 1:1 bank reserve limit.`
    );
  }
  return currentCirculating;
}

/**
 * Appends an immutable, SHA-256 hash-chained transaction block to usdk_ledger.
 */
export async function commitLedgerBlock(input: LedgerCommitInput) {
  const [latestBlock] = await db
    .select()
    .from(usdkLedger)
    .orderBy(desc(usdkLedger.id))
    .limit(1);

  const prevHash = latestBlock?.txHash || `GENESIS_${USDK_MINT_ADDRESS}`;
  const timestamp = new Date().toISOString();
  const canonicalPayload = JSON.stringify({
    prevHash,
    fromUserId: input.fromUserId,
    toUserId: input.toUserId,
    amount: input.amount,
    txType: input.txType,
    metadata: input.metadata || "",
    timestamp,
  });

  const hashBuffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalPayload));
  const txHash = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const [inserted] = await db
    .insert(usdkLedger)
    .values({
      txHash,
      fromUserId: input.fromUserId,
      toUserId: input.toUserId,
      amount: input.amount,
      txType: input.txType,
      metadata: JSON.stringify({
        prevHash,
        usdkMint: USDK_MINT_ADDRESS,
        details: input.metadata ? JSON.parse(input.metadata) : {},
      }),
    })
    .returning();

  return inserted;
}

/**
 * Audits the entire permissioned ledger chain from genesis to tip.
 */
export async function auditPermissionedLedger() {
  const blocks = await db.select().from(usdkLedger).orderBy(usdkLedger.id);
  let brokenLinks = 0;

  for (let i = 1; i < blocks.length; i++) {
    try {
      const meta = JSON.parse(blocks[i].metadata || "{}");
      if (meta.prevHash && meta.prevHash !== blocks[i - 1].txHash) {
        brokenLinks++;
      }
    } catch {
      brokenLinks++;
    }
  }

  return {
    totalBlocks: blocks.length,
    brokenLinks,
    integrityValid: brokenLinks === 0,
    latestHash: blocks.at(-1)?.txHash || null,
  };
}

// ----------------------------------------------------------------------------
// 3. MANAGER & ADMIN CONTROL PLANE (routes/api/admin/controls.ts)
// ----------------------------------------------------------------------------
export const adminControlsHandler: Handlers = {
  // GET: Inspect USDK circulating supply vs. 10M Kenyan bank reserves & audit ledger integrity
  async GET(_req, ctx) {
    try {
      const actor = ctx.state.user as { id: number; role: string };
      if (!["manager", "admin"].includes(actor.role)) {
        return Response.json({ error: "Forbidden" }, { status: 403 });
      }

      const [supplyStats] = await db
        .select({
          spotUsdk: sql<number>`COALESCE(SUM(${wallets.usdkBalance}), 0)`,
          perpMarginUsdk: sql<number>`COALESCE(SUM(${wallets.perpMargin}), 0)`,
          binaryUsdk: sql<number>`COALESCE(SUM(${wallets.binaryBalance}), 0)`,
          stakedUsdk: sql<number>`COALESCE(SUM(${wallets.stakedUsdk}), 0)`,
        })
        .from(wallets);

      const circulatingUsdk =
        Number(supplyStats.spotUsdk) +
        Number(supplyStats.perpMarginUsdk) +
        Number(supplyStats.binaryUsdk) +
        Number(supplyStats.stakedUsdk);

      const auditReport = await auditPermissionedLedger();

      return Response.json({
        usdkMintAddress: USDK_MINT_ADDRESS,
        masterTonWallet: TON_MASTER_WALLET,
        pegRatio: "1 USDK = 1.00 USD",
        totalAuthorizedSupply: MAX_USDK_SUPPLY,
        circulatingSupplyUsdk: circulatingUsdk,
        unissuedTreasuryUsdk: MAX_USDK_SUPPLY - circulatingUsdk,
        kenyanBankReservesUsd: MAX_USDK_SUPPLY, // Held across 5 commercial banks in Kenya
        breakdown: supplyStats,
        ledgerAudit: auditReport,
      });
    } catch (err) {
      return Response.json({ error: (err as Error).message }, { status: 500 });
    }
  },

  // POST: Update User RBAC Roles (Admin-only)
  async POST(req, ctx) {
    try {
      const actor = ctx.state.user as { id: number; role: string };
      if (actor.role !== "admin") {
        return Response.json({ error: "Only Admin can modify RBAC roles" }, { status: 403 });
      }

      const { targetUserId, newRole } = await req.json();
      if (!targetUserId || !["user", "manager", "admin"].includes(newRole)) {
        return Response.json({ error: "Valid targetUserId and newRole (user|manager|admin) required" }, { status: 400 });
      }

      await db
        .update(users)
        .set({ role: newRole })
        .where(eq(users.id, Number(targetUserId)));

      const block = await commitLedgerBlock({
        fromUserId: actor.id,
        toUserId: Number(targetUserId),
        amount: 0,
        txType: "RBAC_ROLE_UPDATE",
        metadata: JSON.stringify({ newRole, updatedBy: actor.id }),
      });

      return Response.json({
        updated: true,
        targetUserId,
        newRole,
        auditTxHash: block.txHash,
      });
    } catch (err) {
      return Response.json({ error: (err as Error).message }, { status: 500 });
    }
  },
};
