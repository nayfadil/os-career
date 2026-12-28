import { NextResponse } from "next/server";
import * as client from "openid-client";
import {
  OIDC_TX_COOKIE_NAME,
  OIDC_TX_TTL_SECONDS,
  getGoogleAuthServerConfig,
  sealEncryptedPayload,
} from "@/lib/authSession";
import type { OidcTransactionData } from "@/lib/authSession";

export const dynamic = "force-dynamic";

export async function GET() {
  const cfg = getGoogleAuthServerConfig();
  if (!cfg.enabled) {
    return NextResponse.redirect(new URL("/sources?auth=unconfigured", cfg.baseUrl));
  }

  try {
    const oidcConfig = await client.discovery(
      new URL("https://accounts.google.com"),
      cfg.clientId,
      cfg.clientSecret
    );

    const codeVerifier = client.randomPKCECodeVerifier();
    const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);
    const state = client.randomState();
    const nonce = client.randomNonce();

    const redirectTo = client.buildAuthorizationUrl(oidcConfig, {
      redirect_uri: cfg.callbackUrl,
      scope: "openid email profile",
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      state,
      nonce,
      prompt: "select_account",
    });

    const tx: OidcTransactionData = {
      state,
      nonce,
      codeVerifier,
      expiresAt: Math.floor(Date.now() / 1000) + OIDC_TX_TTL_SECONDS,
    };

    const sealedTx = sealEncryptedPayload(tx, cfg.sessionSecret);
    const response = NextResponse.redirect(redirectTo);
    response.cookies.set(OIDC_TX_COOKIE_NAME, sealedTx, {
      httpOnly: true,
      sameSite: "lax",
      secure: cfg.baseUrl.startsWith("https://"),
      path: "/",
      maxAge: OIDC_TX_TTL_SECONDS,
    });
    return response;
  } catch {
    return NextResponse.redirect(new URL("/sources?auth=start_failed", cfg.baseUrl));
  }
}
