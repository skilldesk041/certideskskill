import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { getStudentAttendanceProfile } from "@/services/attendance.service";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ studentId: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { studentId } = await context.params;
    const { searchParams } = new URL(request.url);
    const data = await getStudentAttendanceProfile(actor, studentId, {
      month: searchParams.get("month") ?? undefined,
    });
    return jsonOk(data);
  } catch (error) {
    return handleApiError(error);
  }
}
