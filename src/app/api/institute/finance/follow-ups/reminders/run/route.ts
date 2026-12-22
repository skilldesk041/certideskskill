import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { hasStaffPermission } from "@/lib/security/permissions";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { runDueFeeFollowUpReminders } from "@/services/fee-followup.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

/**
 * Trigger due/upcoming/missed fee follow-up & payment promise reminders.
 * Protected by either CRON_SECRET header (for scheduled jobs) or authenticated institute admin.
 */
export async function POST(request: NextRequest) {
  try {
    const cronSecret = process.env.CRON_SECRET;
    const authHeader = request.headers.get("authorization");
    if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
      const result = await runDueFeeFollowUpReminders();
      return jsonOk(result);
    }

    const actor = await requireSessionUser("institute");
    if (
      !hasStaffPermission(actor, "fee_followups:manage_reminders") &&
      !hasStaffPermission(actor, "fees:write")
    ) {
      return jsonError(403, "FORBIDDEN", "Missing reminder management permission.");
    }
    const institute = await resolveAuthorizedInstitute(actor);
    const result = await runDueFeeFollowUpReminders(institute.id);
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
