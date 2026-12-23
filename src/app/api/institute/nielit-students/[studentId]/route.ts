import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { getNielitStudentDetail } from "@/services/nielit.service";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ studentId: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { studentId } = await context.params;
    const detail = await getNielitStudentDetail(actor, studentId);
    return jsonOk(detail);
  } catch (error) {
    return handleApiError(error);
  }
}
