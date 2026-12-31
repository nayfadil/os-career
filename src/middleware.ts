import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  STATIC_SESSION_COOKIE_NAME,
  getStaticAuthConfig,
  verifyStaticSessionToken,
} from "@/lib/staticAuth";

function isPublicAssetOrAuthPath(pathname: string): boolean {
  if (
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico" ||
    pathname === "/icon.svg" ||
    pathname.startsWith("/api/auth/static/")
  ) {
    return true;
  }
  return false;
}

export async function middleware(request: NextRequest) {
  const config = getStaticAuthConfig();
  if (!config.enabled) {
    return NextResponse.next();
  }

  const { pathname } = request.nextUrl;
  if (isPublicAssetOrAuthPath(pathname)) {
    return NextResponse.next();
  }

  const cookieVal = request.cookies.get(STATIC_SESSION_COOKIE_NAME)?.value ?? "";
  const session = cookieVal ? await verifyStaticSessionToken(cookieVal, config) : null;

  if (pathname === "/login") {
    if (session) {
      return NextResponse.redirect(new URL("/", request.url));
    }
    return NextResponse.next();
  }

  if (!session) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { ok: false, error: "Static login required." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }
    const loginUrl = new URL("/login", request.url);
    if (pathname && pathname !== "/" && pathname.startsWith("/") && !pathname.startsWith("//")) {
      loginUrl.searchParams.set("next", pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
