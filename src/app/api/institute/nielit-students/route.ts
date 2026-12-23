import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { nielitListQuerySchema } from "@/lib/validation/nielit";
import { listNielitStudents } from "@/services/nielit.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const { searchParams } = new URL(request.url);
    const raw = Object.fromEntries(searchParams.entries());
    const parsed = nielitListQuerySchema.safeParse(raw);

    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid filter parameters."
      );
    }

    const result = await listNielitStudents(actor, parsed.data);
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
