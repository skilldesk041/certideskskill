import { NextRequest, NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError } from "@/lib/utils/api-response";
import { proxyVoiceAiRequest } from "@/services/voice-ai.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ conversationId: string }> }
) {
  try {
    const actor = await requireSessionUser("super_admin");
    const { conversationId } = await context.params;
    const body = await req.json().catch(() => ({}));
    const res = await proxyVoiceAiRequest(
      actor,
      `/api/v1/conversations/${encodeURIComponent(conversationId)}/messages`,
      {
        method: "POST",
        body: JSON.stringify(body),
      }
    );
    return NextResponse.json(res.body, { status: res.status });
  } catch (error) {
    return handleApiError(error);
  }
}
