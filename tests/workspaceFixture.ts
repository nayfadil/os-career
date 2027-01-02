import { createStaticSessionToken, generateDailyPassword, getStaticAuthConfig, STATIC_SESSION_COOKIE_NAME } from "../src/lib/staticAuth.ts";

export const adminEnv = { STATIC_AUTH_SALT: "synthetic-workspace-test-only" };
export async function adminRequest(init: RequestInit = {}, version = "new") {
  const cfg = getStaticAuthConfig(adminEnv);
  const { targetDatePlusOne } = await generateDailyPassword(cfg);
  const token = await createStaticSessionToken(cfg.username, targetDatePlusOne, cfg);
  return new Request("http://localhost:3000/api/workspace", {
    ...init,
    headers: { ...init.headers, Cookie: STATIC_SESSION_COOKIE_NAME + "=" + token,
      "X-Workspace": "admin/guest", "If-Match": version },
  });
}
