import "server-only";
import type { CollectionReference } from "firebase-admin/firestore";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { studentsCollection } from "@/lib/firebase/firestore";
import { hasStaffPermission } from "@/lib/security/permissions";
import { AuthError } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { generateId, generateVerificationId } from "@/lib/utils/ids";
import { computeGradeAndResult } from "@/lib/utils/academic-grading";
import { recordAuditLog } from "./audit.service";
import {
  assignedMarksheetCourse,
  marksheetPrintDetails,
} from "./marksheet-print.service";
import { readIssuanceMarksheetTemplate } from "./template-studio.service";
import type { SessionUser } from "@/types/auth";
import type {
  ExamMarkEntry,
  ExamSubject,
  ExaminationRecord,
  StudentMarksheetRecord,
} from "@/types/academic";

function examsCol() {
  return getAdminFirestore().collection(
    "examinations"
  ) as CollectionReference<ExaminationRecord>;
}

function marksheetsCol() {
  return getAdminFirestore().collection(
    "marksheets"
  ) as CollectionReference<StudentMarksheetRecord>;
}

export { computeGradeAndResult } from "@/lib/utils/academic-grading";

export async function listExaminations(actor: SessionUser) {
  if (!hasStaffPermission(actor, "exams:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing exams:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const [examsSnap, marksheetsSnap] = await Promise.all([
    examsCol().where("instituteId", "==", institute.id).get(),
    marksheetsCol().where("instituteId", "==", institute.id).get(),
  ]);

  return {
    exams: examsSnap.docs
      .map((d) => d.data())
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    marksheets: marksheetsSnap.docs
      .map((d) => d.data())
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 200),
  };
}

export async function createExamination(
  actor: SessionUser,
  input: {
    title: string;
    batchId: string;
    batchName: string;
    examDate: string;
    subjects: ExamSubject[];
  }
): Promise<ExaminationRecord> {
  if (!hasStaffPermission(actor, "exams:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing exams:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const id = generateId("EXM");
  const now = new Date().toISOString();

  const record: ExaminationRecord = {
    id,
    instituteId: institute.id,
    title: input.title,
    batchId: input.batchId,
    batchName: input.batchName,
    examDate: input.examDate,
    subjects: input.subjects,
    status: "scheduled",
    createdAt: now,
    updatedAt: now,
  };

  await examsCol().doc(id).set(record);
  return record;
}

export async function saveStudentExamMarks(
  actor: SessionUser,
  input: {
    examId: string;
    studentId: string;
    marks: { subjectId: string; obtainedMarks: number }[];
  }
): Promise<StudentMarksheetRecord> {
  if (!hasStaffPermission(actor, "exams:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing exams:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);

  const [examSnap, studentSnap] = await Promise.all([
    examsCol().doc(input.examId).get(),
    studentsCollection().doc(input.studentId).get(),
  ]);
  const exam = examSnap.data();
  const student = studentSnap.data();

  if (!examSnap.exists || !exam || exam.instituteId !== institute.id) {
    throw new AuthError(404, "EXAM_NOT_FOUND", "Examination not found.");
  }
  if (!studentSnap.exists || !student || student.instituteId !== institute.id) {
    throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found.");
  }

  let totalObtained = 0;
  let totalMax = 0;
  let allSubjectsPassed = true;

  const course = await assignedMarksheetCourse(student);
  const configured = course?.subjects.filter((subject) => subject.active !== false) ?? [];
  if (!configured.length)
    throw new AuthError(
      409,
      "COURSE_SUBJECTS_MISSING",
      "Configure subjects in the student's assigned course."
    );
  const entries: ExamMarkEntry[] = configured.map((sub) => {
    const scheduled = exam.subjects.find(
      (subject) =>
        subject.id === sub.id ||
        subject.name.trim().toLowerCase() === sub.name.trim().toLowerCase()
    );
    const passingMarks = sub.passingMarks ?? Math.ceil(sub.maxMarks * 0.35);
    const found = input.marks.find((m) => m.subjectId === (scheduled?.id ?? sub.id));
    const obtained = Math.min(
      Math.max(0, Number(found?.obtainedMarks ?? 0)),
      sub.maxMarks
    );
    totalObtained += obtained;
    totalMax += sub.maxMarks;
    if (obtained < passingMarks) {
      allSubjectsPassed = false;
    }
    return {
      subjectId: sub.id,
      subjectName: sub.name,
      maxMarks: sub.maxMarks,
      passingMarks,
      obtainedMarks: obtained,
    };
  });

  const percentage =
    totalMax > 0 ? Math.round((totalObtained / totalMax) * 10000) / 100 : 0;
  const { grade, result } = computeGradeAndResult(percentage, allSubjectsPassed);

  const docId = `${exam.id}_${student.id}`;
  const ref = marksheetsCol().doc(docId);
  const existing = await ref.get();
  const now = new Date().toISOString();

  const record: StudentMarksheetRecord = {
    id: docId,
    verificationId: existing.data()?.verificationId ?? generateVerificationId("MSV"),
    instituteId: institute.id,
    examId: exam.id,
    examTitle: exam.title,
    studentId: student.id,
    studentCode: student.studentCode,
    studentName: student.fullName,
    batchName: exam.batchName,
    marks: entries,
    totalObtained,
    totalMax,
    percentage,
    grade,
    result,
    published: exam.status === "published",
    printDetails: await marksheetPrintDetails(institute, student, course, exam.examDate),
    updatedByUid: actor.uid,
    createdAt: existing.data()?.createdAt ?? now,
    updatedAt: now,
  };

  await getAdminFirestore().runTransaction(async (tx) => {
    const [latest, previous] = await Promise.all([
      tx.get(examsCol().doc(input.examId)),
      tx.get(ref),
    ]);
    if (previous.data()?.published)
      throw new AuthError(
        409,
        "MARKSHEET_ALREADY_ISSUED",
        "Published marksheets require the result revision workflow."
      );
    record.published = latest.data()?.status === "published";
    const selection = record.published
      ? await readIssuanceMarksheetTemplate(tx)
      : undefined;
    if (selection) record.templateVersion = selection.version;
    selection?.initialize();
    tx.set(ref, record);
  });

  await recordAuditLog({
    action: "INSTITUTE_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: docId,
    metadata: { examId: exam.id, totalObtained, totalMax, grade, result },
  });

  return record;
}

export async function publishExamResults(
  actor: SessionUser,
  examId: string
): Promise<ExaminationRecord> {
  if (!hasStaffPermission(actor, "exams:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing exams:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const ref = examsCol().doc(examId);
  const snap = await ref.get();
  const exam = snap.data();

  if (!snap.exists || !exam || exam.instituteId !== institute.id) {
    throw new AuthError(404, "EXAM_NOT_FOUND", "Examination not found.");
  }

  const now = new Date().toISOString();
  await getAdminFirestore().runTransaction(async (tx) => {
    const [latest, msSnap, selection] = await Promise.all([
      tx.get(ref),
      tx.get(marksheetsCol().where("examId", "==", examId)),
      readIssuanceMarksheetTemplate(tx),
    ]);
    if (latest.data()?.instituteId !== institute.id)
      throw new AuthError(404, "EXAM_NOT_FOUND", "Examination not found.");
    const drafts = msSnap.docs.filter(
      (doc) => doc.data().instituteId === institute.id && !doc.data().published
    );
    if (drafts.length > 490)
      throw new AuthError(
        409,
        "EXAM_BATCH_TOO_LARGE",
        "This examination exceeds the supported publication batch size."
      );
    selection.initialize();
    tx.update(ref, { status: "published", updatedAt: now });
    for (const doc of drafts) {
      tx.update(doc.ref, {
        published: true,
        updatedAt: now,
        templateVersion: selection.version,
      });
    }
    await recordAuditLog(
      {
        action: "INSTITUTE_UPDATED",
        actorUid: actor.uid,
        actorRole: actor.role,
        instituteId: institute.id,
        targetId: examId,
        metadata: {
          marksheetsPublished: drafts.length,
          version: selection.version.version,
        },
      },
      tx
    );
  });

  return { ...exam, status: "published", updatedAt: now };
}
