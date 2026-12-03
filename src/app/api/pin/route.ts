import { NextResponse } from "next/server";
import { checkSitePin, createSiteToken, getSitePin, SITE_COOKIE, SITE_MAX_AGE_SECONDS } from "@/lib/auth/site-pin";
import { rateLimit, resetRateLimit, tooManyAttemptsMessage } from "@/lib/auth/rate-limit";
import { clientIp } from "@/lib/auth/client-ip";

export const dynamic = "force-dynamic";

const WINDOW_MS = 15 * 60 * 1000;

/** Checks the site PIN and, when right, sets the site cookie. */
export async function POST(request: Request) {
  if (!getSitePin()) {
    return NextResponse.json(
      { error: "The site PIN is not set up. Add SITE_PIN in the Vercel environment variables." },
      { status: 503 }
    );
  }
  const ipKey = `site-pin:${clientIp(request)}`;
  const limit = rateLimit(ipKey, 5, WINDOW_MS);
  if (!limit.ok) {
    return NextResponse.json(
      { error: tooManyAttemptsMessage(limit.retryAfterSeconds) },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  const body = await request.json().catch(() => ({}));
  const pin = typeof body?.pin === "string" ? body.pin.trim() : "";
  if (!checkSitePin(pin)) {
    return NextResponse.json({ error: "Wrong PIN." }, { status: 401 });
  }

  resetRateLimit(ipKey);
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SITE_COOKIE, createSiteToken(), {
    path: "/",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: SITE_MAX_AGE_SECONDS,
  });
  return response;
}
