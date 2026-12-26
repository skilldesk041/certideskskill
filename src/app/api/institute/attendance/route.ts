import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { markAttendanceSchema } from "@/lib/validation/attendance";
import {
  listAttendanceRecords,
  markBatchAttendance,
} from "@/services/attendance.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const { searchParams } = new URL(request.url);
    const records = await listAttendanceRecords(actor, {
      date: searchParams.get("date") ?? undefined,
      batchId: searchParams.get("batchId") ?? undefined,
      month: searchParams.get("month") ?? undefined,
      studentId: searchParams.get("studentId") ?? undefined,
      startDate: searchParams.get("startDate") ?? undefined,
      endDate: searchParams.get("endDate") ?? undefined,
    });
    return jsonOk({ records });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const body: unknown = await request.json().catch(() => null);
    const parsed = markAttendanceSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid attendance payload."
      );
    }
    const result = await markBatchAttendance(actor, parsed.data);
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
