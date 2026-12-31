import {
  handleWorkspaceDelete,
  handleWorkspaceGet,
  handleWorkspacePut,
} from "@/lib/server/workspaceRouteHandler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  return handleWorkspaceGet(request);
}

export async function PUT(request: Request) {
  return handleWorkspacePut(request);
}

export async function DELETE(request: Request) {
  return handleWorkspaceDelete(request);
}
