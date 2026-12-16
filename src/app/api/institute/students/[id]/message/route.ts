import { NextRequest } from "next/server";
import { z } from "zod";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { institutesCollection, studentsCollection } from "@/lib/firebase/firestore";
import { requireSessionUser } from "@/lib/security/session";
import { sendInstitutePopupMessage } from "@/services/popup-messages.service";
import { getInstitutePaymentSettingsById } from "@/services/institute-ops.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

const sendStudentMessageSchema = z.object({
  category: z
    .enum(["announcement", "fee_reminder", "exam_notice", "billing_alert", "urgent"])
    .default("announcement"),
  title: z.string().trim().min(2, "Title is required.").max(120),
  message: z.string().trim().min(2, "Message is required.").max(1000),
});

function resolveTemplateVars(raw: string, vars: Record<string, string>): string {
  let out = raw;
  for (const [key, val] of Object.entries(vars)) {
    out = out.replaceAll(`{${key}}`, val);
  }
  return out;
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { id } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    const parsed = sendStudentMessageSchema.safeParse(body);

    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid message payload."
      );
    }

    const db = getAdminFirestore();
    const [stuSnap, instSnap, plansSnap, paySettings] = await Promise.all([
      studentsCollection().doc(id).get(),
      actor.instituteId
        ? institutesCollection().doc(actor.instituteId).get()
        : Promise.resolve(null),
      db.collection("student_fee_plans").where("studentId", "==", id).get(),
      actor.instituteId
        ? getInstitutePaymentSettingsById(actor.instituteId)
        : Promise.resolve(null),
    ]);

    const stu = stuSnap.data();
    const inst = instSnap?.data();
    const pendingPaise = plansSnap.docs
      .map((d) => d.data() as { instituteId?: string; pendingPaise?: number })
      .filter((p) => p.instituteId === actor.instituteId)
      .reduce((s, p) => s + Math.max(0, Number(p.pendingPaise ?? 0)), 0);

    const vars: Record<string, string> = {
      studentName: stu?.fullName ?? "Student",
      instituteName: inst?.name ?? "Your Institute",
      courseName: stu?.courseName ?? "Course",
      pendingAmount: `₹${(pendingPaise / 100).toFixed(2)}`,
      dueDate: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
      whatsappNumber: paySettings?.whatsappNumber || inst?.phone || "",
    };

    const resolvedTitle = resolveTemplateVars(parsed.data.title, vars);
    const resolvedMessage = resolveTemplateVars(parsed.data.message, vars);

    const record = await sendInstitutePopupMessage(actor, {
      targetType: "student",
      studentId: id,
      category: parsed.data.category,
      title: resolvedTitle,
      message: resolvedMessage,
      ...(parsed.data.category === "fee_reminder"
        ? { ctaLabel: "Pay Now", ctaHref: "/student/fees?pay=1" }
        : {}),
    });

    return jsonOk({ sent: true, record }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
