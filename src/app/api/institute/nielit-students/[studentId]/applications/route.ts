import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { nielitApplicationCreateSchema } from "@/lib/validation/nielit";
import { createNielitApplication } from "@/services/nielit.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ studentId: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { studentId } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    const parsed = nielitApplicationCreateSchema.safeParse(body);

    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid NIELIT application payload."
      );
    }

    const application = await createNielitApplication(actor, studentId, parsed.data);
    return jsonOk({ application }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
