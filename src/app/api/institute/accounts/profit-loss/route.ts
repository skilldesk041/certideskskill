import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { getInstituteProfitLossReport } from "@/services/institute-finance.service";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const { searchParams } = new URL(request.url);
    const startDate = searchParams.get("startDate") ?? undefined;
    const endDate = searchParams.get("endDate") ?? undefined;
    const report = await getInstituteProfitLossReport(actor, {
      ...(startDate ? { startDate } : {}),
      ...(endDate ? { endDate } : {}),
    });
    return jsonOk(report);
  } catch (error) {
    return handleApiError(error);
  }
}
