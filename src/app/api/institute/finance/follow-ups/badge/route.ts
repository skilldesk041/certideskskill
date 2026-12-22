import { requireSessionUser } from "@/lib/security/session";
import { getFeeFollowUpBadgeCount } from "@/services/fee-followup.service";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";

export async function GET() {
  try {
    const actor = await requireSessionUser("institute");
    const count = await getFeeFollowUpBadgeCount(actor);
    return jsonOk({ count });
  } catch (error) {
    return handleApiError(error);
  }
}
