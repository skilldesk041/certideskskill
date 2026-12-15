import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";
import {
  listQuarantineRecords,
  quarantineFinding,
  restoreQuarantineRecord,
} from "@/services/ghost-data/cleanup.service";

const quarantineActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("quarantine"),
    findingId: z.string().min(1),
    reason: z.string().min(3),
  }),
  z.object({
    action: z.literal("restore"),
    quarantineId: z.string().min(1),
  }),
]);

export async function GET() {
  try {
    await requireSessionUser("super_admin");
    const records = await listQuarantineRecords(100);
    return jsonOk({ records });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireSessionUser("super_admin");
    const body: unknown = await request.json().catch(() => null);
    const parsed = quarantineActionSchema.safeParse(body);

    if (!parsed.success) {
      return jsonError(400, "VALIDATION_ERROR", "Invalid quarantine action.");
    }

    if (parsed.data.action === "quarantine") {
      const record = await quarantineFinding({
        actor,
        findingId: parsed.data.findingId,
        reason: parsed.data.reason,
      });
      return jsonOk({ record });
    }

    const restored = await restoreQuarantineRecord({
      actor,
      quarantineId: parsed.data.quarantineId,
    });
    return jsonOk({ record: restored });
  } catch (error) {
    return handleApiError(error);
  }
}
