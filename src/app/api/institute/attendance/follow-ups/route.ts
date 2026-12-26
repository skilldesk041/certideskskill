import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import {
  createAttendanceFollowUpSchema,
  updateAttendanceFollowUpSchema,
} from "@/lib/validation/attendance";
import {
  createAttendanceFollowUp,
  listAttendanceFollowUps,
  updateAttendanceFollowUp,
} from "@/services/attendance.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get("status");
    const status =
      statusParam === "pending" || statusParam === "resolved" ? statusParam : undefined;
    const followUps = await listAttendanceFollowUps(actor, { status });
    return jsonOk({ followUps });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const body: unknown = await request.json().catch(() => null);
    const parsed = createAttendanceFollowUpSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid follow-up payload."
      );
    }
    const followUp = await createAttendanceFollowUp(actor, parsed.data);
    return jsonOk({ followUp });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const body: unknown = await request.json().catch(() => null);
    const parsed = updateAttendanceFollowUpSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid follow-up update payload."
      );
    }
    const followUp = await updateAttendanceFollowUp(actor, parsed.data);
    return jsonOk({ followUp });
  } catch (error) {
    return handleApiError(error);
  }
}
