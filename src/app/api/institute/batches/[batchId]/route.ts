import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { deleteBatchSchema, updateBatchSchema } from "@/lib/validation/academic";
import {
  deleteBatch,
  getBatchById,
  getBatchRoster,
  updateBatch,
} from "@/services/academic.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ batchId: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { batchId } = await context.params;
    if (request.nextUrl.searchParams.get("roster") === "1") {
      return jsonOk(await getBatchRoster(actor, batchId));
    }
    const batch = await getBatchById(actor, batchId);
    return jsonOk({ batch });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ batchId: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { batchId } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    const parsed = updateBatchSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid batch update payload."
      );
    }
    const batch = await updateBatch(actor, batchId, parsed.data);
    return jsonOk({ batch });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ batchId: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { batchId } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    const parsed = deleteBatchSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Deletion reason is required."
      );
    }
    const result = await deleteBatch(actor, batchId, parsed.data);
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
