import { requireSessionUser } from "@/lib/security/session";
import { hasStaffPermission } from "@/lib/security/permissions";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { purgeExpiredTrashTransactions } from "@/services/institute-finance.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

export async function POST() {
  try {
    const actor = await requireSessionUser("institute");
    if (!hasStaffPermission(actor, "fees:write")) {
      return jsonError(403, "FORBIDDEN", "Missing fees:write permission.");
    }
    const institute = await resolveAuthorizedInstitute(actor);
    const result = await purgeExpiredTrashTransactions(institute.id);
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
