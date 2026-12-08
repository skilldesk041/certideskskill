import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";
import {
  listDefaultCourses,
  updateDefaultCourseAdmissionPrice,
} from "@/services/default-courses.service";

const updatePriceSchema = z.object({
  key: z.string().trim().min(1),
  admissionFeeRupees: z.number().min(0).max(1000000),
});

export async function GET() {
  try {
    await requireSessionUser("super_admin");
    const courses = await listDefaultCourses();
    return jsonOk({ courses });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    await requireSessionUser("super_admin");
    const body: unknown = await request.json().catch(() => null);
    const parsed = updatePriceSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid course price payload."
      );
    }
    const updated = await updateDefaultCourseAdmissionPrice(
      parsed.data.key,
      parsed.data.admissionFeeRupees
    );
    return jsonOk({ course: updated });
  } catch (error) {
    return handleApiError(error);
  }
}
