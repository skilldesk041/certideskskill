import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";
import { getAuthReconciliationSummary } from "@/services/ghost-data/auth-reconciliation.service";

export async function GET() {
  try {
    await requireSessionUser("super_admin");
    const summary = await getAuthReconciliationSummary();
    return jsonOk({ summary });
  } catch (error) {
    return handleApiError(error);
  }
}
