import { NextRequest } from "next/server";
import { z } from "zod";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";
import {
  completeStudentActivation,
  inspectStudentActivationToken,
} from "@/services/student-activation.service";

const activateSchema = z.object({
  token: z.string().min(10),
  newPassword: z.string().min(8).max(128),
});

export async function GET(request: NextRequest) {
  try {
    const token = request.nextUrl.searchParams.get("token") ?? "";
    const info = await inspectStudentActivationToken(token);
    return jsonOk({ activation: info });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body: unknown = await request.json().catch(() => null);
    const parsed = activateSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid activation payload."
      );
    }
    const result = await completeStudentActivation({
      rawToken: parsed.data.token,
      newPassword: parsed.data.newPassword,
    });
    return jsonOk({ activated: result });
  } catch (error) {
    return handleApiError(error);
  }
}
