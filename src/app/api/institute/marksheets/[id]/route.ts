import { NextRequest } from "next/server";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { hasStaffPermission } from "@/lib/security/permissions";
import { AuthError, requireSessionUser } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    if (!hasStaffPermission(actor, "exams:write")) {
      throw new AuthError(403, "FORBIDDEN", "Missing exams:write permission.");
    }
    const institute = await resolveAuthorizedInstitute(actor);
    const { id } = await context.params;
    const ref = getAdminFirestore().collection("marksheets").doc(id);
    const snap = await ref.get();
    const data = snap.data() as { instituteId?: string } | undefined;
    if (!snap.exists || !data) {
      throw new AuthError(404, "MARKSHEET_NOT_FOUND", "Marksheet not found.");
    }
    if (data.instituteId !== institute.id) {
      throw new AuthError(403, "FORBIDDEN", "Access denied.");
    }
    await ref.delete();
    return jsonOk({ deleted: true });
  } catch (error) {
    return handleApiError(error);
  }
}
