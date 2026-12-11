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
