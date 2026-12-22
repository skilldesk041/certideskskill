import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { getStudentFollowUpDetail } from "@/services/fee-followup.service";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ studentId: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { studentId } = await context.params;
    const data = await getStudentFollowUpDetail(actor, studentId);
    return jsonOk(data);
  } catch (error) {
    return handleApiError(error);
  }
}
