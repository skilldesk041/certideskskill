import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";
import { listFindings } from "@/services/ghost-data/scanner.service";
import { updateFindingStatus } from "@/services/ghost-data/cleanup.service";
import type { GhostDataCategory, GhostDataFinding } from "@/types/ghost-data";

const updateFindingSchema = z.object({
  findingId: z.string().min(1),
  status: z.enum(["open", "queued", "ignored", "marked_valid"]),
});

export async function GET(request: NextRequest) {
  try {
    await requireSessionUser("super_admin");
    const sp = request.nextUrl.searchParams;
    const category = sp.get("category") as GhostDataCategory | null;
    const status = sp.get("status") as GhostDataFinding["status"] | null;
    const instituteId = sp.get("instituteId");
    const scanId = sp.get("scanId");

    const findings = await listFindings({
      ...(category ? { category } : {}),
      ...(status ? { status } : {}),
      ...(instituteId ? { instituteId } : {}),
      ...(scanId ? { scanId } : {}),
      limitCount: 150,
    });

    return jsonOk({ findings });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await requireSessionUser("super_admin");
    const body: unknown = await request.json().catch(() => null);
    const parsed = updateFindingSchema.safeParse(body);

    if (!parsed.success) {
      return jsonError(400, "VALIDATION_ERROR", "Invalid finding update payload.");
    }

    await updateFindingStatus({
      actor,
      findingId: parsed.data.findingId,
      status: parsed.data.status,
    });

    return jsonOk({ updated: true });
  } catch (error) {
    return handleApiError(error);
  }
}
