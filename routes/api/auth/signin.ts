import { define } from "@/fresh_define.ts";
import { db } from "@/utils/etl.ts";
import { users } from "@/db/schema.ts";
import { eq } from "drizzle-orm";
import { hashPassword, signJWT } from "./signup.ts";

export const handler = define.handlers({
  async POST(ctx) {
    try {
      const { email, password } = await ctx.req.json();
      const normalizedEmail = String(email || "").trim().toLowerCase();
      const [user] = await db.select().from(users).where(eq(users.email, normalizedEmail));

      if (!user) {
        return Response.json({ error: "Invalid credentials" }, { status: 401 });
      }

      const incomingHash = await hashPassword(String(password || ""));
      if (incomingHash !== user.passwordHash) {
        return Response.json({ error: "Invalid credentials" }, { status: 401 });
      }

      const token = await signJWT({ id: user.id, email: user.email, role: user.role });
      const isHttps = new URL(ctx.req.url).protocol === "https:";
      const cookieFlags = `HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${isHttps ? "; Secure" : ""}`;

      return new Response(
        JSON.stringify({
          message: "Signed in",
          defaultTab: "trade",
          redirectTo: "/?tab=trade",
          user: { id: user.id, email: user.email, role: user.role },
        }),
        {
          status: 200,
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
