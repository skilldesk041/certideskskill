import { z } from "zod";
import { getServerEnv } from "@/config/env.server";
import { AuthError, requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";
import { createVoiceAiDevToken } from "@/services/voice-ai.service";

const stopSchema = z.object({
  scope: z.enum(["global", "institute", "provider"]).default("global"),
  target_id: z.string().max(128).optional(),
  reason: z.string().max(256).default("Manual emergency stop from dashboard."),
});

export async function POST(request: Request) {
  try {
    const actor = await requireSessionUser("super_admin");
    const env = getServerEnv();
    if (env.NODE_ENV === "production" || !env.VOICE_AI_DEV_AUTH_SECRET) {
      throw new AuthError(
        503,
        "VOICE_AI_AUTH_NOT_CONFIGURED",
        "Voice AI telephony authentication is not configured in this environment."
      );
    }
    const payload = stopSchema.parse(await request.json().catch(() => ({})));
    const baseUrl = env.VOICE_AI_SERVICE_URL.replace(/\/+$/, "");
    const res = await fetch(`${baseUrl}/api/v1/telephony/emergency-stop`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${createVoiceAiDevToken(actor, env.VOICE_AI_DEV_AUTH_SECRET)}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    });
    const body = (await res.json().catch(() => null)) as {
      ok?: boolean;
      data?: Record<string, unknown>;
      error?: { code?: string; message?: string };
    } | null;
    if (!res.ok || !body?.ok || !body.data) {
      throw new AuthError(
        res.status >= 400 ? res.status : 502,
        body?.error?.code || "EMERGENCY_STOP_FAILED",
        body?.error?.message || "Failed to trigger emergency stop."
      );
    }
    return jsonOk(body.data);
  } catch (error) {
    return handleApiError(error);
  }
}
