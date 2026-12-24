import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";
import { listBatches, listCourses } from "@/services/academic.service";
import {
  addStudentDocument,
  applyStudentFeeWaiver,
  archiveStudent,
  changeStudentType,
  checkStudentCertificateEligibilitySummary,
  deleteStudentDocument,
  extendCourseDuration,
  listStudentDocuments,
  listStudentEnrollmentHistory,
  reactivateStudent,
  setStudentFeeFreeze,
  transferStudentBatch,
  transferStudentCourse,
  updateStudentProfileNoteStatus,
  updateStudentTags,
} from "@/services/student-lifecycle.service";

const lifecycleActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("change_type"),
    studentType: z.enum(["regular", "certificate_only", "private", "online", "hybrid"]),
    certificateFeePaise: z.number().int().min(0).max(100_000_000).optional(),
    preview: z.boolean().optional(),
    confirmationVersion: z.string().max(65536).optional(),
    reason: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("update_tags"),
    tags: z.array(z.string().trim().max(32)).max(12),
  }),
  z.object({
    action: z.literal("transfer_batch"),
    batchId: z.string().trim().nullable().optional(),
    batchName: z.string().trim().min(1).max(80),
    effectiveDate: z.string().trim().optional(),
    reason: z.string().trim().min(3, "Reason is required.").max(400),
  }),
  z.object({
    action: z.literal("transfer_course"),
    courseId: z.string().trim().nullable().optional(),
    courseName: z.string().trim().min(2).max(120),
    batchId: z.string().trim().nullable().optional(),
    batchName: z.string().trim().max(80).optional(),
    sessionToDate: z.string().trim().optional(),
    adjustFeePaise: z.number().int().optional(),
    effectiveDate: z.string().trim().optional(),
    reason: z.string().trim().min(3, "Reason is required.").max(400),
  }),
  z.object({
    action: z.literal("extend_duration"),
    newEndDate: z.string().date("Enter a valid end date (YYYY-MM-DD)."),
    additionalFeePaise: z.number().int().min(0).optional(),
    reason: z.string().trim().min(3, "Reason is required.").max(400),
  }),
  z.object({
    action: z.literal("freeze_fees"),
    frozen: z.boolean(),
    reason: z.string().trim().min(3, "Reason is required.").max(400),
  }),
  z.object({
    action: z.literal("apply_waiver"),
    waiverType: z.enum(["partial", "full"]),
    amountPaise: z.number().int().min(0),
    reason: z.string().trim().min(3, "Reason is required.").max(400),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
  }),
  z.object({
    action: z.literal("reactivate"),
    effectiveDate: z.string().trim().optional(),
    batchId: z.string().trim().nullable().optional(),
    batchName: z.string().trim().max(80).optional(),
    restorePortalAccess: z.boolean().optional(),
    resumeFees: z.boolean().optional(),
    reason: z.string().trim().min(3, "Reason is required.").max(400),
  }),
  z.object({
    action: z.literal("archive"),
    reason: z.string().trim().min(3, "Reason is required.").max(400),
  }),
  z.object({
    action: z.literal("add_document"),
    title: z.string().trim().min(2).max(120),
    category: z.enum([
      "id_proof",
      "photo",
      "marksheet",
      "certificate",
      "receipt",
      "other",
    ]),
    url: z
      .string()
      .trim()
      .url("Enter a valid https:// document URL.")
      .refine((u) => u.startsWith("https://") || u.startsWith("http://"), {
        message: "Only HTTP/HTTPS URLs are allowed.",
      }),
    notes: z.string().trim().max(400).optional(),
  }),
  z.object({
    action: z.literal("delete_document"),
    documentId: z.string().trim().min(1),
  }),
  z.object({
    action: z.literal("update_note_status"),
    noteId: z.string().trim().min(1),
    status: z.enum(["pending", "completed"]),
  }),
]);

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { id } = await context.params;
    const section = request.nextUrl.searchParams.get("section") ?? "all";

    if (section === "enrollment") {
      const history = await listStudentEnrollmentHistory(actor, id);
      return jsonOk({ enrollmentHistory: history });
    }
    if (section === "documents") {
      const documents = await listStudentDocuments(actor, id);
      return jsonOk({ documents });
    }
    if (section === "eligibility") {
      const eligibility = await checkStudentCertificateEligibilitySummary(actor, id);
      return jsonOk({ eligibility });
    }
    if (section === "catalog") {
      const [courses, batches] = await Promise.all([
        listCourses(actor).catch(() => []),
        listBatches(actor).catch(() => []),
      ]);
      return jsonOk({ courses, batches });
    }

    const [enrollmentHistory, documents, eligibility] = await Promise.all([
      listStudentEnrollmentHistory(actor, id),
      listStudentDocuments(actor, id),
      checkStudentCertificateEligibilitySummary(actor, id),
    ]);
    return jsonOk({ enrollmentHistory, documents, eligibility });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { id } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    const parsed = lifecycleActionSchema.safeParse(body);

    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid lifecycle action payload."
      );
    }

    const data = parsed.data;
    switch (data.action) {
      case "change_type": {
        const result = await changeStudentType(actor, id, {
          studentType: data.studentType,
          ...(data.reason !== undefined ? { reason: data.reason } : {}),
          ...(data.certificateFeePaise !== undefined
            ? { certificateFeePaise: data.certificateFeePaise }
            : {}),
          ...(data.preview !== undefined ? { preview: data.preview } : {}),
          ...(data.confirmationVersion !== undefined
            ? { confirmationVersion: data.confirmationVersion }
            : {}),
        });
        return jsonOk(result);
      }
      case "update_tags": {
        const student = await updateStudentTags(actor, id, data.tags);
        return jsonOk({ student });
      }
      case "transfer_batch": {
        const student = await transferStudentBatch(actor, id, {
          batchName: data.batchName,
          reason: data.reason,
          ...(data.batchId !== undefined ? { batchId: data.batchId } : {}),
          ...(data.effectiveDate !== undefined
            ? { effectiveDate: data.effectiveDate }
            : {}),
        });
        return jsonOk({ student });
      }
      case "transfer_course": {
        const student = await transferStudentCourse(actor, id, {
          courseName: data.courseName,
          reason: data.reason,
          ...(data.courseId !== undefined ? { courseId: data.courseId } : {}),
          ...(data.batchId !== undefined ? { batchId: data.batchId } : {}),
          ...(data.batchName !== undefined ? { batchName: data.batchName } : {}),
          ...(data.sessionToDate !== undefined
            ? { sessionToDate: data.sessionToDate }
            : {}),
          ...(data.adjustFeePaise !== undefined
            ? { adjustFeePaise: data.adjustFeePaise }
            : {}),
          ...(data.effectiveDate !== undefined
            ? { effectiveDate: data.effectiveDate }
            : {}),
        });
        return jsonOk({ student });
      }
      case "extend_duration": {
        const student = await extendCourseDuration(actor, id, {
          newEndDate: data.newEndDate,
          reason: data.reason,
          ...(data.additionalFeePaise !== undefined
            ? { additionalFeePaise: data.additionalFeePaise }
            : {}),
        });
        return jsonOk({ student });
      }
      case "freeze_fees": {
        const student = await setStudentFeeFreeze(actor, id, {
          frozen: data.frozen,
          reason: data.reason,
        });
        return jsonOk({ student });
      }
      case "apply_waiver": {
        const result = await applyStudentFeeWaiver(actor, id, {
          waiverType: data.waiverType,
          amountPaise: data.amountPaise,
          reason: data.reason,
          ...(data.idempotencyKey !== undefined
            ? { idempotencyKey: data.idempotencyKey }
            : {}),
        });
        return jsonOk(result);
      }
      case "reactivate": {
        const student = await reactivateStudent(actor, id, {
          reason: data.reason,
          ...(data.effectiveDate !== undefined
            ? { effectiveDate: data.effectiveDate }
            : {}),
          ...(data.batchId !== undefined ? { batchId: data.batchId } : {}),
          ...(data.batchName !== undefined ? { batchName: data.batchName } : {}),
          ...(data.restorePortalAccess !== undefined
            ? { restorePortalAccess: data.restorePortalAccess }
            : {}),
          ...(data.resumeFees !== undefined ? { resumeFees: data.resumeFees } : {}),
        });
        return jsonOk({ student });
      }
      case "archive": {
        const student = await archiveStudent(actor, id, { reason: data.reason });
        return jsonOk({ student });
      }
      case "add_document": {
        const document = await addStudentDocument(actor, id, {
          title: data.title,
          category: data.category,
          url: data.url,
          ...(data.notes !== undefined ? { notes: data.notes } : {}),
        });
        return jsonOk({ document });
      }
      case "delete_document": {
        await deleteStudentDocument(actor, id, data.documentId);
        return jsonOk({ deleted: true });
      }
      case "update_note_status": {
        await updateStudentProfileNoteStatus(actor, id, data.noteId, data.status);
        return jsonOk({ updated: true });
      }
    }
  } catch (error) {
    return handleApiError(error);
  }
}
