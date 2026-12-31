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
        "Voice AI billing authentication is not configured in this environment."
      );
    }
    const baseUrl = env.VOICE_AI_SERVICE_URL.replace(/\/+$/, "");
    const headers = {
      Authorization: `Bearer ${createVoiceAiDevToken(actor, env.VOICE_AI_DEV_AUTH_SECRET)}`,
    };
    const [profitRes, pricingRes, invoicesRes, ledgerRes] = await Promise.all([
      fetch(`${baseUrl}/api/v1/billing/profitability`, { headers, cache: "no-store" }),
      fetch(`${baseUrl}/api/v1/billing/pricing`, { headers, cache: "no-store" }),
      fetch(`${baseUrl}/api/v1/billing/invoices`, { headers, cache: "no-store" }),
      fetch(`${baseUrl}/api/v1/billing/ledger`, { headers, cache: "no-store" }),
    ]);

    const parse = async (res: Response) => {
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: unknown;
      } | null;
      return res.ok && json?.ok ? json.data : null;
    };

    return jsonOk({
      profitability: await parse(profitRes),
      pricing: await parse(pricingRes),
      invoices: await parse(invoicesRes),
      ledger: await parse(ledgerRes),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
