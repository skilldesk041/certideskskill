import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";
import { cancelVoiceAiDevSession } from "@/services/voice-ai.service";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ sessionId: string }> }
) {
  try {
    const actor = await requireSessionUser("super_admin");
    const { sessionId } = await context.params;
    const session = await cancelVoiceAiDevSession(actor, sessionId);
    return jsonOk(session);
  } catch (error) {
    return handleApiError(error);
  }
}
