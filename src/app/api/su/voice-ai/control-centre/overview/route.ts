import { getServerEnv } from "@/config/env.server";
import { AuthError, requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";
import { createVoiceAiDevToken } from "@/services/voice-ai.service";

export async function GET(request: Request) {
  try {
    const actor = await requireSessionUser("super_admin");
    const env = getServerEnv();
    if (env.NODE_ENV === "production" || !env.VOICE_AI_DEV_AUTH_SECRET) {
      throw new AuthError(
        503,
        "VOICE_AI_AUTH_NOT_CONFIGURED",
        "Voice AI Control Centre authentication is not configured in this environment."
      );
    }
    const { searchParams } = new URL(request.url);
    const dateRange = searchParams.get("date_range") || "30d";
    const environment = searchParams.get("environment") || "sandbox";

    const baseUrl = env.VOICE_AI_SERVICE_URL.replace(/\/+$/, "");
    const headers = {
      Authorization: `Bearer ${createVoiceAiDevToken(actor, env.VOICE_AI_DEV_AUTH_SECRET)}`,
    };
    const [overviewRes, incidentsRes, auditRes] = await Promise.all([
      fetch(
        `${baseUrl}/api/v1/control-centre/overview?date_range=${encodeURIComponent(dateRange)}&environment=${encodeURIComponent(environment)}`,
        { headers, cache: "no-store" }
      ),
      fetch(`${baseUrl}/api/v1/control-centre/incidents`, { headers, cache: "no-store" }),
      fetch(`${baseUrl}/api/v1/control-centre/audit-logs`, { headers, cache: "no-store" }),
    ]);

    const parse = async (res: Response) => {
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: unknown;
      } | null;
      return res.ok && json?.ok ? json.data : null;
    };

    return jsonOk({
      overview: await parse(overviewRes),
      incidents: await parse(incidentsRes),
      auditLogs: await parse(auditRes),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
