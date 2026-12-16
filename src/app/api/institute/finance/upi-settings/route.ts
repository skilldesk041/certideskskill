import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import {
  getInstitutePaymentSettingsById,
  updateInstitutePaymentSettings,
} from "@/services/institute-ops.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

const upiSettingsSchema = z.object({
  upiId: z.string().trim().min(5, "Valid UPI ID is required.").max(120),
  upiDisplayName: z.string().trim().min(2, "Display name is required.").max(120),
  whatsappNumber: z.string().trim().min(8, "WhatsApp number is required.").max(20),
});

export async function GET() {
  try {
    const actor = await requireSessionUser("institute");
    const institute = await resolveAuthorizedInstitute(actor);
    const settings = await getInstitutePaymentSettingsById(institute.id);
    return jsonOk({ settings });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const body: unknown = await request.json().catch(() => null);
    const parsed = upiSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid UPI settings."
      );
    }
    const settings = await updateInstitutePaymentSettings(actor, parsed.data);
    return jsonOk({ settings });
  } catch (error) {
    return handleApiError(error);
  }
}
