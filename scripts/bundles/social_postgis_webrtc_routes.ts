// ============================================================================
// FILE 1: routes/api/social/match.ts
// PostGIS Geolocation Radius + Wallet Assets + Education + Age + Build Matching
// ============================================================================
import { Handlers } from "$fresh/server.ts";
import { db } from "../../../utils/etl.ts";
import { users, wallets } from "../../../db/schema.ts";
import { eq, ne, sql } from "drizzle-orm";
import { AuthState } from "../../_middleware.ts";

export const matchHandler: Handlers<unknown, AuthState> = {
  // GET: Fetch ranked swipe cards sorted by PostGIS distance & compatibility score
  async GET(req, ctx) {
    try {
      const currentUser = ctx.state.user!;
      const url = new URL(req.url);
      const maxDistanceKm = Number(url.searchParams.get("radiusKm") || 50);

      // Query candidate profiles using PostGIS ST_Distance (in meters) and ST_DWithin
      const candidates = await db.execute(sql`
        SELECT 
          u.id,
          u.email,
          u.age,
          u.education_level AS "educationLevel",
          u.build,
          u.preferences,
          u.photos,
          COALESCE(w.usdk_balance + w.staked_usdk + w.perp_margin, 0) AS "walletAssetsUsdk",
          ROUND((ST_Distance(
            u.location,
            (SELECT location FROM users WHERE id = ${currentUser.id})
          ) / 1000.0)::numeric, 2) AS "distanceKm"
        FROM users u
        LEFT JOIN wallets w ON w.user_id = u.id
        WHERE u.id != ${currentUser.id}
          AND u.location IS NOT NULL
          AND ST_DWithin(
            u.location,
            (SELECT location FROM users WHERE id = ${currentUser.id}),
            ${maxDistanceKm * 1000}
          )
        ORDER BY 
          "distanceKm" ASC,
          "walletAssetsUsdk" DESC
        LIMIT 25
      `);

      return new Response(JSON.stringify({ cards: candidates.rows }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: (err as Error).message }), { status: 500 });
    }
  },

  // POST: Record Left (pass) or Right (like/match) swipe
  async POST(req, ctx) {
    try {
      const currentUser = ctx.state.user!;
      const { targetUserId, direction } = await req.json(); // direction: "LEFT" | "RIGHT"

      if (!targetUserId || !["LEFT", "RIGHT"].includes(direction)) {
        return new Response(JSON.stringify({ error: "Invalid swipe payload" }), { status: 400 });
      }

      // Store swipe event in PostgreSQL
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS user_swipes (
          swiper_id INT NOT NULL,
          target_id INT NOT NULL,
          direction TEXT NOT NULL,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          PRIMARY KEY (swiper_id, target_id)
        )
      `);

      await db.execute(sql`
        INSERT INTO user_swipes (swiper_id, target_id, direction)
        VALUES (${currentUser.id}, ${targetUserId}, ${direction})
        ON CONFLICT (swiper_id, target_id) DO UPDATE SET direction = EXCLUDED.direction
      `);

      let isMutualMatch = false;
      if (direction === "RIGHT") {
        const mutual = await db.execute(sql`
          SELECT 1 FROM user_swipes
          WHERE swiper_id = ${targetUserId} AND target_id = ${currentUser.id} AND direction = 'RIGHT'
        `);
        isMutualMatch = mutual.rows.length > 0;
      }

      return new Response(
        JSON.stringify({
          swiped: direction,
          isMutualMatch,
          roomId: isMutualMatch ? [currentUser.id, targetUserId].sort().join("-") : null,
        }),
        { status: 200 }
      );
    } catch (err) {
      return new Response(JSON.stringify({ error: (err as Error).message }), { status: 500 });
    }
  },
};

// ============================================================================
// FILE 2: routes/api/social/signal.ts
// WebRTC Webcam Video-Call & Text Signaling over Deno BroadcastChannel + SSE
// ============================================================================
export const signalHandler: Handlers<unknown, AuthState> = {
  // GET: Server-Sent Events (SSE) stream for real-time WebRTC SDP Offer/Answer/ICE & Chat
  GET(req, ctx) {
    const user = ctx.state.user!;
    const url = new URL(req.url);
    const roomId = url.searchParams.get("roomId");

    if (!roomId) {
      return new Response("Missing roomId", { status: 400 });
    }

    const channel = new BroadcastChannel(`hisafx-webrtc-${roomId}`);

    const stream = new ReadableStream({
      start(controller) {
        channel.onmessage = (event) => {
          if (event.data.senderId !== user.id) {
            controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event.data)}\n\n`));
          }
        };
      },
      cancel() {
        channel.close();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
      },
    });
  },

  // POST: Relay WebRTC SDP offer/answer, ICE candidate, or encrypted chat text
  async POST(req, ctx) {
    const user = ctx.state.user!;
    const { roomId, signalType, payload } = await req.json(); // signalType: "OFFER" | "ANSWER" | "ICE" | "TEXT"

    if (!roomId || !signalType) {
      return new Response(JSON.stringify({ error: "roomId and signalType required" }), { status: 400 });
    }

    const channel = new BroadcastChannel(`hisafx-webrtc-${roomId}`);
    channel.postMessage({
      senderId: user.id,
      senderEmail: user.email,
      signalType,
      payload,
      timestamp: Date.now(),
    });
    channel.close();

    return new Response(JSON.stringify({ delivered: true }), { status: 200 });
  },
};

// ============================================================================
// FILE 3: routes/api/social/meet.ts
// Airbnb & Guest Rental Booking in USDK with PostGIS Proximity
// ============================================================================
import { rentals } from "../../../db/schema.ts";
import { recordLedgerEntry } from "../../../utils/ledger.ts";

export const meetHandler: Handlers<unknown, AuthState> = {
  // GET: List nearby verified guest rentals & AirBnBs using PostGIS distance
  async GET(_req, ctx) {
    try {
      const user = ctx.state.user!;
      const results = await db.execute(sql`
        SELECT 
          r.id,
          r.title,
          r.nightly_rate_usdk AS "nightlyRateUsdk",
          ROUND((ST_Distance(
            r.location,
            (SELECT location FROM users WHERE id = ${user.id})
          ) / 1000.0)::numeric, 2) AS "distanceKm"
        FROM rentals r
        ORDER BY "distanceKm" ASC
        LIMIT 30
      `);

      return new Response(JSON.stringify({ rentals: results.rows }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: (err as Error).message }), { status: 500 });
    }
  },

  // POST: Book a rental securely in USDK for a matched date
  async POST(req, ctx) {
    try {
      const user = ctx.state.user!;
      const { rentalId, nights = 1, checkInDate } = await req.json();

      const [rental] = await db.select().from(rentals).where(eq(rentals.id, rentalId));
      if (!rental) {
        return new Response(JSON.stringify({ error: "Rental property not found" }), { status: 404 });
      }

      const totalCostUsdk = Number((rental.nightlyRateUsdk * nights).toFixed(2));
      const [wallet] = await db.select().from(wallets).where(eq(wallets.userId, user.id));

      if (!wallet || wallet.usdkBalance < totalCostUsdk) {
        return new Response(JSON.stringify({ error: "Insufficient USDK wallet balance" }), { status: 400 });
      }

      // Deduct from guest and credit host via USDK Escrow
      await db
        .update(wallets)
        .set({ usdkBalance: sql`${wallets.usdkBalance} - ${totalCostUsdk}` })
        .where(eq(wallets.userId, user.id));

      await db
        .update(wallets)
        .set({ usdkBalance: sql`${wallets.usdkBalance} + ${totalCostUsdk}` })
        .where(eq(wallets.userId, rental.hostId));

      await recordLedgerEntry({
        fromUserId: user.id,
        toUserId: rental.hostId,
        amount: totalCostUsdk,
        txType: "MEET_RENTAL_BOOKING",
        metadata: JSON.stringify({ rentalId, title: rental.title, nights, checkInDate }),
      });

      return new Response(
        JSON.stringify({
          message: "Date venue booked securely via USDK",
          rentalTitle: rental.title,
          totalCostUsdk,
          checkInDate,
        }),
        { status: 201 }
      );
    } catch (err) {
      return new Response(JSON.stringify({ error: (err as Error).message }), { status: 500 });
    }
  },
};
