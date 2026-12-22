import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { updatePromiseSchema } from "@/lib/validation/fee-followups";
import { updatePaymentPromise } from "@/services/fee-followup.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { id } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    const parsed = updatePromiseSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid promise update payload."
      );
    }
    const result = await updatePaymentPromise(actor, id, parsed.data);
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
