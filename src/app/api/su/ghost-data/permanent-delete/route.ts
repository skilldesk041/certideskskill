import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";
import {
  permanentlyDeleteFinding,
  permanentlyDeleteQuarantinedRecord,
} from "@/services/ghost-data/cleanup.service";

const permanentDeleteSchema = z.union([
  z.object({
    quarantineId: z.string().min(1),
    reason: z.string().min(5, "Reason must be at least 5 characters."),
    confirmationText: z.literal("PERMANENTLY DELETE"),
    operationId: z.string().min(1).optional(),
    bypassRetentionForApproved: z.boolean().optional(),
  }),
  z.object({
    findingId: z.string().min(1),
    reason: z.string().min(5, "Reason must be at least 5 characters."),
    confirmationText: z.literal("PERMANENTLY DELETE"),
    operationId: z.string().min(1).optional(),
  }),
]);

export async function POST(request: NextRequest) {
  try {
    const actor = await requireSessionUser("super_admin");
    const body: unknown = await request.json().catch(() => null);
    const parsed = permanentDeleteSchema.safeParse(body);

    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid permanent delete request."
      );
    }

    if ("quarantineId" in parsed.data) {
      const record = await permanentlyDeleteQuarantinedRecord({
        actor,
        quarantineId: parsed.data.quarantineId,
        reason: parsed.data.reason,
        confirmationText: parsed.data.confirmationText,
        ...(parsed.data.operationId !== undefined
          ? { operationId: parsed.data.operationId }
          : {}),
        ...(parsed.data.bypassRetentionForApproved !== undefined
          ? { bypassRetentionForApproved: parsed.data.bypassRetentionForApproved }
          : {}),
      });
      return jsonOk({ record });
    }

    const result = await permanentlyDeleteFinding({
      actor,
      findingId: parsed.data.findingId,
      reason: parsed.data.reason,
      confirmationText: parsed.data.confirmationText,
      ...(parsed.data.operationId !== undefined
        ? { operationId: parsed.data.operationId }
        : {}),
    });
    return jsonOk({ result });
  } catch (error) {
    return handleApiError(error);
  }
}
