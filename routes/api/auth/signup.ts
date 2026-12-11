import { define } from "@/fresh_define.ts";
import { db } from "@/utils/etl.ts";
import { users, wallets } from "@/db/schema.ts";
import { eq, sql } from "drizzle-orm";

export async function hashPassword(password: string): Promise<string> {
  const secret = Deno.env.get("JWT_SECRET") || "hisafx-secret";
  const data = new TextEncoder().encode(password + secret);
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

export const handler = define.handlers({
  async POST(ctx) {
    try {
      const body = await ctx.req.json();
      const { email, password, role = "user", lat, lng, age, educationLevel, build, preferences } = body;

      if (!email || !password) {
        return Response.json({ error: "Email and password required" }, { status: 400 });
      }

      const normalizedEmail = String(email).trim().toLowerCase();
      const existing = await db.select().from(users).where(eq(users.email, normalizedEmail));
      if (existing.length > 0) {
        return Response.json({ error: "User already exists" }, { status: 409 });
      }

      const passwordHash = await hashPassword(password);
      // Default coordinates to Karagita / Naivasha, Kenya if not supplied
      const pointWKT = `SRID=4326;POINT(${lng ?? 36.4333} ${lat ?? -0.7167})`;

      const [newUser] = await db
        .insert(users)
        .values({
          email: normalizedEmail,
          passwordHash,
          role: ["user", "manager", "admin"].includes(role) ? role : "user",
          age: age ? Number(age) : 25,
          educationLevel: educationLevel || "University",
          build: build || "Athletic",
          preferences: preferences || "All",
          location: sql`ST_GeogFromText(${pointWKT})`,
        })
        .returning();

      await db.insert(wallets).values({
        userId: newUser.id,
        usdkBalance: 0,
        perpMargin: 0,
        binaryBalance: 0,
        stakedUsdk: 0,
      });

      const token = await signJWT({ id: newUser.id, email: newUser.email, role: newUser.role });
      const isHttps = new URL(ctx.req.url).protocol === "https:";
      const cookieFlags = `HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${isHttps ? "; Secure" : ""}`;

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
            "Set-Cookie": `hisafx_token=${token}; ${cookieFlags}`,
          },
        }
      );
    } catch (err) {
      return Response.json({ error: (err as Error).message }, { status: 500 });
    }
  },
});
