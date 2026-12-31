import { getServerEnv } from "@/config/env.server";
import { AuthError, requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";
import { createVoiceAiDevToken } from "@/services/voice-ai.service";

export async function GET() {
  try {
    const actor = await requireSessionUser("super_admin");
    const env = getServerEnv();
    if (env.NODE_ENV === "production" || !env.VOICE_AI_DEV_AUTH_SECRET) {
      throw new AuthError(
        503,
        "VOICE_AI_AUTH_NOT_CONFIGURED",
        "Voice AI STT authentication is not configured in this environment."
      );
    }
    const baseUrl = env.VOICE_AI_SERVICE_URL.replace(/\/+$/, "");
    const token = createVoiceAiDevToken(actor, env.VOICE_AI_DEV_AUTH_SECRET);
    const res = await fetch(`${baseUrl}/api/v1/stt/capabilities`, {
      headers: { Authorization: `Bearer ${token}` },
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
        body?.error?.code || "STT_CAPABILITIES_FAILED",
        body?.error?.message || "Failed to load STT capabilities from backend."
      );
    }
    return jsonOk(body.data);
  } catch (error) {
    return handleApiError(error);
  }
}
