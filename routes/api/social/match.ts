import { define } from "@/fresh_define.ts";
// ----------------------------------------------------------------------------
export const handler = define.handlers({
  // GET: Fetch ranked swipe cards using PostGIS spatial radius + wallet assets + profile attributes
  async GET(ctx) { const req = ctx.req;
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
  async POST(ctx) { const req = ctx.req;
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



