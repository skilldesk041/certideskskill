import { NextRequest, NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError } from "@/lib/utils/api-response";
import { proxyVoiceAiRequest } from "@/services/voice-ai.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_ROOTS = new Set([
  "agents",
  "conversation-rules",
  "knowledge-base",
  "simulations",
  "test-scenarios",
  "session-history",
  "usage",
]);

function buildTargetPath(segments: string[], search: string): string | null {
  const root = segments[0];
  if (!root || !ALLOWED_ROOTS.has(root)) {
    return null;
  }
  const encoded = segments.map((s) => encodeURIComponent(s)).join("/");
  return `/api/v1/${encoded}${search}`;
}

async function handleProxy(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> },
  method: "GET" | "POST" | "PATCH" | "DELETE"
) {
  try {
    const actor = await requireSessionUser("super_admin");
    const { path } = await context.params;
    const target = buildTargetPath(path, req.nextUrl.search);
    if (!target) {
      return NextResponse.json(
        { ok: false, error: { code: "FORBIDDEN_PATH", message: "Studio path not allowed." } },
        { status: 403 }
      );
    }
    const init: RequestInit = { method };
    if (method === "POST" || method === "PATCH") {
      const body = await req.json().catch(() => ({}));
      init.body = JSON.stringify(body);
    }
    const res = await proxyVoiceAiRequest(actor, target, init);
    return NextResponse.json(res.body, { status: res.status });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return handleProxy(req, ctx, "GET");
}
export async function POST(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return handleProxy(req, ctx, "POST");
}
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return handleProxy(req, ctx, "PATCH");
}
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return handleProxy(req, ctx, "DELETE");
}
