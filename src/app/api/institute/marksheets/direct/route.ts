import { NextRequest } from "next/server";
import { z } from "zod";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { studentsCollection } from "@/lib/firebase/firestore";
import { hasStaffPermission } from "@/lib/security/permissions";
import { AuthError, requireSessionUser } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";
import { generateVerificationId } from "@/lib/utils/ids";
import { computeGradeAndResult } from "@/services/exam.service";
import {
  assignedMarksheetCourse,
  marksheetPrintDetails,
} from "@/services/marksheet-print.service";
import { readIssuanceMarksheetTemplate } from "@/services/template-studio.service";
import { recordAuditLog } from "@/services/audit.service";
import type { StudentMarksheetRecord } from "@/types/academic";

const subjectSchema = z.object({
  subjectId: z.string().min(1).max(150),
  theoryObtained: z.number().int().min(0).max(500),
  labObtained: z.number().int().min(0).max(500),
});

const directMarksheetSchema = z.object({
  studentId: z.string().trim().min(1),
  examTitle: z.string().trim().min(2).max(120).optional(),
  examDate: z.string().date().optional(),
  subjects: z.array(subjectSchema).min(1).max(150),
});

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

    const course = await assignedMarksheetCourse(student);
    const subjects = course?.subjects.filter((subject) => subject.active !== false) ?? [];
    const submitted = new Map(
      parsed.data.subjects.map((subject) => [subject.subjectId, subject])
    );
    if (
      !subjects.length ||
      submitted.size !== subjects.length ||
      submitted.size !== parsed.data.subjects.length
    ) {
      throw new AuthError(
        400,
        "INVALID_SUBJECTS",
        "Submit marks for every active subject in the assigned course."
      );
    }
    const marks = subjects
      .sort((a, b) => a.order - b.order)
      .map((subject) => {
        const mark = submitted.get(subject.id);
        const practicalMax = subject.practicalMaxMarks ?? 0;
        const theoryMax =
          subject.theoryMaxMarks ?? Math.max(0, subject.maxMarks - practicalMax);
        const passingMarks = subject.passingMarks ?? Math.ceil(subject.maxMarks * 0.35);
        if (
          !mark ||
          mark.theoryObtained > theoryMax ||
          mark.labObtained > practicalMax ||
          mark.theoryObtained + mark.labObtained > subject.maxMarks
        ) {
          throw new AuthError(
            400,
            "INVALID_MARKS",
            "Invalid obtained marks for " + subject.name + "."
          );
        }
        return {
          subjectId: subject.id,
          subjectName: subject.name,
          maxMarks: subject.maxMarks,
          passingMarks,
          obtainedMarks: mark.theoryObtained + mark.labObtained,
          theoryObtained: mark.theoryObtained,
          ...(practicalMax ? { practicalObtained: mark.labObtained } : {}),
        };
      });
    const totalMax = marks.reduce((sum, mark) => sum + mark.maxMarks, 0);
    const totalObtained = marks.reduce((sum, mark) => sum + mark.obtainedMarks, 0);
    const percentage =
      totalMax > 0 ? Math.round((totalObtained / totalMax) * 10000) / 100 : 0;
    const { grade, result } = computeGradeAndResult(
      percentage,
      marks.every((mark) => mark.obtainedMarks >= mark.passingMarks)
    );
    const printDetails = await marksheetPrintDetails(
      institute,
      student,
      course,
      parsed.data.examDate
    );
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
      printDetails,
      updatedByUid: actor.uid,
      createdAt: now,
      updatedAt: now,
    };

    await getAdminFirestore().runTransaction(async (tx) => {
      const state = await readIssuanceMarksheetTemplate(tx);
      record.templateVersion = state.version;
      state.initialize();
      tx.set(ref, record);
      await recordAuditLog(
        {
          action: "INSTITUTE_UPDATED",
          actorUid: actor.uid,
          actorRole: actor.role,
          instituteId: institute.id,
          targetId: record.id,
          metadata: { marksheetIssued: true, version: state.version.version },
        },
        tx
      );
    });
    return jsonOk({ marksheet: record }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
