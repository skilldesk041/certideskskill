import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import {
  toggleStaffAccountStatus,
  updateInstituteStaffMember,
} from "@/services/staff.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";
import type { StaffPermission } from "@/types/auth";

const staffPatchSchema = z.object({
  disabled: z.boolean().optional(),
  displayName: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().email().optional(),
  permissions: z.array(z.string()).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ uid: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { uid } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    const parsed = staffPatchSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid staff update payload."
      );
    }

    let staff;
    if (parsed.data.disabled !== undefined) {
      staff = await toggleStaffAccountStatus(actor, uid, parsed.data.disabled);
    }
    if (
      parsed.data.displayName !== undefined ||
      parsed.data.email !== undefined ||
      parsed.data.permissions !== undefined
    ) {
      staff = await updateInstituteStaffMember(actor, uid, {
        ...(parsed.data.displayName !== undefined
          ? { displayName: parsed.data.displayName }
          : {}),
        ...(parsed.data.email !== undefined ? { email: parsed.data.email } : {}),
        ...(parsed.data.permissions !== undefined
          ? { permissions: parsed.data.permissions as StaffPermission[] }
          : {}),
      });
    }

    if (!staff) {
      return jsonError(400, "VALIDATION_ERROR", "No update fields provided.");
    }
    return jsonOk({ staff });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ uid: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { uid } = await context.params;
    const staff = await toggleStaffAccountStatus(actor, uid, true);
    return jsonOk({ staff, archived: true });
  } catch (error) {
    return handleApiError(error);
  }
}
