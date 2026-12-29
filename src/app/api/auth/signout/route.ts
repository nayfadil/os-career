import { NextResponse } from "next/server";
import { OIDC_TX_COOKIE_NAME, SESSION_COOKIE_NAME } from "@/lib/authSession";

export const dynamic = "force-dynamic";

export async function POST() {
  const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  response.cookies.delete(SESSION_COOKIE_NAME);
  response.cookies.delete(OIDC_TX_COOKIE_NAME);
  return response;
}
