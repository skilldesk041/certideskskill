import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { getAttendanceAnalytics } from "@/services/attendance.service";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const { searchParams } = new URL(request.url);
    const data = await getAttendanceAnalytics(actor, {
      startDate: searchParams.get("startDate") ?? undefined,
      endDate: searchParams.get("endDate") ?? undefined,
      courseId: searchParams.get("courseId") ?? undefined,
      batchId: searchParams.get("batchId") ?? undefined,
    });
    return jsonOk(data);
  } catch (error) {
    return handleApiError(error);
  }
}
