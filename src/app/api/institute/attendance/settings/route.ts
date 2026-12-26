import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { attendanceSettingsSchema } from "@/lib/validation/attendance";
import {
  getAttendanceSettings,
  saveAttendanceSettings,
} from "@/services/attendance.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

export async function GET() {
  try {
    const actor = await requireSessionUser("institute");
    const settings = await getAttendanceSettings(actor);
    return jsonOk({ settings });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const body: unknown = await request.json().catch(() => null);
    const parsed = attendanceSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid attendance settings."
      );
    }
    const settings = await saveAttendanceSettings(actor, parsed.data);
    return jsonOk({ settings });
  } catch (error) {
    return handleApiError(error);
  }
}
