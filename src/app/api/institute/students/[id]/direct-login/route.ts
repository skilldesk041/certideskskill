import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import { createStudentDirectLoginToken } from "@/services/student-direct-login.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

const schema = z.object({
  purpose: z.enum(["qr_login", "direct_login"]),
  expiryMinutes: z.number().int().min(5).max(10080).optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { id } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid direct login request."
      );
    }

    const result = await createStudentDirectLoginToken(actor, {
      studentId: id,
      purpose: parsed.data.purpose,
      origin: request.nextUrl.origin,
      expiryMinutes: parsed.data.expiryMinutes,
    });

    return jsonOk(result, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
