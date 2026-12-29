import "server-only";
import * as XLSX from "xlsx";
import { getAdminFirestore } from "@/lib/firebase/admin";
import {
  nielitApplicationsCollection,
  nielitProfilesCollection,
  studentsCollection,
} from "@/lib/firebase/firestore";
import {
  classifyNielitCourse,
  computeNielitSummaryKpis,
  formatExamMonthYear,
  sanitizeSpreadsheetCell,
} from "@/lib/nielit/constants";
import { hasStaffPermission } from "@/lib/security/permissions";
import { AuthError } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { generateId } from "@/lib/utils/ids";
import { recordAuditLog } from "./audit.service";
import type { BatchRecord, CourseRecord } from "@/types/academic";
import type { SessionUser } from "@/types/auth";
import type { StudentRecord } from "@/types/domain";
import type {
  NielitApplicationRecord,
  NielitAttachmentKind,
  NielitAttachmentMeta,
  NielitCourseType,
  NielitListResponse,
  NielitProfileRecord,
  NielitStudentDetailResponse,
  NielitStudentListItem,
} from "@/types/nielit";
import type {
  NielitApplicationCreateInput,
  NielitApplicationUpdateInput,
  NielitListQueryInput,
  NielitProfileUpdateInput,
} from "@/lib/validation/nielit";

const MAX_EXPORT_ROWS = 5000;

function profileDocId(instituteId: string, studentId: string): string {
  return `${instituteId}_${studentId}`;
}

function getCourseNielitType(
  courseId: string | null | undefined,
  courseName: string | null | undefined,
  courseTypeById: Map<string, NielitCourseType>
): NielitCourseType | null {
  if (courseId && courseTypeById.has(courseId)) {
    return courseTypeById.get(courseId) ?? null;
  }
  return classifyNielitCourse({ id: courseId, name: courseName });
}

function compareApplicationsNewestFirst(
  a: NielitApplicationRecord,
  b: NielitApplicationRecord
): number {
  const aDate = a.submissionDate || a.createdAt || "";
  const bDate = b.submissionDate || b.createdAt || "";
  if (bDate !== aDate) return bDate.localeCompare(aDate);
  return b.createdAt.localeCompare(a.createdAt);
}

function matchesDateRange(
  value: string | null | undefined,
  from?: string,
  to?: string
): boolean {
  if (!from && !to) return true;
  if (!value) return false;
  const dateOnly = value.slice(0, 10);
  if (from && dateOnly < from) return false;
  if (to && dateOnly > to) return false;
  return true;
}

/**
 * Pure helper to merge institute students, courses, NIELIT profiles, and
 * NIELIT applications into list rows while preserving historical attempts
 * even if a student changed course or status. Exported for unit testing.
 */
export function buildNielitStudentRows(params: {
  students: StudentRecord[];
  courseTypeById: Map<string, NielitCourseType>;
  profiles: NielitProfileRecord[];
  applications: NielitApplicationRecord[];
}): {
  rows: NielitStudentListItem[];
  appsByStudentId: Map<string, NielitApplicationRecord[]>;
} {
  const { students, courseTypeById, profiles, applications } = params;

  const profileByStudentId = new Map<string, NielitProfileRecord>();
  for (const profile of profiles) {
    profileByStudentId.set(profile.studentId, profile);
  }

  const appsByStudentId = new Map<string, NielitApplicationRecord[]>();
  for (const app of applications) {
    const existing = appsByStudentId.get(app.studentId) ?? [];
    existing.push(app);
    appsByStudentId.set(app.studentId, existing);
  }
  for (const list of appsByStudentId.values()) {
    list.sort(compareApplicationsNewestFirst);
  }

  const rows: NielitStudentListItem[] = [];
  for (const student of students) {
    if (student.deletedAt || student.status === "deleted") continue;

    const studentApps = appsByStudentId.get(student.id) ?? [];
    const latestApp = studentApps[0] ?? null;
    const detectedType = getCourseNielitType(
      student.courseId,
      student.courseName,
      courseTypeById
    );

    // Automatically include existing & newly admitted CCC / O Level students,
    // and preserve history for any student who already has a NIELIT application.
    const courseType = detectedType ?? latestApp?.courseType ?? null;
    if (!courseType) continue;

    const profile = profileByStudentId.get(student.id) ?? null;

    rows.push({
      studentId: student.id,
      studentCode: student.studentCode,
      fullName: student.fullName,
      dob: student.dob ?? null,
      phone: student.phone,
      email: student.email,
      courseId: student.courseId ?? null,
      courseName: student.courseName,
      courseType,
      batchId: student.batchId ?? null,
      batchName: student.batchName,
      admissionDate: student.admissionDate ?? student.createdAt?.slice(0, 10) ?? null,
      studentStatus: student.status,
      registrationNumber: profile?.registrationNumber ?? null,
      candidateId: profile?.candidateId ?? null,
      applicationId: latestApp?.id ?? null,
      applicationCount: studentApps.length,
      applicationNumber: latestApp?.applicationNumber ?? null,
      examMonth: latestApp?.examMonth ?? null,
      examYear: latestApp?.examYear ?? null,
      submissionDate: latestApp?.submissionDate ?? null,
      rollNumber: latestApp?.rollNumber ?? null,
      formStatus: latestApp?.formStatus ?? "Not Filled",
      admitCardStatus: latestApp?.admitCardStatus ?? "Pending",
      resultStatus: latestApp?.resultStatus ?? "Pending",
      certificateStatus: latestApp?.certificateStatus ?? "Pending",
      gradeOrMarks: latestApp?.gradeOrMarks ?? null,
    });
  }

  rows.sort((a, b) => a.fullName.localeCompare(b.fullName));
  return { rows, appsByStudentId };
}

/**
 * Pure filtering & search helper over NIELIT student rows. Exported for unit testing.
 */
export function filterNielitStudentRows(
  rows: NielitStudentListItem[],
  appsByStudentId: Map<string, NielitApplicationRecord[]>,
  query: NielitListQueryInput
): NielitStudentListItem[] {
  const tabCourseType: NielitCourseType | null =
    query.tab === "ccc" ? "CCC" : query.tab === "o_level" ? "O Level" : null;
  const dropdownCourseType: NielitCourseType | null =
    query.courseType && query.courseType !== "all" ? query.courseType : null;
  const effectiveCourseType = tabCourseType ?? dropdownCourseType;

  const search = query.search?.trim().toLowerCase() ?? "";

  return rows.filter((row) => {
    const studentApps = appsByStudentId.get(row.studentId) ?? [];

    if (effectiveCourseType) {
      const matchesCurrent = row.courseType === effectiveCourseType;
      const matchesHistory = studentApps.some(
        (a) => a.courseType === effectiveCourseType
      );
      if (!matchesCurrent && !matchesHistory) return false;
    }

    if (query.batchId && query.batchId !== "all" && row.batchId !== query.batchId) {
      return false;
    }

    if (query.examMonth && query.examMonth !== "all") {
      if (row.examMonth !== query.examMonth) return false;
    }

    if (query.examYear) {
      if (row.examYear !== query.examYear) return false;
    }

    if (query.formStatus && query.formStatus !== "all") {
      if (row.formStatus !== query.formStatus) return false;
    }

    if (query.admitCardStatus && query.admitCardStatus !== "all") {
      if (row.admitCardStatus !== query.admitCardStatus) return false;
    }

    if (query.resultStatus && query.resultStatus !== "all") {
      if (row.resultStatus !== query.resultStatus) return false;
    }

    if (query.certificateStatus && query.certificateStatus !== "all") {
      if (row.certificateStatus !== query.certificateStatus) return false;
    }

    if (
      !matchesDateRange(row.admissionDate, query.admissionDateFrom, query.admissionDateTo)
    ) {
      return false;
    }

    if (
      !matchesDateRange(
        row.submissionDate,
        query.submissionDateFrom,
        query.submissionDateTo
      )
    ) {
      return false;
    }

    if (search) {
      const appMatches = studentApps.some(
        (a) =>
          (a.applicationNumber ?? "").toLowerCase().includes(search) ||
          (a.rollNumber ?? "").toLowerCase().includes(search)
      );
      const hit =
        row.fullName.toLowerCase().includes(search) ||
        row.studentCode.toLowerCase().includes(search) ||
        row.studentId.toLowerCase().includes(search) ||
        row.phone.toLowerCase().includes(search) ||
        (row.registrationNumber ?? "").toLowerCase().includes(search) ||
        (row.applicationNumber ?? "").toLowerCase().includes(search) ||
        (row.rollNumber ?? "").toLowerCase().includes(search) ||
        appMatches;
      if (!hit) return false;
    }

    return true;
  });
}

async function loadInstituteNielitDataset(instituteId: string) {
  const db = getAdminFirestore();
  const [coursesSnap, batchesSnap, studentsSnap, profilesSnap, appsSnap] =
    await Promise.all([
      db.collection("courses").where("instituteId", "==", instituteId).get(),
      db.collection("batches").where("instituteId", "==", instituteId).get(),
      studentsCollection().where("instituteId", "==", instituteId).get(),
      nielitProfilesCollection().where("instituteId", "==", instituteId).get(),
      nielitApplicationsCollection().where("instituteId", "==", instituteId).get(),
    ]);

  const courseTypeById = new Map<string, NielitCourseType>();
  for (const doc of coursesSnap.docs) {
    const course = doc.data() as CourseRecord & { defaultCourseKey?: string };
    const classified = classifyNielitCourse(course);
    if (classified) {
      courseTypeById.set(doc.id, classified);
      if (course.id) courseTypeById.set(course.id, classified);
    }
  }

  const batches = batchesSnap.docs
    .map((d) => d.data() as BatchRecord)
    .filter((b) => b.status !== "archived")
    .filter((b) => courseTypeById.has(b.courseId))
    .map((b) => ({ id: b.id, name: b.name, courseId: b.courseId }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const students = studentsSnap.docs.map((d) => d.data());
  const profiles = profilesSnap.docs.map((d) => d.data());
  const applications = appsSnap.docs.map((d) => d.data());

  const yearSet = new Set<number>();
  for (const app of applications) {
    if (app.examYear) yearSet.add(app.examYear);
  }
  const examYears = Array.from(yearSet).sort((a, b) => b - a);

  const { rows, appsByStudentId } = buildNielitStudentRows({
    students,
    courseTypeById,
    profiles,
    applications,
  });

  return {
    rows,
    appsByStudentId,
    courseTypeById,
    filterOptions: { batches, examYears },
  };
}

export async function listNielitStudents(
  actor: SessionUser,
  query: NielitListQueryInput
): Promise<NielitListResponse> {
  if (!hasStaffPermission(actor, "students:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:read permission.");
  }

  const institute = await resolveAuthorizedInstitute(actor);
  const { rows, appsByStudentId, filterOptions } = await loadInstituteNielitDataset(
    institute.id
  );

  // KPIs reflect the active tab scope (All / CCC / O Level) with real data.
  const tabScopedRows =
    query.tab === "ccc"
      ? rows.filter(
          (r) =>
            r.courseType === "CCC" ||
            (appsByStudentId.get(r.studentId) ?? []).some((a) => a.courseType === "CCC")
        )
      : query.tab === "o_level"
        ? rows.filter(
            (r) =>
              r.courseType === "O Level" ||
              (appsByStudentId.get(r.studentId) ?? []).some(
                (a) => a.courseType === "O Level"
              )
          )
        : rows;

  const kpis = computeNielitSummaryKpis(tabScopedRows);
  const filtered = filterNielitStudentRows(rows, appsByStudentId, query);

  const pageSize = Math.min(Math.max(query.pageSize ?? 25, 1), 100);
  const total = filtered.length;
  const totalPages = Math.max(Math.ceil(total / pageSize), 1);
  const page = Math.min(Math.max(query.page ?? 1, 1), totalPages);
  const offset = (page - 1) * pageSize;

  return {
    items: filtered.slice(offset, offset + pageSize),
    total,
    page,
    pageSize,
    totalPages,
    kpis,
    filterOptions,
  };
}

export async function getNielitStudentDetail(
  actor: SessionUser,
  studentId: string
): Promise<NielitStudentDetailResponse> {
  if (!hasStaffPermission(actor, "students:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);

  const studentSnap = await studentsCollection().doc(studentId).get();
  const student = studentSnap.data();
  if (!studentSnap.exists || !student || student.instituteId !== institute.id) {
    throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found.");
  }

  const db = getAdminFirestore();
  const [courseSnap, profileSnap, appsSnap] = await Promise.all([
    student.courseId
      ? db.collection("courses").doc(student.courseId).get()
      : Promise.resolve(null),
    nielitProfilesCollection().doc(profileDocId(institute.id, student.id)).get(),
    nielitApplicationsCollection()
      .where("instituteId", "==", institute.id)
      .where("studentId", "==", student.id)
      .get(),
  ]);

  const applications = appsSnap.docs
    .map((d) => d.data())
    .sort(compareApplicationsNewestFirst);

  const courseData = courseSnap?.exists
    ? (courseSnap.data() as CourseRecord & { defaultCourseKey?: string })
    : null;
  const detectedCourseType =
    (courseData ? classifyNielitCourse(courseData) : null) ??
    classifyNielitCourse({ id: student.courseId, name: student.courseName });
  const courseType: NielitCourseType =
    detectedCourseType ?? applications[0]?.courseType ?? "CCC";

  return {
    student: {
      id: student.id,
      studentCode: student.studentCode,
      fullName: student.fullName,
      email: student.email,
      phone: student.phone,
      dob: student.dob ?? null,
      gender: student.gender ?? null,
      guardianName: student.guardianName ?? null,
      motherName: student.motherName ?? null,
      guardianPhone: student.guardianPhone ?? null,
      address: student.address ?? null,
      admissionDate: student.admissionDate ?? student.createdAt?.slice(0, 10) ?? null,
      courseId: student.courseId ?? null,
      courseName: student.courseName,
      courseType,
      batchId: student.batchId ?? null,
      batchName: student.batchName,
      status: student.status,
      photoDataUrl: student.photoDataUrl ?? null,
      photoUrl: student.photoUrl ?? null,
    },
    profile: profileSnap.exists ? (profileSnap.data() ?? null) : null,
    applications,
  };
}

export async function upsertNielitProfile(
  actor: SessionUser,
  studentId: string,
  input: NielitProfileUpdateInput
): Promise<NielitProfileRecord> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);

  const studentSnap = await studentsCollection().doc(studentId).get();
  const student = studentSnap.data();
  if (!studentSnap.exists || !student || student.instituteId !== institute.id) {
    throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found.");
  }

  const id = profileDocId(institute.id, studentId);
  const ref = nielitProfilesCollection().doc(id);
  const existingSnap = await ref.get();
  const existing = existingSnap.exists ? existingSnap.data() : undefined;
  const now = new Date().toISOString();

  const record: NielitProfileRecord = {
    id,
    instituteId: institute.id,
    studentId,
    candidateId: input.candidateId ?? null,
    registrationNumber: input.registrationNumber ?? null,
    registrationDate: input.registrationDate ?? null,
    registrationValidity: input.registrationValidity ?? null,
    registeredEmail: input.registeredEmail ?? null,
    registeredMobile: input.registeredMobile ?? null,
    apaarId: input.apaarId ?? null,
    rollNumber: input.rollNumber ?? null,
    aadhaarLinkedMobile: input.aadhaarLinkedMobile ?? null,
    category: input.category ?? null,
    fatherName: input.fatherName ?? null,
    motherName: input.motherName ?? null,
    qualification: input.qualification ?? null,
    address: input.address ?? null,
    notes: input.notes ?? null,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    updatedByUid: actor.uid,
  };

  await ref.set(record);

  await recordAuditLog({
    action: "NIELIT_PROFILE_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: studentId,
    resourceType: "nielitProfile",
    result: "success",
    metadata: {
      studentCode: student.studentCode,
      hasRegistrationNumber: Boolean(record.registrationNumber),
    },
  });

  return record;
}

export async function createNielitApplication(
  actor: SessionUser,
  studentId: string,
  input: NielitApplicationCreateInput
): Promise<NielitApplicationRecord> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);

  const studentSnap = await studentsCollection().doc(studentId).get();
  const student = studentSnap.data();
  if (!studentSnap.exists || !student || student.instituteId !== institute.id) {
    throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found.");
  }

  let courseType: NielitCourseType | undefined = input.courseType;
  if (!courseType) {
    const db = getAdminFirestore();
    const courseSnap = student.courseId
      ? await db.collection("courses").doc(student.courseId).get()
      : null;
    const courseData = courseSnap?.exists
      ? (courseSnap.data() as CourseRecord & { defaultCourseKey?: string })
      : null;
    courseType =
      (courseData ? classifyNielitCourse(courseData) : null) ??
      classifyNielitCourse({ id: student.courseId, name: student.courseName }) ??
      "CCC";
  }

  const id = generateId("NAP");
  const now = new Date().toISOString();

  const record: NielitApplicationRecord = {
    id,
    instituteId: institute.id,
    studentId,
    courseType,
    applicationNumber: input.applicationNumber ?? null,
    formFillingDate: input.formFillingDate ?? null,
    submissionDate: input.submissionDate ?? null,
    examMonth: input.examMonth ?? null,
    examYear: input.examYear ?? null,
    transactionId: input.transactionId ?? null,
    applicationFeeStatus: input.applicationFeeStatus ?? "Pending",
    formReceiptAttachment: null,
    remarks: input.remarks ?? null,
    formStatus: input.formStatus ?? "Not Filled",
    rollNumber: input.rollNumber ?? null,
    examinationDate: input.examinationDate ?? null,
    examCentre: input.examCentre ?? null,
    admitCardAttachment: null,
    admitCardStatus: input.admitCardStatus ?? "Pending",
    resultDate: input.resultDate ?? null,
    resultStatus: input.resultStatus ?? "Pending",
    gradeOrMarks: input.gradeOrMarks ?? null,
    certificateStatus: input.certificateStatus ?? "Pending",
    createdAt: now,
    updatedAt: now,
    createdByUid: actor.uid,
    updatedByUid: actor.uid,
  };

  await nielitApplicationsCollection().doc(id).set(record);

  await recordAuditLog({
    action: "NIELIT_APPLICATION_CREATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: id,
    resourceType: "nielitApplication",
    result: "success",
    metadata: {
      studentId,
      courseType,
      formStatus: record.formStatus,
    },
  });

  return record;
}

export async function updateNielitApplication(
  actor: SessionUser,
  applicationId: string,
  input: NielitApplicationUpdateInput
): Promise<NielitApplicationRecord> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);

  const ref = nielitApplicationsCollection().doc(applicationId);
  const snap = await ref.get();
  const existing = snap.data();
  if (!snap.exists || !existing || existing.instituteId !== institute.id) {
    throw new AuthError(404, "APPLICATION_NOT_FOUND", "Application record not found.");
  }

  const now = new Date().toISOString();
  const updated: NielitApplicationRecord = {
    ...existing,
    ...(input.applicationNumber !== undefined
      ? { applicationNumber: input.applicationNumber }
      : {}),
    ...(input.formFillingDate !== undefined
      ? { formFillingDate: input.formFillingDate }
      : {}),
    ...(input.submissionDate !== undefined
      ? { submissionDate: input.submissionDate }
      : {}),
    ...(input.examMonth !== undefined ? { examMonth: input.examMonth } : {}),
    ...(input.examYear !== undefined ? { examYear: input.examYear } : {}),
    ...(input.transactionId !== undefined ? { transactionId: input.transactionId } : {}),
    ...(input.applicationFeeStatus !== undefined
      ? { applicationFeeStatus: input.applicationFeeStatus }
      : {}),
    ...(input.remarks !== undefined ? { remarks: input.remarks } : {}),
    ...(input.formStatus !== undefined ? { formStatus: input.formStatus } : {}),
    ...(input.rollNumber !== undefined ? { rollNumber: input.rollNumber } : {}),
    ...(input.examinationDate !== undefined
      ? { examinationDate: input.examinationDate }
      : {}),
    ...(input.examCentre !== undefined ? { examCentre: input.examCentre } : {}),
    ...(input.admitCardStatus !== undefined
      ? { admitCardStatus: input.admitCardStatus }
      : {}),
    ...(input.resultDate !== undefined ? { resultDate: input.resultDate } : {}),
    ...(input.resultStatus !== undefined ? { resultStatus: input.resultStatus } : {}),
    ...(input.gradeOrMarks !== undefined ? { gradeOrMarks: input.gradeOrMarks } : {}),
    ...(input.certificateStatus !== undefined
      ? { certificateStatus: input.certificateStatus }
      : {}),
    updatedAt: now,
    updatedByUid: actor.uid,
  };

  await ref.set(updated);

  await recordAuditLog({
    action: "NIELIT_APPLICATION_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: applicationId,
    resourceType: "nielitApplication",
    result: "success",
    metadata: {
      studentId: existing.studentId,
      formStatus: updated.formStatus,
      admitCardStatus: updated.admitCardStatus,
      resultStatus: updated.resultStatus,
      certificateStatus: updated.certificateStatus,
    },
  });

  return updated;
}

export async function deleteNielitApplication(
  actor: SessionUser,
  applicationId: string
): Promise<NielitApplicationRecord> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);

  const ref = nielitApplicationsCollection().doc(applicationId);
  const snap = await ref.get();
  const existing = snap.data();
  if (!snap.exists || !existing || existing.instituteId !== institute.id) {
    throw new AuthError(404, "APPLICATION_NOT_FOUND", "Application record not found.");
  }

  await ref.delete();

  await recordAuditLog({
    action: "NIELIT_APPLICATION_DELETED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: applicationId,
    resourceType: "nielitApplication",
    result: "success",
    metadata: {
      studentId: existing.studentId,
      courseType: existing.courseType,
    },
  });

  return existing;
}

export async function getAuthorizedNielitApplication(
  actor: SessionUser,
  applicationId: string,
  requiredPermission: "students:read" | "students:write"
): Promise<{ instituteId: string; application: NielitApplicationRecord }> {
  if (!hasStaffPermission(actor, requiredPermission)) {
    throw new AuthError(403, "FORBIDDEN", `Missing ${requiredPermission} permission.`);
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const snap = await nielitApplicationsCollection().doc(applicationId).get();
  const application = snap.data();
  if (!snap.exists || !application || application.instituteId !== institute.id) {
    throw new AuthError(404, "APPLICATION_NOT_FOUND", "Application record not found.");
  }
  return { instituteId: institute.id, application };
}

export async function saveNielitApplicationAttachment(
  actor: SessionUser,
  applicationId: string,
  kind: NielitAttachmentKind,
  meta: NielitAttachmentMeta
): Promise<NielitApplicationRecord> {
  const { instituteId, application } = await getAuthorizedNielitApplication(
    actor,
    applicationId,
    "students:write"
  );

  const now = new Date().toISOString();
  const updated: NielitApplicationRecord = {
    ...application,
    ...(kind === "formReceipt"
      ? { formReceiptAttachment: meta }
      : { admitCardAttachment: meta }),
    updatedAt: now,
    updatedByUid: actor.uid,
  };

  await nielitApplicationsCollection().doc(applicationId).set(updated);

  await recordAuditLog({
    action: "NIELIT_ATTACHMENT_UPLOADED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId,
    targetId: applicationId,
    resourceType: "nielitApplication",
    result: "success",
    metadata: {
      studentId: application.studentId,
      kind,
      sizeBytes: meta.sizeBytes,
    },
  });

  return updated;
}

/**
 * Pure helper to build a safe XLSX workbook buffer from NIELIT list rows.
 * Exported for unit testing.
 */
export function buildNielitExcelBuffer(rows: NielitStudentListItem[]): Buffer {
  const sheetRows = rows.map((r) => ({
    "Student Name": sanitizeSpreadsheetCell(r.fullName),
    "Student ID": sanitizeSpreadsheetCell(r.studentCode),
    Course: sanitizeSpreadsheetCell(r.courseType),
    "Course Name": sanitizeSpreadsheetCell(r.courseName),
    Batch: sanitizeSpreadsheetCell(r.batchName),
    "Date of Birth": sanitizeSpreadsheetCell(r.dob ?? ""),
    "Mobile Number": sanitizeSpreadsheetCell(r.phone),
    Email: sanitizeSpreadsheetCell(r.email),
    "Admission Date": sanitizeSpreadsheetCell(r.admissionDate ?? ""),
    "Candidate ID": sanitizeSpreadsheetCell(r.candidateId ?? ""),
    "Registration Number": sanitizeSpreadsheetCell(r.registrationNumber ?? ""),
    "Application Number": sanitizeSpreadsheetCell(r.applicationNumber ?? ""),
    "Exam Month & Year": sanitizeSpreadsheetCell(
      formatExamMonthYear(r.examMonth, r.examYear)
    ),
    "Submission Date": sanitizeSpreadsheetCell(r.submissionDate ?? ""),
    "Roll Number": sanitizeSpreadsheetCell(r.rollNumber ?? ""),
    "Form Status": sanitizeSpreadsheetCell(r.formStatus),
    "Admit Card Status": sanitizeSpreadsheetCell(r.admitCardStatus),
    "Result Status": sanitizeSpreadsheetCell(r.resultStatus),
    "Grade / Marks": sanitizeSpreadsheetCell(r.gradeOrMarks ?? ""),
    "Certificate Status": sanitizeSpreadsheetCell(r.certificateStatus),
    Applications: r.applicationCount,
  }));

  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(sheetRows);
  XLSX.utils.book_append_sheet(workbook, worksheet, "NIELIT Students");
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

export async function exportNielitStudentsExcel(
  actor: SessionUser,
  query: NielitListQueryInput
): Promise<{ buffer: Buffer; filename: string; count: number }> {
  if (!hasStaffPermission(actor, "students:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const { rows, appsByStudentId } = await loadInstituteNielitDataset(institute.id);
  const filtered = filterNielitStudentRows(rows, appsByStudentId, query).slice(
    0,
    MAX_EXPORT_ROWS
  );

  const buffer = buildNielitExcelBuffer(filtered);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `nielit-students-${dateStamp}.xlsx`;

  await recordAuditLog({
    action: "NIELIT_EXPORTED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: institute.id,
    resourceType: "nielitExport",
    result: "success",
    metadata: {
      rowCount: filtered.length,
      tab: query.tab,
    },
  });

  return { buffer, filename, count: filtered.length };
}
