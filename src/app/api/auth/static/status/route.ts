import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  STATIC_SESSION_COOKIE_NAME,
  getStaticAuthConfig,
  verifyStaticSessionToken,
} from "@/lib/staticAuth";

export const dynamic = "force-dynamic";

export async function GET() {
  const config = getStaticAuthConfig();
  if (!config.enabled) {
    return NextResponse.json(
      { enabled: false, authenticated: true, username: null, timeZone: config.timeZone },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(STATIC_SESSION_COOKIE_NAME)?.value ?? "";
  const session = token ? await verifyStaticSessionToken(token, config) : null;

  return NextResponse.json(
    {
      enabled: true,
      authenticated: Boolean(session),
      username: session?.u ?? null,
      timeZone: config.timeZone,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
