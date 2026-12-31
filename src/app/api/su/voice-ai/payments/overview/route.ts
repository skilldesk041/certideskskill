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
        "Voice AI payment authentication is not configured in this environment."
      );
    }
    const baseUrl = env.VOICE_AI_SERVICE_URL.replace(/\/+$/, "");
    const headers = {
      Authorization: `Bearer ${createVoiceAiDevToken(actor, env.VOICE_AI_DEV_AUTH_SECRET)}`,
    };
    const [summaryRes, providersRes, receiptsRes] = await Promise.all([
      fetch(`${baseUrl}/api/v1/payments/summary`, { headers, cache: "no-store" }),
      fetch(`${baseUrl}/api/v1/payments/providers`, { headers, cache: "no-store" }),
      fetch(`${baseUrl}/api/v1/payments/receipts`, { headers, cache: "no-store" }),
    ]);

    const parse = async (res: Response) => {
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: unknown;
      } | null;
      return res.ok && json?.ok ? json.data : null;
    };

    return jsonOk({
      summary: await parse(summaryRes),
      providers: await parse(providersRes),
      receipts: await parse(receiptsRes),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
