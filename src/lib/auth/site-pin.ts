import crypto from "crypto";

/**
 * Site PIN: the whole site (pages and APIs) asks for a PIN before it can be
 * used. The PIN lives only in the hosting settings (SITE_PIN), never in the
 * code, because the repository is public. A correct PIN sets a signed cookie.
 */

export const SITE_COOKIE = "ojt_site_pin";
export const SITE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

export function getSitePin(): string | null {
  return process.env.SITE_PIN?.trim() || null;
}

// The signing key includes the PIN, so changing SITE_PIN signs everyone out.
function signingKey(pin: string): string {
  const serverSecret = process.env.AUTH_SECRET || process.env.DATABASE_URL || "";
  return crypto.createHash("sha256").update(`ojt-site-pin:${serverSecret}:${pin}`).digest("base64url");
}

function hmac(data: string, pin: string): string {
  return crypto.createHmac("sha256", signingKey(pin)).update(data).digest("base64url");
}

// Hash first so timingSafeEqual gets equal-length buffers.
function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function checkSitePin(pin: string): boolean {
  const expected = getSitePin();
  return expected !== null && safeEqual(pin, expected);
}

/** Cookie value: "<expiry seconds>.<signature>". */
export function createSiteToken(): string {
  const pin = getSitePin();
  if (!pin) throw new Error("SITE_PIN is not set.");
  const exp = String(Math.floor(Date.now() / 1000) + SITE_MAX_AGE_SECONDS);
  return `${exp}.${hmac(`site:${exp}`, pin)}`;
}

export function isValidSiteToken(token: string | undefined | null): boolean {
  const pin = getSitePin();
  if (!pin || !token) return false;
  const dot = token.indexOf(".");
  if (dot <= 0) return false;
  const exp = token.slice(0, dot);
  if (!/^\d+$/.test(exp) || Number(exp) * 1000 < Date.now()) return false;
  return safeEqual(token.slice(dot + 1), hmac(`site:${exp}`, pin));
}
