import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import { courseSubjectSchema } from "@/lib/validation/academic";
import { updateCourseSubjects } from "@/services/academic.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

const updateSubjectsSchema = z.object({
  subjects: z.array(courseSubjectSchema),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { id } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    const parsed = updateSubjectsSchema.safeParse(body);

    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid subjects payload."
      );
    }

    const course = await updateCourseSubjects(actor, id, parsed.data.subjects);
    return jsonOk({ course });
  } catch (error) {
    return handleApiError(error);
  }
}
