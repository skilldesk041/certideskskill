import "server-only";
import type { CollectionReference } from "firebase-admin/firestore";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { studentsCollection } from "@/lib/firebase/firestore";
import { hasStaffPermission } from "@/lib/security/permissions";
import { AuthError } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { generateId } from "@/lib/utils/ids";
import { recordAuditLog } from "./audit.service";
import type { SessionUser } from "@/types/auth";

export type StudyMaterialType = "document" | "link" | "channel" | "video";

export interface StudyMaterialRecord {
  id: string;
  instituteId: string;
  title: string;
  description: string;
  materialType: StudyMaterialType;
  url: string;
  courseId?: string | null | undefined;
  courseName: string;
  status: "active" | "deleted";
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export function isStudyMaterialVisibleToStudent(
  material: Pick<
    StudyMaterialRecord,
    "instituteId" | "status" | "courseId" | "courseName"
  >,
  student: {
    instituteId: string;
    courseId?: string | null | undefined;
    courseName: string;
    enrolledCourseIds?: string[] | undefined;
    enrolledCourseNames?: string[] | undefined;
  }
): boolean {
  if (material.status !== "active" || material.instituteId !== student.instituteId) {
    return false;
  }
  const matCourse = material.courseName.trim().toLowerCase();
  if (!material.courseId && (matCourse === "" || matCourse === "all courses")) {
    return true;
  }
  if (material.courseId) {
    if (student.courseId && material.courseId === student.courseId) return true;
    if (student.enrolledCourseIds?.includes(material.courseId)) return true;
  }
  const stuCourse = student.courseName.trim().toLowerCase();
  if (matCourse && stuCourse && matCourse === stuCourse) {
    return true;
  }
  if (
    student.enrolledCourseNames?.some((name) => name.trim().toLowerCase() === matCourse)
  ) {
    return true;
  }
  return false;
}

function studyMaterialsCol() {
  return getAdminFirestore().collection(
    "study_materials"
  ) as CollectionReference<StudyMaterialRecord>;
}

export async function listInstituteStudyMaterials(
  actor: SessionUser
): Promise<StudyMaterialRecord[]> {
  if (!hasStaffPermission(actor, "courses:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing courses:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const snap = await studyMaterialsCol().where("instituteId", "==", institute.id).get();
  return snap.docs
    .map((d) => d.data())
    .filter((m) => m.status !== "deleted")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listStudentStudyMaterials(
  actor: SessionUser
): Promise<StudyMaterialRecord[]> {
  if (actor.role !== "student" || !actor.instituteId || !actor.studentId) {
    throw new AuthError(403, "FORBIDDEN", "Student session required.");
  }
  const db = getAdminFirestore();
  const [stuSnap, matSnap, coursesSnap] = await Promise.all([
    studentsCollection().doc(actor.studentId).get(),
    studyMaterialsCol().where("instituteId", "==", actor.instituteId).get(),
    db.collection("courses").where("instituteId", "==", actor.instituteId).get(),
  ]);

  const student = stuSnap.data();
  if (
    !stuSnap.exists ||
    !student ||
    student.instituteId !== actor.instituteId ||
    student.status !== "active"
  ) {
    throw new AuthError(403, "FORBIDDEN", "Active student enrollment required.");
  }

  const courses = coursesSnap.docs.map((d) => d.data() as { id: string; name: string });
  const matchedCourse = courses.find(
    (c) =>
      (student.courseId && c.id === student.courseId) ||
      c.name.trim().toLowerCase() === student.courseName.trim().toLowerCase()
  );

  const enrolledNames = [student.courseName];
  if (matchedCourse && !enrolledNames.includes(matchedCourse.name)) {
    enrolledNames.push(matchedCourse.name);
  }

  return matSnap.docs
    .map((d) => d.data())
    .filter((m) =>
      isStudyMaterialVisibleToStudent(m, {
        instituteId: actor.instituteId!,
        courseId: matchedCourse?.id ?? student.courseId ?? null,
        courseName: student.courseName,
        enrolledCourseNames: enrolledNames,
      })
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createStudyMaterial(
  actor: SessionUser,
  input: {
    title: string;
    description: string;
    materialType: StudyMaterialType;
    url: string;
    courseName: string;
  }
): Promise<StudyMaterialRecord> {
  if (!hasStaffPermission(actor, "courses:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing courses:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const id = generateId("MAT");
  const now = new Date().toISOString();

  const record: StudyMaterialRecord = {
    id,
    instituteId: institute.id,
    title: input.title.trim(),
    description: input.description.trim(),
    materialType: input.materialType,
    url: input.url.trim(),
    courseName: input.courseName.trim() || "All Courses",
    status: "active",
    createdBy: actor.uid,
    createdAt: now,
    updatedAt: now,
  };

  await studyMaterialsCol().doc(id).set(record);
  await recordAuditLog({
    action: "COURSE_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: id,
    metadata: { studyMaterialTitle: record.title, type: record.materialType },
  });
  return record;
}

export async function updateStudyMaterial(
  actor: SessionUser,
  materialId: string,
  input: {
    title: string;
    description: string;
    materialType: StudyMaterialType;
    url: string;
    courseName: string;
  }
): Promise<StudyMaterialRecord> {
  if (!hasStaffPermission(actor, "courses:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing courses:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const ref = studyMaterialsCol().doc(materialId);
  const snap = await ref.get();
  const existing = snap.data();
  if (!snap.exists || !existing || existing.instituteId !== institute.id) {
    throw new AuthError(404, "NOT_FOUND", "Study material not found.");
  }

  const updated: StudyMaterialRecord = {
    ...existing,
    title: input.title.trim(),
    description: input.description.trim(),
    materialType: input.materialType,
    url: input.url.trim(),
    courseName: input.courseName.trim() || "All Courses",
    updatedAt: new Date().toISOString(),
  };
  await ref.set(updated);
  return updated;
}

export async function deleteStudyMaterial(actor: SessionUser, materialId: string) {
  if (!hasStaffPermission(actor, "courses:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing courses:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const ref = studyMaterialsCol().doc(materialId);
  const snap = await ref.get();
  const existing = snap.data();
  if (!snap.exists || !existing || existing.instituteId !== institute.id) {
    throw new AuthError(404, "NOT_FOUND", "Study material not found.");
  }
  await ref.update({
    status: "deleted",
    updatedAt: new Date().toISOString(),
  });
  return { deleted: true, id: materialId };
}
