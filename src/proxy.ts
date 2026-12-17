import { NextResponse, type NextRequest } from "next/server";

// There is no sign-in and no PIN: old links to the sign-in, sign-up and
// dashboard pages (and /try, /pin) go straight to the logbook maker on the
// home page.
export default function proxy(request: NextRequest) {
  return NextResponse.redirect(new URL("/", request.url));
}

export const config = {
  matcher: ["/dashboard/:path*", "/onboarding", "/login", "/signup", "/try", "/pin"],
};
