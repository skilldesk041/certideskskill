import { NextRequest, NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError } from "@/lib/utils/api-response";
import { proxyVoiceAiRequest } from "@/services/voice-ai.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function forward(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> },
  method: "GET" | "POST"
) {
  try {
    const actor = await requireSessionUser("super_admin");
    const { path } = await context.params;
    const encoded = path.map((s) => encodeURIComponent(s)).join("/");
    const init: RequestInit = { method };
    if (method === "POST") {
      const body = await req.json().catch(() => ({}));
      init.body = JSON.stringify(body);
    }
    const res = await proxyVoiceAiRequest(
      actor,
      `/api/v1/automation/${encoded}${req.nextUrl.search}`,
      init
    );
    return NextResponse.json(res.body, { status: res.status });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, "GET");
}
export async function POST(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return forward(req, ctx, "POST");
}
