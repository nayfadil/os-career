import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  SESSION_COOKIE_NAME,
  getGoogleAuthServerConfig,
  unsealEncryptedPayload,
} from "@/lib/authSession";
import type { SealedSessionData } from "@/lib/authSession";
import { getAiServerConfig, getRemainingDailyQuota } from "@/lib/server/aiClient";

export const dynamic = "force-dynamic";

export async function GET() {
  const aiCfg = getAiServerConfig();
  const authCfg = getGoogleAuthServerConfig();
  let remainingToday: number | null = null;

  if (authCfg.enabled) {
    const cookieStore = await cookies();
    const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value ?? "";
    const session = raw ? unsealEncryptedPayload<SealedSessionData>(raw, authCfg.sessionSecret) : null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (session && session.expiresAt > nowSec && session.user?.ownerKey) {
      remainingToday = getRemainingDailyQuota(session.user.ownerKey, aiCfg).ownerRemaining;
    }
  }

  // Never expose API keys, endpoints, or internal headers to the browser
  return NextResponse.json(
    {
      fitEnabled: aiCfg.aiEnabled && aiCfg.configured && process.env.AI_JOB_FIT_ENABLED === "true",
      aiEnabled: aiCfg.aiEnabled,
      emailAnalysisEnabled: aiCfg.emailAnalysisEnabled,
      configured: aiCfg.configured,
      dailyRequestLimit: aiCfg.dailyRequestLimit,
      remainingToday,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
