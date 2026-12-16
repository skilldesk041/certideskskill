import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { getInstituteDeletionImpactPreview } from "@/services/ghost-data/institute-cascade.service";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireSessionUser("super_admin");
    const { id } = await context.params;
    const preview = await getInstituteDeletionImpactPreview(id);
    return jsonOk({ preview });
  } catch (error) {
    return handleApiError(error);
  }
}
