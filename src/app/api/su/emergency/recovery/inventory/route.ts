import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { getInstituteDataInventory } from "@/services/emergency-ops.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireSessionUser("super_admin");
    const { searchParams } = new URL(request.url);
    const instituteId = searchParams.get("instituteId")?.trim();
    if (!instituteId) {
      return jsonError(400, "VALIDATION_ERROR", "instituteId is required.");
    }
    const inventory = await getInstituteDataInventory(actor, instituteId);
    return jsonOk(inventory);
  } catch (error) {
    return handleApiError(error);
  }
}
