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
        "Voice AI telephony authentication is not configured in this environment."
      );
    }
    const baseUrl = env.VOICE_AI_SERVICE_URL.replace(/\/+$/, "");
    const headers = {
      Authorization: `Bearer ${createVoiceAiDevToken(actor, env.VOICE_AI_DEV_AUTH_SECRET)}`,
    };
    const [providersRes, healthRes, callsRes, complianceRes] = await Promise.all([
      fetch(`${baseUrl}/api/v1/telephony/providers`, { headers, cache: "no-store" }),
      fetch(`${baseUrl}/api/v1/telephony/health`, { headers, cache: "no-store" }),
      fetch(`${baseUrl}/api/v1/telephony/calls`, { headers, cache: "no-store" }),
      fetch(`${baseUrl}/api/v1/telephony/compliance`, { headers, cache: "no-store" }),
    ]);

    const parseData = async (res: Response) => {
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: unknown;
      } | null;
      return res.ok && json?.ok ? json.data : null;
    };

    return jsonOk({
      providers: await parseData(providersRes),
      health: await parseData(healthRes),
      calls: await parseData(callsRes),
      compliance: await parseData(complianceRes),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
