import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { createFollowUpSchema } from "@/lib/validation/fee-followups";
import {
  createFeeFollowUp,
  getFeeFollowUpsOverview,
} from "@/services/fee-followup.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const sp = request.nextUrl.searchParams;
    const minPending = sp.get("minPending");
    const maxPending = sp.get("maxPending");

    const data = await getFeeFollowUpsOverview(actor, {
      tab: sp.get("tab") ?? undefined,
      search: sp.get("search") ?? undefined,
      course: sp.get("course") ?? undefined,
      batch: sp.get("batch") ?? undefined,
      studentStatus: sp.get("studentStatus") ?? undefined,
      followUpStatus: sp.get("followUpStatus") ?? undefined,
      promiseStatus: sp.get("promiseStatus") ?? undefined,
      contactMethod: sp.get("contactMethod") ?? undefined,
      assignedTo: sp.get("assignedTo") ?? undefined,
      dateFrom: sp.get("dateFrom") ?? undefined,
      dateTo: sp.get("dateTo") ?? undefined,
      month: sp.get("month") ?? undefined,
      minPendingRupees:
        minPending !== null && minPending !== "" ? Number(minPending) : undefined,
      maxPendingRupees:
        maxPending !== null && maxPending !== "" ? Number(maxPending) : undefined,
      sortBy: sp.get("sortBy") ?? undefined,
      sortDir: sp.get("sortDir") === "asc" ? "asc" : "desc",
      page: sp.get("page") ? Number(sp.get("page")) : 1,
      pageSize: sp.get("pageSize") ? Number(sp.get("pageSize")) : 20,
      includeCalendar: sp.get("includeCalendar") === "1",
      includeReports: sp.get("includeReports") === "1",
    });
    return jsonOk(data);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const body: unknown = await request.json().catch(() => null);
    const parsed = createFollowUpSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid follow-up payload."
      );
    }
    const result = await createFeeFollowUp(actor, parsed.data);
    return jsonOk(result, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
