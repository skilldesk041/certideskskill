import { NextRequest } from "next/server";
import { z } from "zod";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { studentsCollection } from "@/lib/firebase/firestore";
import { hasStaffPermission } from "@/lib/security/permissions";
import { AuthError, requireSessionUser } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";
import { generateVerificationId } from "@/lib/utils/ids";
import type { StudentMarksheetRecord } from "@/types/academic";

const subjectSchema = z.object({
  subjectName: z.string().trim().min(1).max(120),
  theoryMax: z.number().int().min(0).max(500),
  labMax: z.number().int().min(0).max(500),
  theoryObtained: z.number().int().min(0).max(500),
  labObtained: z.number().int().min(0).max(500),
});

const directMarksheetSchema = z.object({
  studentId: z.string().trim().min(1),
  examTitle: z.string().trim().min(2).max(120).optional(),
  subjects: z.array(subjectSchema).min(1),
});

function computeGrade(percentage: number): string {
  if (percentage >= 91) return "AA";
  if (percentage >= 81) return "A+";
  if (percentage >= 71) return "A";
  if (percentage >= 61) return "B+";
  if (percentage >= 51) return "B";
  if (percentage >= 41) return "D";
  return "X";
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    if (!hasStaffPermission(actor, "exams:write")) {
      throw new AuthError(403, "FORBIDDEN", "Missing exams:write permission.");
    }
    const institute = await resolveAuthorizedInstitute(actor);
    const body: unknown = await request.json().catch(() => null);
    const parsed = directMarksheetSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid marksheet payload."
      );
    }

    const studentSnap = await studentsCollection().doc(parsed.data.studentId).get();
    const student = studentSnap.data();
    if (!studentSnap.exists || !student || student.instituteId !== institute.id) {
      throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found.");
    }

    let totalMax = 0;
    let totalObtained = 0;
    const marks = parsed.data.subjects.map((s, idx) => {
      const maxMarks = s.theoryMax + s.labMax;
      const obtainedMarks = s.theoryObtained + s.labObtained;
      if (obtainedMarks > maxMarks) {
        throw new AuthError(
          400,
          "INVALID_MARKS",
          `Obtained marks (${obtainedMarks}) cannot exceed full marks (${maxMarks}) for ${s.subjectName}.`
        );
      }
      totalMax += maxMarks;
      totalObtained += obtainedMarks;
      return {
        subjectId: `SUB_${idx + 1}`,
        subjectName: s.subjectName,
        maxMarks,
        obtainedMarks,
      };
    });

    const percentage =
      totalMax > 0 ? Math.round((totalObtained / totalMax) * 10000) / 100 : 0;
    const grade = computeGrade(percentage);
    const result = percentage >= 40 ? "PASS" : "FAIL";
    const now = new Date().toISOString();
    const ref = getAdminFirestore().collection("marksheets").doc();

    const record: StudentMarksheetRecord = {
      id: ref.id,
      verificationId: generateVerificationId("MSV"),
      instituteId: institute.id,
      examId: `DIRECT_${Date.now()}`,
      examTitle:
        parsed.data.examTitle?.trim() || student.courseName || "Final Examination",
      studentId: student.id,
      studentCode: student.studentCode,
      studentName: student.fullName,
      batchName: student.batchName || "",
      marks,
      totalMax,
      totalObtained,
      percentage,
      grade,
      result,
      published: true,
      updatedByUid: actor.uid,
      createdAt: now,
      updatedAt: now,
    };

    await ref.set(record);
    return jsonOk({ marksheet: record }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
