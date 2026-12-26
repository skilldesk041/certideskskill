import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { getMonthlyAttendanceRegister } from "@/services/attendance.service";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const { searchParams } = new URL(request.url);
    const data = await getMonthlyAttendanceRegister(actor, {
      month: searchParams.get("month") ?? undefined,
      courseId: searchParams.get("courseId") ?? undefined,
      batchId: searchParams.get("batchId") ?? undefined,
      search: searchParams.get("search") ?? undefined,
    });
    return jsonOk(data);
  } catch (error) {
    return handleApiError(error);
  }
}
