import { NextRequest } from "next/server";
import { z } from "zod";
import { redeemStudentDirectLoginToken } from "@/services/student-direct-login.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

const redeemSchema = z.object({
  token: z.string().trim().min(20, "Invalid login token."),
});

export async function POST(request: NextRequest) {
  try {
    const body: unknown = await request.json().catch(() => null);
    const parsed = redeemSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid token."
      );
    }
    const result = await redeemStudentDirectLoginToken(parsed.data.token);
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
