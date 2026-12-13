import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import {
  listStudentStatusHistory,
  setStudentStatus,
} from "@/services/student.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

const statusChangeSchema = z.object({
  status: z.enum(["active", "inactive", "suspended", "dropped", "disabled"]),
  effectiveDate: z.string().trim().optional(),
  effectiveTime: z.string().trim().optional(),
  reason: z.string().trim().max(500).optional(),
  seatRetained: z.boolean().optional(),
});

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { id } = await context.params;
    const history = await listStudentStatusHistory(actor, id);
    return jsonOk({ history });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { id } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    const parsed = statusChangeSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid status change payload."
      );
    }
    const student = await setStudentStatus(actor, id, parsed.data);
    return jsonOk({ student });
  } catch (error) {
    return handleApiError(error);
  }
}
