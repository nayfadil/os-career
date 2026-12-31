import { NextResponse } from "next/server";
import {
  STATIC_SESSION_COOKIE_NAME,
  createStaticSessionToken,
  getStaticAuthConfig,
  verifyStaticLoginCredentials,
} from "@/lib/staticAuth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const config = getStaticAuthConfig();
  if (!config.enabled) {
    return NextResponse.json(
      { ok: true, enabled: false },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  let body: { username?: unknown; password?: unknown };
  try {
    body = (await request.json()) as { username?: unknown; password?: unknown };
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid request body." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const username = typeof body.username === "string" ? body.username : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!username.trim() || !password.trim()) {
    return NextResponse.json(
      { ok: false, error: "Username and daily password are required." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const verification = await verifyStaticLoginCredentials(username, password, config);
  if (!verification.valid) {
    return NextResponse.json(
      {
        ok: false,
        error: "Invalid username or daily password. Run `pnpm gen:password` to generate today's password.",
      },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const token = await createStaticSessionToken(
    config.username,
    verification.targetDatePlusOne,
    config
  );

  const response = NextResponse.json(
    {
      ok: true,
      username: config.username,
      validForDatePlusOne: verification.targetDatePlusOne,
    },
    { headers: { "Cache-Control": "no-store" } }
  );

  response.cookies.set(STATIC_SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && request.url.startsWith("https://"),
    path: "/",
    maxAge: 60 * 60 * 12,
  });

  return response;
}
