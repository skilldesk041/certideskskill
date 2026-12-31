import { z } from "zod";
import { getServerEnv } from "@/config/env.server";
import { AuthError, requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";
import { createVoiceAiDevToken } from "@/services/voice-ai.service";

const synthesizeSchema = z.object({
  text: z.string().min(1).max(4000),
  provider: z.string().max(64).optional(),
  allow_cache: z.boolean().default(true),
  voice_config: z
    .object({
      voice_id: z.string().optional(),
      language: z.string().default("hinglish"),
      speed: z.number().min(0.5).max(2.0).default(1.0),
      pitch: z.number().min(-10).max(10).default(0),
      volume: z.number().min(0.1).max(2.0).default(1.0),
      pause_ms: z.number().int().min(0).max(2000).default(250),
      output_format: z.enum(["wav", "pcm16", "mp3", "opus"]).default("wav"),
      sample_rate_hz: z.number().int().min(8000).max(48000).default(16000),
    })
    .optional(),
});

export async function POST(request: Request) {
  try {
    const actor = await requireSessionUser("super_admin");
    const env = getServerEnv();
    if (env.NODE_ENV === "production" || !env.VOICE_AI_DEV_AUTH_SECRET) {
      throw new AuthError(
        503,
        "VOICE_AI_AUTH_NOT_CONFIGURED",
        "Voice AI TTS authentication is not configured in this environment."
      );
    }
    const payload = synthesizeSchema.parse(await request.json());
    const baseUrl = env.VOICE_AI_SERVICE_URL.replace(/\/+$/, "");
    const token = createVoiceAiDevToken(actor, env.VOICE_AI_DEV_AUTH_SECRET);
    const res = await fetch(`${baseUrl}/api/v1/tts/synthesize`, {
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
        body?.error?.code || "TTS_SYNTHESIZE_FAILED",
        body?.error?.message || "Speech synthesis failed."
      );
    }
    return jsonOk(body.data);
  } catch (error) {
    return handleApiError(error);
  }
}
