import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";
import { createVoiceAiDevSession } from "@/services/voice-ai.service";

const createSessionSchema = z.object({
  purpose: z.string().min(1).max(64).optional(),
  instituteId: z.string().min(1).max(128).optional(),
});

export async function POST(request: Request) {
  try {
    const actor = await requireSessionUser("super_admin");
    const body = createSessionSchema.parse(await request.json().catch(() => ({})));
    const result = await createVoiceAiDevSession(actor, body);
    return jsonOk(result, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
