import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";
import {
  cancelScanJob,
  executeGhostDataScan,
  listRecentScans,
} from "@/services/ghost-data/scanner.service";

const startScanSchema = z.object({
  mode: z.enum([
    "quick",
    "full_database",
    "institute_specific",
    "user_specific",
    "auth_reconciliation",
    "storage_reference",
    "broken_relationship",
    "deep_integrity",
    "scheduled",
  ]),
  targetInstituteId: z.string().nullable().optional(),
  targetUid: z.string().nullable().optional(),
  budgetLimitReads: z.number().int().min(100).max(500000).optional(),
});

export async function GET() {
  try {
    await requireSessionUser("super_admin");
    const scans = await listRecentScans(25);
    return jsonOk({ scans });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireSessionUser("super_admin");
    const body: unknown = await request.json().catch(() => null);
    const parsed = startScanSchema.safeParse(body);

    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid scan request."
      );
    }

    const job = await executeGhostDataScan({
      actor,
      mode: parsed.data.mode,
      targetInstituteId: parsed.data.targetInstituteId ?? null,
      targetUid: parsed.data.targetUid ?? null,
      ...(parsed.data.budgetLimitReads !== undefined
        ? { budgetLimitReads: parsed.data.budgetLimitReads }
        : {}),
    });

    return jsonOk({ scan: job });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    await requireSessionUser("super_admin");
    const scanId = request.nextUrl.searchParams.get("scanId");
    if (!scanId) {
      return jsonError(400, "VALIDATION_ERROR", "scanId is required.");
    }
    await cancelScanJob(scanId);
    return jsonOk({ cancelled: true, scanId });
  } catch (error) {
    return handleApiError(error);
  }
}
