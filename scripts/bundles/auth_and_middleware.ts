// ============================================================================
// FILE 1: routes/api/auth/signup.ts
// ============================================================================
import { Handlers } from "$fresh/server.ts";
import { db } from "../../../utils/etl.ts";
import { users, wallets, usdkLedger } from "../../../db/schema.ts";
import { eq, sql } from "drizzle-orm";

async function hashPassword(password: string): Promise<string> {
  const data = new TextEncoder().encode(password + Deno.env.get("JWT_SECRET"));
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function signJWT(payload: Record<string, unknown>): Promise<string> {
  const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = btoa(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 86400 * 7 }));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(Deno.env.get("JWT_SECRET") || "hisafx-secret"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${header}.${body}`));
  const signature = btoa(String.fromCharCode(...new Uint8Array(sig)));
  return `${header}.${body}.${signature}`;
}

export const handler: Handlers = {
  async POST(req) {
    try {
      const body = await req.json();
      const { email, password, role = "user", lat, lng, age, educationLevel, build, preferences } = body;

      if (!email || !password) {
        return new Response(JSON.stringify({ error: "Email and password required" }), { status: 400 });
      }

      const existing = await db.select().from(users).where(eq(users.email, email));
      if (existing.length > 0) {
        return new Response(JSON.stringify({ error: "User already exists" }), { status: 409 });
      }

      const passwordHash = await hashPassword(password);
      // Default coordinates to Nairobi/Karagita, Kenya if not supplied
      const pointWKT = `SRID=4326;POINT(${lng ?? 36.4333} ${lat ?? -0.7167})`;

      const [newUser] = await db
        .insert(users)
        .values({
          email,
          passwordHash,
          role: ["user", "manager", "admin"].includes(role) ? role : "user",
          age: age ? Number(age) : 25,
          educationLevel: educationLevel || "University",
          build: build || "Athletic",
          preferences: preferences || "All",
          location: sql`ST_GeogFromText(${pointWKT})`,
        })
        .returning();

      // Initialize sub-accounts (Perps, Binaries, Staking)
      await db.insert(wallets).values({
        userId: newUser.id,
        usdkBalance: 0,
        perpMargin: 0,
        binaryBalance: 0,
        stakedUsdk: 0,
      });

      const token = await signJWT({ id: newUser.id, email: newUser.email, role: newUser.role });

      return new Response(
        JSON.stringify({
          message: "Account created successfully",
          redirectTo: "/?tab=trade",
          user: { id: newUser.id, email: newUser.email, role: newUser.role },
        }),
        {
          status: 201,
          headers: {
            "Content-Type": "application/json",
            "Set-Cookie": `hisafx_token=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=604800`,
          },
        }
      );
    } catch (err) {
      return new Response(JSON.stringify({ error: (err as Error).message }), { status: 500 });
    }
  },
};

// ============================================================================
// FILE 2: routes/api/auth/signin.ts
// ============================================================================
export const signinHandler: Handlers = {
  async POST(req) {
    try {
      const { email, password } = await req.json();
      const [user] = await db.select().from(users).where(eq(users.email, email));

      if (!user) {
        return new Response(JSON.stringify({ error: "Invalid credentials" }), { status: 401 });
      }

      const passwordHash = await hashPassword(password);
      if (passwordHash !== user.passwordHash) {
        return new Response(JSON.stringify({ error: "Invalid credentials" }), { status: 401 });
      }

      const token = await signJWT({ id: user.id, email: user.email, role: user.role });

      return new Response(
        JSON.stringify({
          message: "Signed in",
          defaultTab: "trade",
          user: { id: user.id, email: user.email, role: user.role },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Set-Cookie": `hisafx_token=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=604800`,
          },
        }
      );
    } catch (err) {
      return new Response(JSON.stringify({ error: (err as Error).message }), { status: 500 });
    }
  },
};

// ============================================================================
// FILE 3: routes/_middleware.ts (Role-Based Access Control - user, manager, admin)
// ============================================================================
import { FreshContext } from "$fresh/server.ts";

export interface AuthState {
  user?: { id: number; email: string; role: "user" | "manager" | "admin" };
}

async function verifyJWT(token: string) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, signature] = parts;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(Deno.env.get("JWT_SECRET") || "hisafx-secret"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );

  const sigBytes = Uint8Array.from(atob(signature), (c) => c.charCodeAt(0));
  const valid = await crypto.subtle.verify("HMAC", key, sigBytes, new TextEncoder().encode(`${header}.${body}`));
  if (!valid) return null;

  const payload = JSON.parse(atob(body));
  if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload;
}

export async function middlewareHandler(req: Request, ctx: FreshContext<AuthState>) {
  const url = new URL(req.url);
  const cookieHeader = req.headers.get("Cookie") || "";
  const match = cookieHeader.match(/hisafx_token=([^;]+)/);
  const token = match ? match[1] : req.headers.get("Authorization")?.replace("Bearer ", "");

  if (token) {
    const payload = await verifyJWT(token);
    if (payload) {
      ctx.state.user = { id: payload.id, email: payload.email, role: payload.role };
    }
  }

  // Enforce RBAC for protected routes
  if (url.pathname.startsWith("/api/admin") && ctx.state.user?.role !== "admin") {
    return new Response(JSON.stringify({ error: "Forbidden: Admin role required" }), { status: 403 });
  }

  if (url.pathname.startsWith("/api/manager") && !["manager", "admin"].includes(ctx.state.user?.role || "")) {
    return new Response(JSON.stringify({ error: "Forbidden: Manager or Admin role required" }), { status: 403 });
  }

  if (
    (url.pathname.startsWith("/api/trade") || url.pathname.startsWith("/api/social")) &&
    !ctx.state.user
  ) {
    return new Response(JSON.stringify({ error: "Unauthorized: Please sign in" }), { status: 401 });
  }

  return await ctx.next();
}
