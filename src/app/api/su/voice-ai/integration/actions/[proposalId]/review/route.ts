import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";
import { reviewVoiceAiActionProposal } from "@/services/voice-ai-integration.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ proposalId: string }> }
) {
  try {
    const actor = await requireSessionUser();
    const { proposalId } = await context.params;
    const body = (await req.json().catch(() => ({}))) as {
      status: "approved" | "rejected";
      reviewNote?: string;
    };
    const updated = await reviewVoiceAiActionProposal(actor, proposalId, {
      status: body.status === "approved" ? "approved" : "rejected",
      ...(body.reviewNote ? { reviewNote: body.reviewNote } : {}),
    });
    return jsonOk(updated);
  } catch (error) {
    return handleApiError(error);
  }
}
