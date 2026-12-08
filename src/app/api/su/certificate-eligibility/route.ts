import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";
import {
  getCertificateEligibilitySettings,
  updateCertificateEligibilitySettings,
} from "@/services/certificate-eligibility.service";

const eligibilitySchema = z.object({
  enableDurationRestriction: z.boolean().optional(),
  allowEarlyIssuance: z.boolean().optional(),
  requireCourseCompletion: z.boolean().optional(),
  requireExamResult: z.boolean().optional(),
  requirePassingMarks: z.boolean().optional(),
  allowManualOverride: z.boolean().optional(),
});

export async function GET() {
  try {
    await requireSessionUser("super_admin");
    const settings = await getCertificateEligibilitySettings();
    return jsonOk({ settings });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const actor = await requireSessionUser("super_admin");
    const body: unknown = await request.json().catch(() => null);
    const parsed = eligibilitySchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(400, "VALIDATION_ERROR", "Invalid eligibility settings.");
    }
    const settings = await updateCertificateEligibilitySettings(actor, {
      ...(parsed.data.enableDurationRestriction !== undefined
        ? { enableDurationRestriction: parsed.data.enableDurationRestriction }
        : {}),
      ...(parsed.data.allowEarlyIssuance !== undefined
        ? { allowEarlyIssuance: parsed.data.allowEarlyIssuance }
        : {}),
      ...(parsed.data.requireCourseCompletion !== undefined
        ? { requireCourseCompletion: parsed.data.requireCourseCompletion }
        : {}),
      ...(parsed.data.requireExamResult !== undefined
        ? { requireExamResult: parsed.data.requireExamResult }
        : {}),
      ...(parsed.data.requirePassingMarks !== undefined
        ? { requirePassingMarks: parsed.data.requirePassingMarks }
        : {}),
      ...(parsed.data.allowManualOverride !== undefined
        ? { allowManualOverride: parsed.data.allowManualOverride }
        : {}),
    });
    return jsonOk({ settings });
  } catch (error) {
    return handleApiError(error);
  }
}
