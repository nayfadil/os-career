import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import * as client from "openid-client";
import {
  OIDC_TX_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  getGoogleAuthServerConfig,
  sealEncryptedPayload,
  unsealEncryptedPayload,
  validateGoogleIdTokenClaims,
} from "@/lib/authSession";
import type { OidcTransactionData, SealedSessionData } from "@/lib/authSession";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const cfg = getGoogleAuthServerConfig();
  if (!cfg.enabled) {
    return NextResponse.redirect(new URL("/sources?auth=unconfigured", cfg.baseUrl));
  }

  const errorParam = request.nextUrl.searchParams.get("error");
  if (errorParam) {
    const deniedResp = NextResponse.redirect(new URL("/sources?auth=denied", cfg.baseUrl));
    deniedResp.cookies.delete(OIDC_TX_COOKIE_NAME);
    return deniedResp;
  }

  const cookieStore = await cookies();
  const rawTx = cookieStore.get(OIDC_TX_COOKIE_NAME)?.value ?? "";
  const tx = rawTx ? unsealEncryptedPayload<OidcTransactionData>(rawTx, cfg.sessionSecret) : null;
  const nowSec = Math.floor(Date.now() / 1000);

  if (!tx || tx.expiresAt <= nowSec) {
    const expiredResp = NextResponse.redirect(new URL("/sources?auth=expired", cfg.baseUrl));
    expiredResp.cookies.delete(OIDC_TX_COOKIE_NAME);
    return expiredResp;
  }

  try {
    const oidcConfig = await client.discovery(
      new URL("https://accounts.google.com"),
      cfg.clientId,
      cfg.clientSecret
    );

    const callbackUrl = new URL(request.nextUrl.pathname + request.nextUrl.search, cfg.baseUrl);
    const tokenSet = await client.authorizationCodeGrant(oidcConfig, callbackUrl, {
      pkceCodeVerifier: tx.codeVerifier,
      expectedState: tx.state,
      expectedNonce: tx.nonce,
      idTokenExpected: true,
    });

    const claims = tokenSet.claims();
    if (!claims) {
      throw new Error("Missing OIDC ID token claims.");
    }

    const user = validateGoogleIdTokenClaims(
      claims as Record<string, unknown>,
      cfg.clientId,
      tx.nonce,
      nowSec
    );

    const session: SealedSessionData = {
      user,
      issuedAt: nowSec,
      expiresAt: nowSec + SESSION_TTL_SECONDS,
    };

    const sealedSession = sealEncryptedPayload(session, cfg.sessionSecret);
    const response = NextResponse.redirect(new URL("/sources?auth=signed-in", cfg.baseUrl));
    response.cookies.set(SESSION_COOKIE_NAME, sealedSession, {
      httpOnly: true,
      sameSite: "lax",
      secure: cfg.baseUrl.startsWith("https://"),
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });
    response.cookies.delete(OIDC_TX_COOKIE_NAME);
    return response;
  } catch {
    const failResp = NextResponse.redirect(new URL("/sources?auth=failed", cfg.baseUrl));
    failResp.cookies.delete(OIDC_TX_COOKIE_NAME);
    return failResp;
  }
}
