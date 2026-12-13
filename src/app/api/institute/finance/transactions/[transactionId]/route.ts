import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import {
  restoreFeeTransaction,
  softDeleteFeeTransaction,
} from "@/services/institute-finance.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

const deleteSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(4, "Deletion reason is required (min 4 characters).")
    .max(500),
});

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ transactionId: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { transactionId } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    const parsed = deleteSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Deletion reason is required."
      );
    }
    const result = await softDeleteFeeTransaction(
      actor,
      transactionId,
      parsed.data.reason
    );
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(
  _request: NextRequest,
  context: { params: Promise<{ transactionId: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { transactionId } = await context.params;
    const result = await restoreFeeTransaction(actor, transactionId);
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
