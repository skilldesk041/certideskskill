import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";
import {
  getVoiceAiDefaulterPreview,
  type EligibilityCategory,
} from "@/services/voice-ai-integration.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireSessionUser();
    const category = (req.nextUrl.searchParams.get("category") || undefined) as
      | EligibilityCategory
      | undefined;
    const limitParam = Number(req.nextUrl.searchParams.get("limit") || "25");
    const preview = await getVoiceAiDefaulterPreview(actor, {
      ...(category ? { category } : {}),
      limit: Number.isFinite(limitParam) ? limitParam : 25,
    });
    return jsonOk(preview);
  } catch (error) {
    return handleApiError(error);
  }
}
