import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";
import { getInstituteReconciliationReport } from "@/services/ghost-data/institute-reconciliation.service";

export async function GET(request: NextRequest) {
  try {
    await requireSessionUser("super_admin");
    const instituteId = request.nextUrl.searchParams.get("instituteId");
    if (!instituteId) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        "instituteId query parameter is required."
      );
    }
    const report = await getInstituteReconciliationReport(instituteId);
    return jsonOk({ report });
  } catch (error) {
    return handleApiError(error);
  }
}
