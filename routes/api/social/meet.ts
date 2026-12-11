import { define } from "@/fresh_define.ts";
// ----------------------------------------------------------------------------
export const handler = define.handlers({
  // GET: List verified date-friendly Airbnb & guest rentals sorted by PostGIS distance
  async GET(ctx) { const req = ctx.req;
    try {
      const user = ctx.state.user as { id: number } | undefined;
      if (!user) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }

      const properties = await sqlClient`
        WITH me AS (
          SELECT location FROM users WHERE id = ${user.id}
        )
        SELECT
          r.id,
          r.host_id AS "hostId",
          r.title,
          r.nightly_rate_usdk AS "nightlyRateUsdk",
          CASE
            WHEN me.location IS NOT NULL AND r.location IS NOT NULL
            THEN ROUND((ST_Distance(r.location, me.location) / 1000.0)::numeric, 2)
            ELSE NULL
          END AS "distanceKm"
        FROM rentals r
        CROSS JOIN me
        ORDER BY "distanceKm" ASC NULLS LAST, r.nightly_rate_usdk ASC
        LIMIT 30;
      `;

      return Response.json({ properties });
    } catch (err) {
      return Response.json({ error: (err as Error).message }, { status: 500 });
    }
  },

  // POST: Book a guest rental / Airbnb in USDK with immutable ledger escrow
  async POST(ctx) { const req = ctx.req;
    try {
      const user = ctx.state.user as { id: number } | undefined;
      if (!user) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }

      const { rentalId, nights = 1, matchUserId, checkInDate } = await req.json();
      const [rental] = await db.select().from(rentals).where(eq(rentals.id, Number(rentalId)));

      if (!rental) {
        return Response.json({ error: "Rental property not found" }, { status: 404 });
      }

      const totalCostUsdk = Number((rental.nightlyRateUsdk * Number(nights)).toFixed(4));
      const [userWallet] = await db.select().from(wallets).where(eq(wallets.userId, user.id));

      if (!userWallet || userWallet.usdkBalance < totalCostUsdk) {
        return Response.json({ error: "Insufficient USDK balance for date rental booking" }, { status: 400 });
      }

      // Lock USDK from guest wallet into rental escrow
      await db
        .update(wallets)
        .set({ usdkBalance: sql`${wallets.usdkBalance} - ${totalCostUsdk}` })
        .where(eq(wallets.userId, user.id));

      const block = await commitLedgerBlock({
        fromUserId: user.id,
        toUserId: rental.hostId,
        amount: totalCostUsdk,
        txType: "MEET_RENTAL_ESCROW",
        metadata: JSON.stringify({
          rentalId: rental.id,
          title: rental.title,
          nights,
          checkInDate,
          matchUserId,
        }),
      });

      return Response.json({
        booked: true,
        rentalTitle: rental.title,
        totalCostUsdk,
        escrowTxHash: block.txHash,
      });
    } catch (err) {
      return Response.json({ error: (err as Error).message }, { status: 500 });
    }
  },
});


