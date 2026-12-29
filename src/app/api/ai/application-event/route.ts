import { handleAiApplicationEventRequest } from "@/lib/server/aiRouteHandler";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleAiApplicationEventRequest(request);
}
