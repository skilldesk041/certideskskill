import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";
import { getVoiceAiStudentIntegrationBundle } from "@/services/voice-ai-integration.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ studentId: string }> }
) {
  try {
    const actor = await requireSessionUser();
    const { studentId } = await context.params;
    const bundle = await getVoiceAiStudentIntegrationBundle(actor, studentId);
    return jsonOk(bundle);
  } catch (error) {
    return handleApiError(error);
  }
}
