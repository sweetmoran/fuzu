import { define } from "@/fresh_define.ts";
// ----------------------------------------------------------------------------
export const handler = define.handlers({
  // GET nearby Soko items sorted by PostGIS distance
  async GET(req) {
    const url = new URL(req.url);
    const lat = Number(url.searchParams.get("lat") || -1.286389);
    const lng = Number(url.searchParams.get("lng") || 36.817223);

    const items = await db.execute(sql`
      SELECT
        id,
        seller_id AS "sellerId",
        title,
        price_usdk AS "priceUsdk",
        escrow_status AS "escrowStatus",
        ROUND((ST_Distance(location, ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography) / 1000.0)::numeric, 2) AS "distanceKm"
      FROM soko_listings
      WHERE escrow_status = 'OPEN'
      ORDER BY "distanceKm" ASC
      LIMIT 40;
    `);

    return new Response(JSON.stringify({ listings: items.rows }), {
      headers: { "Content-Type": "application/json" },
    });
  },

  // POST create listing, lock USDK in escrow, or release escrow to seller
  async POST(ctx) { const req = ctx.req;
    const user = ctx.state.user as { id: number };
    const { action, listingId, title, priceUsdk, lat, lng } = await req.json();

    if (action === "CREATE") {
      const [created] = await db
        .insert(sokoListings)
        .values({
          sellerId: user.id,
          title,
          priceUsdk: Number(priceUsdk),
          location: sql`ST_SetSRID(ST_MakePoint(${Number(lng)}, ${Number(lat)}), 4326)::geography`,
          escrowStatus: "OPEN",
        })
        .returning();

      return new Response(JSON.stringify({ status: "LISTED", listing: created }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (action === "LOCK_ESCROW") {
      const [listing] = await db.select().from(sokoListings).where(eq(sokoListings.id, listingId));
      const [buyerWallet] = await db.select().from(wallets).where(eq(wallets.userId, user.id));

      if (!listing || listing.escrowStatus !== "OPEN") {
        return new Response(JSON.stringify({ error: "Listing unavailable" }), { status: 400 });
      }
      if (!buyerWallet || buyerWallet.usdkBalance < listing.priceUsdk) {
        return new Response(JSON.stringify({ error: "Insufficient USDK for Escrow" }), { status: 400 });
      }

      // Deduct USDK from buyer into platform Escrow lock
      await db
        .update(wallets)
        .set({ usdkBalance: sql`${wallets.usdkBalance} - ${listing.priceUsdk}` })
        .where(eq(wallets.userId, user.id));

      await db
        .update(sokoListings)
        .set({ escrowStatus: "LOCKED", buyerId: user.id })
        .where(eq(sokoListings.id, listingId));

      await recordLedgerTx({
        fromUserId: user.id,
        toUserId: 0, // Escrow Account
        amount: listing.priceUsdk,
        txType: "ESCROW",
        metadata: JSON.stringify({ step: "BUYER_LOCKED_FUNDS", listingId }),
      });

      return new Response(JSON.stringify({ status: "ESCROW_LOCKED", listingId }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (action === "RELEASE_ESCROW") {
      const [listing] = await db.select().from(sokoListings).where(eq(sokoListings.id, listingId));
      if (!listing || listing.escrowStatus !== "LOCKED" || listing.buyerId !== user.id) {
        return new Response(JSON.stringify({ error: "Unauthorized or invalid escrow state" }), { status: 403 });
      }

      // Credit seller USDK wallet upon buyer confirmation
      await db
        .update(wallets)
        .set({ usdkBalance: sql`${wallets.usdkBalance} + ${listing.priceUsdk}` })
        .where(eq(wallets.userId, listing.sellerId));

      await db
        .update(sokoListings)
        .set({ escrowStatus: "RELEASED" })
        .where(eq(sokoListings.id, listingId));

      await recordLedgerTx({
        fromUserId: 0, // Escrow Account
        toUserId: listing.sellerId,
        amount: listing.priceUsdk,
        txType: "ESCROW",
        metadata: JSON.stringify({ step: "RELEASED_TO_SELLER", listingId, buyerId: user.id }),
      });

      return new Response(JSON.stringify({ status: "ESCROW_RELEASED", listingId }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Invalid Soko action" }), { status: 400 });
  },
});


