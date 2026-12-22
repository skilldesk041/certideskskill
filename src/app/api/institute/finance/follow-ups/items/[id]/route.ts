import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { updateFollowUpTaskSchema } from "@/lib/validation/fee-followups";
import { updateFollowUpTask } from "@/services/fee-followup.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { id } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    const parsed = updateFollowUpTaskSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid follow-up update payload."
      );
    }
    const result = await updateFollowUpTask(actor, id, parsed.data);
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
