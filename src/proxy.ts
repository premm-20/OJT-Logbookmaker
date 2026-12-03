import { NextResponse, type NextRequest } from "next/server";
import { isValidSiteToken, SITE_COOKIE } from "@/lib/auth/site-pin";

// Old links to the removed sign-in, sign-up and dashboard pages (and /try).
const OLD_PAGES = /^\/(dashboard(\/.*)?|onboarding|login|signup|try)$/;

/**
 * Every page and API needs the site PIN first (see /pin). Without a valid
 * PIN cookie, pages go to the PIN screen and APIs answer 401.
 */
export default function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (!isValidSiteToken(request.cookies.get(SITE_COOKIE)?.value)) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Enter the site PIN first." }, { status: 401 });
    }
    const url = new URL("/pin", request.url);
    const next = OLD_PAGES.test(pathname) ? "/" : pathname + search;
    if (next !== "/") url.searchParams.set("next", next);
    return NextResponse.redirect(url);
  }

  if (OLD_PAGES.test(pathname)) return NextResponse.redirect(new URL("/", request.url));
  return NextResponse.next();
}

export const config = {
  // Everything except the PIN screen, its API and Next's own files.
  matcher: ["/((?!_next/|favicon\\.ico$|pin$|api/pin$).*)"],
};
