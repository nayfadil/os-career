import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  SESSION_COOKIE_NAME,
  getGoogleAuthServerConfig,
  unsealEncryptedPayload,
} from "@/lib/authSession";
import type { SealedSessionData } from "@/lib/authSession";
import type { AuthSessionResponse } from "@/types/career";

export const dynamic = "force-dynamic";

export async function GET() {
  const cfg = getGoogleAuthServerConfig();
  const baseHeaders = { "Cache-Control": "no-store" };

  if (!cfg.enabled) {
    const body: AuthSessionResponse = {
      configured: false,
      authenticated: false,
      user: null,
      googleClientIdConfigured: cfg.publicClientIdConfigured,
    };
    return NextResponse.json(body, { headers: baseHeaders });
  }

  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value ?? "";
  const session = raw ? unsealEncryptedPayload<SealedSessionData>(raw, cfg.sessionSecret) : null;
  const nowSec = Math.floor(Date.now() / 1000);

  if (!session || session.expiresAt <= nowSec || !session.user?.ownerKey) {
    const body: AuthSessionResponse = {
      configured: true,
      authenticated: false,
      user: null,
      googleClientIdConfigured: cfg.publicClientIdConfigured,
    };
    return NextResponse.json(body, { headers: baseHeaders });
  }

  // Never expose provider access/refresh/ID tokens in the app session response
  const body: AuthSessionResponse = {
    configured: true,
    authenticated: true,
    user: {
      ownerKey: session.user.ownerKey,
      issuer: session.user.issuer,
      subject: session.user.subject,
      email: session.user.email,
      name: session.user.name,
    },
    googleClientIdConfigured: cfg.publicClientIdConfigured,
  };
  return NextResponse.json(body, { headers: baseHeaders });
}
