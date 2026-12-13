import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import { quarantineGhostRecord, scanGhostData } from "@/services/emergency-ops.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

const scanSchema = z.object({
  instituteId: z.string().trim().optional(),
});

const quarantineSchema = z.object({
  collection: z.string().min(1),
  recordId: z.string().min(1),
  reason: z.string().trim().min(4).max(300),
});

export async function POST(request: NextRequest) {
  try {
    const actor = await requireSessionUser("super_admin");
    const body: unknown = await request.json().catch(() => ({}));
    const parsed = scanSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(400, "VALIDATION_ERROR", "Invalid scan parameters.");
    }
    const result = await scanGhostData(actor, {
      ...(parsed.data.instituteId ? { instituteId: parsed.data.instituteId } : {}),
    });
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await requireSessionUser("super_admin");
    const body: unknown = await request.json().catch(() => null);
    const parsed = quarantineSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid quarantine payload."
      );
    }
    const result = await quarantineGhostRecord(
      actor,
      parsed.data.collection,
      parsed.data.recordId,
      parsed.data.reason
    );
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
