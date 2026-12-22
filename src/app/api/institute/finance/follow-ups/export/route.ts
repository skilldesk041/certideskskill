import { NextRequest, NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { exportFeeFollowUpReportCsv } from "@/services/fee-followup.service";
import { handleApiError } from "@/lib/utils/api-response";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const sp = request.nextUrl.searchParams;
    const csv = await exportFeeFollowUpReportCsv(actor, {
      tab: sp.get("tab") ?? undefined,
      search: sp.get("search") ?? undefined,
      course: sp.get("course") ?? undefined,
      batch: sp.get("batch") ?? undefined,
      month: sp.get("month") ?? undefined,
    });
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="fee-followups-${sp.get("month") || "report"}.csv"`,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
