import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";
import {
  createVoiceAiActionProposal,
  listVoiceAiActionProposals,
  type ActionProposalStatus,
  type ActionProposalType,
} from "@/services/voice-ai-integration.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireSessionUser();
    const status = (req.nextUrl.searchParams.get("status") || undefined) as
      | ActionProposalStatus
      | undefined;
    const items = await listVoiceAiActionProposals(actor, status ? { status } : {});
    return jsonOk(items);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireSessionUser();
    const body = (await req.json().catch(() => ({}))) as {
      studentId: string;
      conversationId?: string | null;
      actionType: ActionProposalType;
      proposedValues?: Record<string, unknown>;
      idempotencyKey?: string | null;
    };
    const proposal = await createVoiceAiActionProposal(actor, {
      studentId: body.studentId,
      conversationId: body.conversationId ?? null,
      actionType: body.actionType,
      proposedValues: body.proposedValues ?? {},
      idempotencyKey: body.idempotencyKey ?? null,
    });
    return jsonOk(proposal, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
