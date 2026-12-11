import { define } from "@/fresh_define.ts";

const PUBLIC_PATHS = [
  "/auth",
  "/api/auth/signin",
  "/api/auth/signup",
  "/api/wallet/daraja_callback",
  "/api/wallet/jenga_webhook",
];

export const handler = define.middleware(async (ctx) => {
  const url = new URL(ctx.req.url);
  if (
    PUBLIC_PATHS.some((p) => url.pathname.startsWith(p)) ||
    url.pathname.startsWith("/_fresh") ||
    url.pathname.startsWith("/assets") ||
    url.pathname.startsWith("/@")
  ) {
    return await ctx.next();
  }

  const cookieHeader = ctx.req.headers.get("cookie") || "";
  const tokenMatch = cookieHeader.match(/hisafx_token=([^;]+)/);

  if (!tokenMatch) {
    if (url.pathname.startsWith("/api/")) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    return Response.redirect(new URL("/auth", url.origin), 302);
  }

  try {
    const payloadB64 = tokenMatch[1].split(".")[1];
    const payload = JSON.parse(atob(payloadB64));
    ctx.state.user = {
      id: payload.id,
      email: payload.email,
      role: payload.role || "user",
    };

    // Enforce Admin / Manager RBAC on /api/admin/*
    if (url.pathname.startsWith("/api/admin") && !["admin", "manager"].includes(ctx.state.user.role)) {
      return Response.json({ error: "Forbidden: Manager or Admin role required" }, { status: 403 });
    }
  } catch {
    return Response.redirect(new URL("/auth", url.origin), 302);
  }

  return await ctx.next();
});

