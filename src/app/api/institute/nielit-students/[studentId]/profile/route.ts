import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { nielitProfileUpdateSchema } from "@/lib/validation/nielit";
import { upsertNielitProfile } from "@/services/nielit.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ studentId: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { studentId } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    const parsed = nielitProfileUpdateSchema.safeParse(body);

    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid NIELIT profile payload."
      );
    }

    const profile = await upsertNielitProfile(actor, studentId, parsed.data);
    return jsonOk({ profile });
  } catch (error) {
    return handleApiError(error);
  }
}
