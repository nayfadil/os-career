import { handleFit } from "@/lib/server/fitRoute";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  return handleFit(request);
}
