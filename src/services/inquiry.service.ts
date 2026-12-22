import "server-only";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { hasStaffPermission } from "@/lib/security/permissions";
import { AuthError } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import type { SessionUser } from "@/types/auth";

export type InquiryStatus = "new" | "contacted" | "follow_up" | "converted" | "lost";

export interface InquiryFollowUpNote {
  id: string;
  note: string;
  createdAt: string;
  createdBy: string;
}

export interface InquiryRecord {
  id: string;
  instituteId: string;
  studentName: string;
  phone: string;
  email: string;
  courseInterest: string;
  source: string;
  status: InquiryStatus;
  followUpDate: string;
  notes: string;
  followUps: InquiryFollowUpNote[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

function inquiriesCol() {
  return getAdminFirestore().collection("inquiries");
}

export async function listInquiries(actor: SessionUser): Promise<InquiryRecord[]> {
  if (!hasStaffPermission(actor, "students:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const snap = await inquiriesCol().where("instituteId", "==", institute.id).get();
  return snap.docs
    .map((d) => d.data() as InquiryRecord & { deleted?: boolean })
    .filter((item) => !item.deleted)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createInquiry(
  actor: SessionUser,
  input: {
    studentName: string;
    phone: string;
    email?: string | undefined;
    courseInterest?: string | undefined;
    source?: string | undefined;
    followUpDate?: string | undefined;
    notes?: string | undefined;
  }
): Promise<InquiryRecord> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const ref = inquiriesCol().doc();
  const now = new Date().toISOString();
  const record: InquiryRecord = {
    id: ref.id,
    instituteId: institute.id,
    studentName: input.studentName.trim(),
    phone: input.phone.trim(),
    email: (input.email ?? "").trim(),
    courseInterest: (input.courseInterest ?? "").trim(),
    source: (input.source ?? "Walk-in").trim(),
    status: "new",
    followUpDate: (input.followUpDate ?? "").trim(),
    notes: (input.notes ?? "").trim(),
    followUps: input.notes?.trim()
      ? [
          {
            id: `${Date.now()}`,
            note: input.notes.trim(),
            createdAt: now,
            createdBy: actor.email || actor.uid,
          },
        ]
      : [],
    createdBy: actor.email || actor.uid,
    createdAt: now,
    updatedAt: now,
  };
  await ref.set(record);
  return record;
}

export async function updateInquiry(
  actor: SessionUser,
  input: {
    id: string;
    prospectName?: string | undefined;
    phone?: string | undefined;
    email?: string | undefined;
    courseId?: string | undefined;
    courseName?: string | undefined;
    source?: string | undefined;
    status?: InquiryStatus | undefined;
    followUpDate?: string | undefined;
    followUpNote?: string | undefined;
    archived?: boolean | undefined;
    deleted?: boolean | undefined;
  }
): Promise<InquiryRecord> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const ref = inquiriesCol().doc(input.id);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new AuthError(404, "NOT_FOUND", "Inquiry not found.");
  }
  const existing = snap.data() as InquiryRecord & {
    archived?: boolean;
    archivedAt?: string | null;
  };
  if (existing.instituteId !== institute.id) {
    throw new AuthError(403, "FORBIDDEN", "Access denied to this inquiry.");
  }
  const now = new Date().toISOString();
  const nextFollowUps = [...(existing.followUps ?? [])];
  if (input.followUpNote?.trim()) {
    nextFollowUps.unshift({
      id: `${Date.now()}`,
      note: input.followUpNote.trim(),
      createdAt: now,
      createdBy: actor.email || actor.uid,
    });
  }
  const updated = {
    ...existing,
    studentName: input.prospectName?.trim() || existing.studentName,
    phone: input.phone?.trim() || existing.phone,
    email: input.email !== undefined ? input.email.trim() : existing.email,
    courseInterest:
      input.courseName !== undefined ? input.courseName : existing.courseInterest,
    source: input.source?.trim() || existing.source,
    status: input.status ?? existing.status,
    followUpDate:
      input.followUpDate !== undefined
        ? input.followUpDate.trim()
        : existing.followUpDate,
    followUps: nextFollowUps,
    archived:
      input.archived !== undefined ? input.archived : (existing.archived ?? false),
    archivedAt:
      input.archived === true
        ? now
        : input.archived === false
          ? null
          : (existing.archivedAt ?? null),
    updatedAt: now,
  } as InquiryRecord;
  await ref.set(updated, { merge: true });
  return updated;
}

export async function deleteInquiry(
  actor: SessionUser,
  id: string,
  permanent = false
): Promise<void> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const ref = inquiriesCol().doc(id);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new AuthError(404, "NOT_FOUND", "Inquiry not found.");
  }
  const existing = snap.data() as InquiryRecord;
  if (existing.instituteId !== institute.id) {
    throw new AuthError(403, "FORBIDDEN", "Access denied to this inquiry.");
  }
  if (permanent && actor.role === "super_admin") {
    await ref.delete();
    return;
  }
  const now = new Date().toISOString();
  await ref.set({ deleted: true, deletedAt: now, updatedAt: now }, { merge: true });
}
