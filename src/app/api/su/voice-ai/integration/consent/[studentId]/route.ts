import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";
import {
  getVoiceAiStudentIntegrationBundle,
  upsertVoiceAiConsentRecord,
  type ConsentStatus,
  type VoiceAiConsentRecord,
} from "@/services/voice-ai-integration.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ studentId: string }> }
) {
  try {
    const actor = await requireSessionUser();
    const { studentId } = await context.params;
    const bundle = await getVoiceAiStudentIntegrationBundle(actor, studentId);
    return jsonOk({ consent: bundle.consent, eligibility: bundle.eligibility });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ studentId: string }> }
) {
  try {
    const actor = await requireSessionUser();
    const { studentId } = await context.params;
    const body = (await req.json().catch(() => ({}))) as {
      authorizedAdultName?: string | null;
      relationship?: VoiceAiConsentRecord["relationship"];
      contactVerified?: boolean;
      consentStatus: ConsentStatus;
      consentSource?: string | null;
      allowedChannels?: VoiceAiConsentRecord["allowedChannels"];
      optedOut?: boolean;
      wrongNumber?: boolean;
    };
    const record = await upsertVoiceAiConsentRecord(actor, studentId, body);
    return jsonOk(record);
  } catch (error) {
    return handleApiError(error);
  }
}
