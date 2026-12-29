import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { getDailyAttendanceOverview } from "@/services/attendance.service";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const { searchParams } = new URL(request.url);
    const data = await getDailyAttendanceOverview(actor, {
      date: searchParams.get("date") ?? undefined,
      courseId: searchParams.get("courseId") ?? undefined,
      batchId: searchParams.get("batchId") ?? undefined,
    });
    return jsonOk(data);
  } catch (error) {
    return handleApiError(error);
  }
}
