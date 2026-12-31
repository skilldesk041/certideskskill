import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";
import { getVoiceAiStatusReport } from "@/services/voice-ai.service";

export async function GET() {
  try {
    const actor = await requireSessionUser("super_admin");
    const report = await getVoiceAiStatusReport(actor);
    return jsonOk(report);
  } catch (error) {
    return handleApiError(error);
  }
}
