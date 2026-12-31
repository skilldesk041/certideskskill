import { z } from "zod";
import { getServerEnv } from "@/config/env.server";
import { AuthError, requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";
import { createVoiceAiDevToken } from "@/services/voice-ai.service";

const transcribeSchema = z.object({
  audio_base64: z.string().min(1),
  filename: z.string().max(128).optional(),
  content_type: z.string().max(64).optional(),
  sample_rate_hz: z.number().int().min(8000).max(48000).default(16000),
  language: z.enum(["auto", "en", "hi", "hinglish"]).default("auto"),
  provider: z.string().max(64).optional(),
  normalize_audio: z.boolean().default(true),
  session_id: z.string().max(64).optional(),
});

export async function POST(request: Request) {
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
    const payload = transcribeSchema.parse(await request.json());
    const baseUrl = env.VOICE_AI_SERVICE_URL.replace(/\/+$/, "");
    const token = createVoiceAiDevToken(actor, env.VOICE_AI_DEV_AUTH_SECRET);

    const res = await fetch(`${baseUrl}/api/v1/stt/transcribe`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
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
        body?.error?.code || "STT_TRANSCRIBE_FAILED",
        body?.error?.message || "Speech recognition failed."
      );
    }
    return jsonOk(body.data);
  } catch (error) {
    return handleApiError(error);
  }
}
