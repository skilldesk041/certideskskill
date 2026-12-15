import { NextRequest } from "next/server";
import { z } from "zod";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";
import { executeBulkCleanup } from "@/services/ghost-data/cleanup.service";

const bulkCleanupSchema = z.object({
  findingIds: z.array(z.string().min(1)).min(1).max(25),
  action: z.enum(["quarantine", "restore", "permanent_delete"]),
  reason: z.string().min(3),
  idempotencyKey: z.string().min(6),
});

export async function GET() {
  try {
    await requireSessionUser("super_admin");
    const snap = await getAdminFirestore()
      .collection("ghostDataCleanupQueue")
      .orderBy("createdAt", "desc")
      .limit(50)
      .get();
    return jsonOk({ tasks: snap.docs.map((d) => d.data()) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireSessionUser("super_admin");
    const body: unknown = await request.json().catch(() => null);
    const parsed = bulkCleanupSchema.safeParse(body);

    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid bulk cleanup request."
      );
    }

    const result = await executeBulkCleanup({
      actor,
      findingIds: parsed.data.findingIds,
      action: parsed.data.action,
      reason: parsed.data.reason,
      idempotencyKey: parsed.data.idempotencyKey,
    });

    return jsonOk({ result });
  } catch (error) {
    return handleApiError(error);
  }
}
