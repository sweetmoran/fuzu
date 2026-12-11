// ============================================================================
// HISAFX POSTGIS MATCHING, WEBRTC VIDEO SIGNALING & MEET BOOKING ROUTES
// Modules:
//  1. routes/api/social/match.ts
//  2. routes/api/social/signal.ts
//  3. routes/api/social/meet.ts
// ============================================================================

import { Handlers } from "$fresh/server.ts";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { eq, sql } from "drizzle-orm";
import { users, wallets, rentals } from "../../../db/schema.ts";
import { commitLedgerBlock } from "../../../utils/ledger_engine.ts";

const sqlClient = neon(Deno.env.get("DATABASE_URL")!);
const db = drizzle(sqlClient);

// ----------------------------------------------------------------------------
// 1. POSTGIS WEIGHTED MATCHING ENGINE & SWIPE API (routes/api/social/match.ts)
// ----------------------------------------------------------------------------
export const socialMatchHandler: Handlers = {
  // GET: Fetch ranked swipe cards using PostGIS spatial radius + wallet assets + profile attributes
  async GET(req, ctx) {
    try {
      const currentUser = ctx.state.user as { id: number } | undefined;
      if (!currentUser) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }

      const url = new URL(req.url);
      const maxDistanceKm = Number(url.searchParams.get("radiusKm") || "50");
      const preferredBuild = url.searchParams.get("build"); // e.g., slim, thick, athletic
      const minAge = Number(url.searchParams.get("minAge") || "18");
      const maxAge = Number(url.searchParams.get("maxAge") || "65");

      // PostGIS weighted compatibility query:
      // Combines ST_Distance (km), USDK wallet assets, education level, age, and build
      const candidates = await sqlClient`
        WITH me AS (
          SELECT id, location, age, education_level, build, preferences
          FROM users
          WHERE id = ${currentUser.id}
        )
        SELECT
          u.id,
          u.email,
          u.age,
          u.education_level AS "educationLevel",
          u.build,
          u.preferences,
          u.photos,
          COALESCE(w.usdk_balance + w.staked_usdk + w.perp_margin + w.binary_balance, 0) AS "walletAssetsUsdk",
          ROUND((ST_Distance(u.location, me.location) / 1000.0)::numeric, 2) AS "distanceKm",
          (
            -- Proximity weight (up to 40 pts)
            GREATEST(0, 40 - (ST_Distance(u.location, me.location) / 1000.0)) +
            -- Verified USDK wallet assets weight (up to 25 pts)
            LEAST(25, COALESCE(w.usdk_balance + w.staked_usdk, 0) / 100.0) +
            -- Build preference match (20 pts)
            CASE WHEN ${preferredBuild || ""} <> '' AND u.build = ${preferredBuild || ""} THEN 20 ELSE 10 END +
            -- Education match bonus (15 pts)
            CASE WHEN u.education_level = me.education_level THEN 15 ELSE 5 END
          ) AS "compatibilityScore"
        FROM users u
        CROSS JOIN me
        LEFT JOIN wallets w ON w.user_id = u.id
        WHERE u.id <> me.id
          AND u.location IS NOT NULL
          AND me.location IS NOT NULL
          AND ST_DWithin(u.location, me.location, ${maxDistanceKm * 1000})
          AND COALESCE(u.age, 25) BETWEEN ${minAge} AND ${maxAge}
        ORDER BY "compatibilityScore" DESC, "distanceKm" ASC
        LIMIT 25;
      `;

      return Response.json({ candidates });
    } catch (err) {
      return Response.json({ error: (err as Error).message }, { status: 500 });
    }
  },

  // POST: Record Left (PASS) or Right (LIKE) swipe and detect mutual match
  async POST(req, ctx) {
    try {
      const currentUser = ctx.state.user as { id: number } | undefined;
      if (!currentUser) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }

      const { targetUserId, direction } = await req.json(); // direction: "LEFT" | "RIGHT"
      if (!targetUserId || !["LEFT", "RIGHT"].includes(direction)) {
        return Response.json({ error: "targetUserId and direction (LEFT|RIGHT) required" }, { status: 400 });
      }

      // Ensure swipe table exists & upsert swipe decision
      await sqlClient`
        CREATE TABLE IF NOT EXISTS user_swipes (
          swiper_id INTEGER NOT NULL,
          target_id INTEGER NOT NULL,
          direction TEXT NOT NULL,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          PRIMARY KEY (swiper_id, target_id)
        );
      `;

      await sqlClient`
        INSERT INTO user_swipes (swiper_id, target_id, direction)
        VALUES (${currentUser.id}, ${Number(targetUserId)}, ${direction})
        ON CONFLICT (swiper_id, target_id)
        DO UPDATE SET direction = EXCLUDED.direction, created_at = NOW();
      `;

      let isMutualMatch = false;
      if (direction === "RIGHT") {
        const reciprocal = await sqlClient`
          SELECT 1 FROM user_swipes
          WHERE swiper_id = ${Number(targetUserId)}
            AND target_id = ${currentUser.id}
            AND direction = 'RIGHT'
          LIMIT 1;
        `;
        isMutualMatch = reciprocal.length > 0;
      }

      return Response.json({
        swiped: direction,
        targetUserId,
        isMutualMatch,
        roomId: isMutualMatch
          ? `match-${Math.min(currentUser.id, Number(targetUserId))}-${Math.max(currentUser.id, Number(targetUserId))}`
          : null,
      });
    } catch (err) {
      return Response.json({ error: (err as Error).message }, { status: 500 });
    }
  },
};

// ----------------------------------------------------------------------------
// 2. WEBRTC WEBCAM VIDEO-CALL & CHAT SIGNALING SERVER (routes/api/social/signal.ts)
// ----------------------------------------------------------------------------
export const webrtcSignalHandler: Handlers = {
  // GET: Server-Sent Events (SSE) stream for incoming WebRTC offers, answers, ICE candidates & chat
  GET(req, ctx) {
    const user = ctx.state.user as { id: number } | undefined;
    if (!user) {
      return new Response("Unauthorized", { status: 401 });
    }

    const url = new URL(req.url);
    const roomId = url.searchParams.get("roomId");
    if (!roomId) {
      return new Response("roomId query parameter required", { status: 400 });
    }

    const channel = new BroadcastChannel(`hisafx-webrtc-${roomId}`);
    const encoder = new TextEncoder();

    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "CONNECTED", roomId, userId: user.id })}\n\n`));

        channel.onmessage = (event) => {
          const msg = event.data;
          // Do not echo sender's own signaling packets back to sender
          if (msg.senderId !== user.id) {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(msg)}\n\n`));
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

  // POST: Relay WebRTC SDP Offer/Answer, ICE Candidate, or Encrypted Text Message
  async POST(req, ctx) {
    const user = ctx.state.user as { id: number } | undefined;
    if (!user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { roomId, type, payload } = await req.json();
    // type: "offer" | "answer" | "ice-candidate" | "chat-message" | "hangup"
    if (!roomId || !type) {
      return Response.json({ error: "roomId and type are required" }, { status: 400 });
    }

    const channel = new BroadcastChannel(`hisafx-webrtc-${roomId}`);
    channel.postMessage({
      senderId: user.id,
      roomId,
      type,
      payload,
      timestamp: Date.now(),
    });
    channel.close();

    return Response.json({ relayed: true, type, roomId });
  },
};

// ----------------------------------------------------------------------------
// 3. MEET TAB - POSTGIS AIRBNB & GUEST RENTAL BOOKING (routes/api/social/meet.ts)
// ----------------------------------------------------------------------------
export const socialMeetHandler: Handlers = {
  // GET: List verified date-friendly Airbnb & guest rentals sorted by PostGIS distance
  async GET(req, ctx) {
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
  async POST(req, ctx) {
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
};
