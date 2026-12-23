import "server-only";
import type { CollectionReference } from "firebase-admin/firestore";
import { getAdminFirestore } from "@/lib/firebase/admin";
import {
  computeMonthlyDueBreakdown,
  resolveFeeStartMonth,
} from "@/lib/finance/monthly-dues";
import {
  feeReceiptsCollection,
  feeRefundsCollection,
  feeStructuresCollection,
  instituteAccountsCollection,
  instituteCategoriesCollection,
  instituteLedgerEntriesCollection,
  studentsCollection,
} from "@/lib/firebase/firestore";
import { hasStaffPermission } from "@/lib/security/permissions";
import { AuthError } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { generateId } from "@/lib/utils/ids";
import { recordAuditLog } from "./audit.service";
import type { SessionUser } from "@/types/auth";
import type { FeePaymentRecord, StudentFeePlanRecord } from "@/types/academic";
import type {
  FeeFrequency,
  FeePaymentMethod,
  FeeReceiptRecord,
  FeeRefundRecord,
  FeeStructureRecord,
  InstituteAccountRecord,
  InstituteCategoryRecord,
  InstituteLedgerEntryRecord,
} from "@/types/finance";

function feePlansCol() {
  return getAdminFirestore().collection(
    "student_fee_plans"
  ) as CollectionReference<StudentFeePlanRecord>;
}

function feePaymentsCol() {
  return getAdminFirestore().collection(
    "fee_payments"
  ) as CollectionReference<FeePaymentRecord>;
}

function notificationsCol() {
  return getAdminFirestore().collection("notifications");
}

export function formatReceiptNumber(
  instituteCode: string,
  seqNumber: number,
  date = new Date()
): string {
  const year = date.getUTCFullYear();
  const padded = String(seqNumber).padStart(4, "0");
  return `RCP-${instituteCode}-${year}-${padded}`;
}

export type FinanceDateRangeKey =
  "today" | "week" | "month" | "last_month" | "fy" | "all" | "custom";

function resolveDateBounds(
  range: FinanceDateRangeKey = "month",
  customFrom?: string,
  customTo?: string
): { startIso: string; endIso: string } {
  const now = new Date();
  const endOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    23,
    59,
    59,
    999
  );
  if (range === "all") {
    return {
      startIso: "1970-01-01T00:00:00.000Z",
      endIso: "2099-12-31T23:59:59.999Z",
    };
  }
  if (range === "today") {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    return { startIso: start.toISOString(), endIso: endOfToday.toISOString() };
  }
  if (range === "week") {
    const start = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - 6,
      0,
      0,
      0,
      0
    );
    return { startIso: start.toISOString(), endIso: endOfToday.toISOString() };
  }
  if (range === "last_month") {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    return { startIso: start.toISOString(), endIso: end.toISOString() };
  }
  if (range === "fy") {
    const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    const start = new Date(fyStartYear, 3, 1, 0, 0, 0, 0);
    return { startIso: start.toISOString(), endIso: endOfToday.toISOString() };
  }
  if (range === "custom" && customFrom && customTo) {
    return {
      startIso: `${customFrom.slice(0, 10)}T00:00:00.000Z`,
      endIso: `${customTo.slice(0, 10)}T23:59:59.999Z`,
    };
  }
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  return { startIso: monthStart.toISOString(), endIso: endOfToday.toISOString() };
}

export async function getInstituteFinanceOverview(
  actor: SessionUser,
  filter: {
    range?: FinanceDateRangeKey | undefined;
    from?: string | undefined;
    to?: string | undefined;
  } = {}
) {
  if (!hasStaffPermission(actor, "fees:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);

  const [plansSnap, paymentsSnap, receiptsSnap, refundsSnap, ledgerSnap, accountsSnap] =
    await Promise.all([
      feePlansCol().where("instituteId", "==", institute.id).get(),
      feePaymentsCol().where("instituteId", "==", institute.id).get(),
      feeReceiptsCollection().where("instituteId", "==", institute.id).get(),
      feeRefundsCollection().where("instituteId", "==", institute.id).get(),
      instituteLedgerEntriesCollection().where("instituteId", "==", institute.id).get(),
      instituteAccountsCollection().where("instituteId", "==", institute.id).get(),
    ]);

  const plans = plansSnap.docs.map((d) => d.data());
  const payments = paymentsSnap.docs.map((d) => d.data());
  const receipts = receiptsSnap.docs.map((d) => d.data());
  const refunds = refundsSnap.docs.map((d) => d.data());
  const ledgerEntries = ledgerSnap.docs.map((d) => d.data());
  let accounts = accountsSnap.docs.map((d) => d.data());
  if (accounts.length === 0) {
    accounts = await ensureDefaultInstituteAccounts(institute.id);
  }

  const rangeKey = filter.range ?? "month";
  const { startIso, endIso } = resolveDateBounds(rangeKey, filter.from, filter.to);
  const inRange = (iso: string) => iso >= startIso && iso <= endIso;

  const activeReceipts = receipts.filter((r) => r.status !== "cancelled");
  const rangedReceipts = activeReceipts.filter((r) => inRange(r.issuedAt));

  const now = new Date();
  const todayPrefix = now.toISOString().slice(0, 10);
  const monthPrefix = now.toISOString().slice(0, 7);

  let todayCollectionPaise = 0;
  let monthCollectionPaise = 0;
  let periodCollectionPaise = 0;
  const methodTotalsPaise: Record<string, number> = {};
  const dailyCollectionMap = new Map<string, number>();
  const dailyIncomeMap = new Map<string, number>();
  const dailyExpenseMap = new Map<string, number>();

  for (const r of activeReceipts) {
    if (r.issuedAt.startsWith(todayPrefix)) {
      todayCollectionPaise += r.amountPaise;
    }
    if (r.issuedAt.startsWith(monthPrefix)) {
      monthCollectionPaise += r.amountPaise;
    }
  }

  for (const r of rangedReceipts) {
    periodCollectionPaise += r.amountPaise;
    const method = r.paymentMethod ?? "cash";
    methodTotalsPaise[method] = (methodTotalsPaise[method] ?? 0) + r.amountPaise;
    const day = r.issuedAt.slice(0, 10);
    dailyCollectionMap.set(day, (dailyCollectionMap.get(day) ?? 0) + r.amountPaise);
    dailyIncomeMap.set(day, (dailyIncomeMap.get(day) ?? 0) + r.amountPaise);
  }

  let totalOutstandingPaise = 0;
  let paidStudents = 0;
  let partialStudents = 0;
  let pendingStudents = 0;

  for (const plan of plans) {
    totalOutstandingPaise += plan.pendingPaise;
    if (plan.pendingPaise <= 0) {
      paidStudents += 1;
    } else if (plan.paidPaise > 0) {
      partialStudents += 1;
    } else {
      pendingStudents += 1;
    }
  }

  const rangedRefunds = refunds.filter((r) => {
    const st = (r.status ?? "processed").toLowerCase();
    return st !== "cancelled" && st !== "failed" && inRange(r.createdAt);
  });
  const totalRefundedPaise = rangedRefunds.reduce((sum, r) => sum + r.amountPaise, 0);

  const rangedIncomeEntries = ledgerEntries.filter(
    (e) =>
      e.entryType === "income" && e.status === "posted" && inRange(e.date || e.createdAt)
  );
  const rangedExpenseEntries = ledgerEntries.filter(
    (e) =>
      e.entryType === "expense" &&
      e.status === "posted" &&
      e.categoryId !== "fee_refund" &&
      inRange(e.date || e.createdAt)
  );

  for (const e of rangedIncomeEntries) {
    const day = (e.date || e.createdAt).slice(0, 10);
    dailyIncomeMap.set(day, (dailyIncomeMap.get(day) ?? 0) + e.amountPaise);
  }
  for (const e of rangedExpenseEntries) {
    const day = (e.date || e.createdAt).slice(0, 10);
    dailyExpenseMap.set(day, (dailyExpenseMap.get(day) ?? 0) + e.amountPaise);
  }

  const otherIncomePaise = rangedIncomeEntries.reduce((sum, e) => sum + e.amountPaise, 0);
  const totalExpensesPaise = rangedExpenseEntries.reduce(
    (sum, e) => sum + e.amountPaise,
    0
  );
  const totalFeesCollectedPaise = activeReceipts.reduce(
    (sum, r) => sum + r.amountPaise,
    0
  );

  const allDays = Array.from(
    new Set([
      ...dailyCollectionMap.keys(),
      ...dailyIncomeMap.keys(),
      ...dailyExpenseMap.keys(),
    ])
  ).sort();

  const collectionTrend = allDays.map((day) => ({
    label: day.slice(5),
    date: day,
    amountPaise: dailyCollectionMap.get(day) ?? 0,
  }));

  const incomeVsExpenseTrend = allDays.map((day) => ({
    label: day.slice(5),
    date: day,
    incomePaise: dailyIncomeMap.get(day) ?? 0,
    expensePaise: dailyExpenseMap.get(day) ?? 0,
  }));

  return {
    instituteId: institute.id,
    instituteName: institute.name,
    range: rangeKey,
    todayCollectionPaise,
    monthCollectionPaise,
    periodCollectionPaise,
    totalFeesCollectedPaise,
    totalOutstandingPaise,
    totalRefundedPaise,
    paidStudents,
    partialStudents,
    pendingStudents,
    otherIncomePaise,
    totalExpensesPaise,
    operationalSurplusPaise:
      periodCollectionPaise + otherIncomePaise - totalRefundedPaise - totalExpensesPaise,
    methodTotalsPaise,
    collectionTrend,
    incomeVsExpenseTrend,
    plans: plans.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    payments: payments.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    receipts: receipts.sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)),
    refunds: refunds.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    accounts,
    ledgerEntries: ledgerEntries.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

export async function listFeeStructures(actor: SessionUser) {
  if (!hasStaffPermission(actor, "fees:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const snap = await feeStructuresCollection()
    .where("instituteId", "==", institute.id)
    .get();
  return snap.docs
    .map((d) => d.data())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createFeeStructure(
  actor: SessionUser,
  input: {
    name: string;
    courseName: string;
    frequency: FeeFrequency;
    amountRupees: number;
    admissionFeeRupees?: number | undefined;
    lateFeeRupees?: number | undefined;
    dueDayOfMonth?: number | null | undefined;
    discountEligible?: boolean | undefined;
    effectiveFrom?: string | undefined;
  }
): Promise<FeeStructureRecord> {
  if (!hasStaffPermission(actor, "fees:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const amountPaise = Math.round(input.amountRupees * 100);
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    throw new AuthError(400, "INVALID_AMOUNT", "Fee amount must be positive.");
  }

  const now = new Date().toISOString();
  const id = generateId("FST");
  const record: FeeStructureRecord = {
    id,
    instituteId: institute.id,
    name: input.name.trim(),
    courseName: input.courseName.trim(),
    frequency: input.frequency,
    amountPaise,
    admissionFeePaise: Math.max(0, Math.round((input.admissionFeeRupees ?? 0) * 100)),
    lateFeePaise: Math.max(0, Math.round((input.lateFeeRupees ?? 0) * 100)),
    dueDayOfMonth: input.dueDayOfMonth ?? null,
    discountEligible: input.discountEligible ?? true,
    effectiveFrom: input.effectiveFrom || now.slice(0, 10),
    status: "active",
    createdBy: actor.uid,
    createdAt: now,
    updatedAt: now,
  };

  await feeStructuresCollection().doc(id).set(record);
  await recordAuditLog({
    action: "FEE_STRUCTURE_CREATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: id,
    metadata: { name: record.name, amountPaise: record.amountPaise },
  });
  return record;
}

export async function collectInstituteFee(
  actor: SessionUser,
  input: {
    feePlanId?: string | undefined;
    studentId?: string | undefined;
    totalFeeRupees?: number | undefined;
    amountRupees: number;
    discountRupees?: number | undefined;
    method: FeePaymentMethod;
    feePeriod?: string | undefined;
    expectedFeeStartMonth?: string | undefined;
    paymentDate?: string | undefined;
    reference?: string | undefined;
    accountId?: string | undefined;
  }
): Promise<{
  payment: FeePaymentRecord;
  receipt: FeeReceiptRecord;
  plan: StudentFeePlanRecord;
}> {
  if (!hasStaffPermission(actor, "fees:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const amountPaise = Math.round(input.amountRupees * 100);
  const extraDiscountPaise = Math.max(0, Math.round((input.discountRupees ?? 0) * 100));

  if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    throw new AuthError(400, "INVALID_AMOUNT", "Payment amount must be positive.");
  }

  let resolvedPlanId = input.feePlanId?.trim() || "";
  let newPlan: StudentFeePlanRecord | undefined;
  if (!resolvedPlanId && input.studentId) {
    const existingForStudent = await feePlansCol()
      .where("instituteId", "==", institute.id)
      .where("studentId", "==", input.studentId)
      .limit(1)
      .get();

    if (!existingForStudent.empty && existingForStudent.docs[0]) {
      resolvedPlanId = existingForStudent.docs[0].id;
    } else {
      const stSnap = await studentsCollection().doc(input.studentId).get();
      const st = stSnap.data();
      if (!stSnap.exists || !st || st.instituteId !== institute.id) {
        throw new AuthError(404, "STUDENT_NOT_FOUND", "Selected student not found.");
      }
      const { getAdminFirestore: getDb } = await import("@/lib/firebase/admin");
      const coursesSnap = st.courseId
        ? await getDb().collection("courses").doc(st.courseId).get()
        : null;
      const matchedCourse = coursesSnap?.exists
        ? (coursesSnap.data() as {
            feePaise?: number;
            monthlyFeePaise?: number;
            durationMonths?: number;
            admissionFeePaise?: number;
          })
        : null;

      const courseDefaultPaise = matchedCourse?.feePaise ?? 0;
      const totalPaise = Math.max(
        amountPaise + extraDiscountPaise,
        input.totalFeeRupees
          ? Math.round(input.totalFeeRupees * 100)
          : courseDefaultPaise > 0
            ? courseDefaultPaise
            : amountPaise
      );
      const newPlanId = `FPL_${st.id}`;
      const nowIso = new Date().toISOString();
      newPlan = {
        id: newPlanId,
        instituteId: institute.id,
        studentId: st.id,
        studentCode: st.studentCode,
        studentName: st.fullName,
        courseName: st.courseName,
        totalFeePaise: totalPaise,
        ...(matchedCourse?.monthlyFeePaise
          ? { monthlyFeePaise: matchedCourse.monthlyFeePaise }
          : {}),
        ...(matchedCourse?.durationMonths
          ? { durationMonths: matchedCourse.durationMonths }
          : {}),
        ...(matchedCourse?.admissionFeePaise
          ? { admissionFeePaise: matchedCourse.admissionFeePaise }
          : {}),
        discountPaise: 0,
        paidPaise: 0,
        pendingPaise: totalPaise,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      resolvedPlanId = newPlanId;
    }
  }

  if (!resolvedPlanId) {
    throw new AuthError(400, "VALIDATION_ERROR", "Select a student or fee plan.");
  }

  const db = getAdminFirestore();
  const planRef = feePlansCol().doc(resolvedPlanId);
  const existingReceiptsSnap = await feeReceiptsCollection()
    .where("instituteId", "==", institute.id)
    .get();
  const nextReceiptSeq = existingReceiptsSnap.size + 1;

  const result = await db.runTransaction(async (tx) => {
    const planSnap = await tx.get(planRef);
    let plan = planSnap.data();
    if (!planSnap.exists && newPlan) {
      const student = (await tx.get(studentsCollection().doc(newPlan.studentId))).data();
      if (!student || student.instituteId !== institute.id) {
        throw new AuthError(404, "STUDENT_NOT_FOUND", "Selected student not found.");
      }
      const feeStartMonth = resolveFeeStartMonth(
        student.feeStartMonth,
        student.sessionFromDate,
        student.admissionDate,
        student.createdAt,
        newPlan.createdAt
      );
      plan = { ...newPlan, feeStartMonth, startDate: `${feeStartMonth}-01` };
    }
    if (!plan || plan.instituteId !== institute.id) {
      throw new AuthError(404, "FEE_PLAN_NOT_FOUND", "Student fee plan not found.");
    }
    if (
      input.expectedFeeStartMonth &&
      input.expectedFeeStartMonth !==
        resolveFeeStartMonth(plan.feeStartMonth, plan.startDate, plan.createdAt)
    ) {
      throw new AuthError(
        409,
        "FEE_SCHEDULE_CHANGED",
        "The fee start month changed. Review the updated installments before collecting payment."
      );
    }

    const totalSettlement = amountPaise + extraDiscountPaise;
    if (totalSettlement > plan.pendingPaise) {
      throw new AuthError(
        400,
        "OVERPAYMENT_NOT_ALLOWED",
        `Amount + discount (₹${(totalSettlement / 100).toFixed(2)}) exceeds pending balance (₹${(plan.pendingPaise / 100).toFixed(2)}).`
      );
    }

    const now = new Date().toISOString();
    const paymentId = generateId("FPY");
    const receiptId = generateId("FRC");
    const receiptNumber = formatReceiptNumber(institute.code, nextReceiptSeq);
    const nextPaid = plan.paidPaise + amountPaise;
    const nextDiscount = plan.discountPaise + extraDiscountPaise;
    const nextPending = plan.pendingPaise - totalSettlement;

    const effectivePaidAt = input.paymentDate?.trim()
      ? `${input.paymentDate.trim()}T12:00:00.000Z`
      : now;

    const payment: FeePaymentRecord = {
      id: paymentId,
      receiptNo: receiptNumber,
      instituteId: institute.id,
      feePlanId: plan.id,
      studentId: plan.studentId,
      studentName: plan.studentName,
      amountPaise,
      paymentMode:
        input.method === "razorpay"
          ? "upi"
          : input.method === "other"
            ? "bank_transfer"
            : input.method,
      note: input.reference?.trim() || input.feePeriod?.trim() || "Fee installment",
      collectedByUid: actor.uid,
      paidAt: effectivePaidAt,
      createdAt: now,
    };

    let resolvedAccountId: string | null = input.accountId ?? null;
    if (!resolvedAccountId) {
      const accsSnap = await instituteAccountsCollection()
        .where("instituteId", "==", institute.id)
        .get();
      const wantType = input.method === "cash" ? "cash" : "bank";
      const activeAccs = accsSnap.docs
        .map((d) => d.data())
        .filter((a) => a.status === "active");
      resolvedAccountId =
        activeAccs.find((a) => a.accountType === wantType)?.id ??
        activeAccs[0]?.id ??
        null;
    }

    const receipt: FeeReceiptRecord = {
      id: receiptId,
      receiptNumber,
      instituteId: institute.id,
      instituteName: institute.name,
      studentId: plan.studentId,
      studentCode: plan.studentCode,
      studentName: plan.studentName,
      courseName: plan.courseName,
      feePlanId: plan.id,
      paymentId,
      feePeriod: input.feePeriod?.trim() || "Installment",
      amountPaise,
      discountPaise: extraDiscountPaise,
      remainingDuesPaise: nextPending,
      paymentMethod: input.method,
      accountId: resolvedAccountId,
      transactionRef: input.reference?.trim() || null,
      issuedByUid: actor.uid,
      status: "issued",
      issuedAt: effectivePaidAt,
    };

    const updatedPlan: StudentFeePlanRecord = {
      ...plan,
      paidPaise: nextPaid,
      discountPaise: nextDiscount,
      pendingPaise: nextPending,
      updatedAt: now,
    };

    if (resolvedAccountId) {
      const accRef = instituteAccountsCollection().doc(resolvedAccountId);
      const accSnap = await tx.get(accRef);
      const acc = accSnap.data();
      if (accSnap.exists && acc && acc.instituteId === institute.id) {
        tx.update(accRef, {
          ledgerBalancePaise: acc.ledgerBalancePaise + amountPaise,
          updatedAt: now,
        });
      }
    }

    const existingPaidByLabel = { ...plan.paidByLabel };
    const selectedLabels = (input.feePeriod ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (selectedLabels.length > 0) {
      const currentSchedule = computeMonthlyDueBreakdown(plan);
      let rem = totalSettlement;
      for (const inst of currentSchedule.installments) {
        if (rem <= 0) break;
        if (selectedLabels.includes(inst.label) && inst.pendingPaise > 0) {
          const alloc = Math.min(inst.pendingPaise, rem);
          existingPaidByLabel[inst.label] =
            (existingPaidByLabel[inst.label] ?? 0) + alloc;
          rem -= alloc;
        }
      }
    }

    updatedPlan.paidByLabel = existingPaidByLabel;
    tx.set(planRef, updatedPlan, { merge: true });
    tx.set(feePaymentsCol().doc(paymentId), payment);
    tx.set(feeReceiptsCollection().doc(receiptId), receipt);

    return { payment, receipt, plan: updatedPlan };
  });

  // Create student notification after committed fee payment
  const studentSnap = await studentsCollection().doc(result.plan.studentId).get();
  const student = studentSnap.data();
  const notifId = generateId("NTF");
  await notificationsCol()
    .doc(notifId)
    .set({
      id: notifId,
      instituteId: institute.id,
      studentId: result.plan.studentId,
      studentUid: student?.uid ?? null,
      audience: "student",
      type: "fee_payment_received",
      title: `Fee Receipt ${result.receipt.receiptNumber}`,
      message: `Payment of ₹${(amountPaise / 100).toFixed(2)} received via ${input.method.toUpperCase()}. Remaining balance: ₹${(result.plan.pendingPaise / 100).toFixed(2)}.`,
      relatedResourceId: result.receipt.id,
      read: false,
      readAt: null,
      createdAt: result.receipt.issuedAt,
    });

  await recordAuditLog({
    action: "FEE_PAYMENT_COLLECTED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: result.payment.id,
    metadata: {
      receiptNumber: result.receipt.receiptNumber,
      studentId: result.plan.studentId,
      amountPaise,
      method: input.method,
    },
  });

  const { syncStudentFeeRemindersAfterPayment } = await import("./fee-reminder.service");
  await syncStudentFeeRemindersAfterPayment(institute.id, result.plan.studentId).catch(
    () => undefined
  );

  // Sync verified fee payment with active payment promises (idempotent)
  const { allocatePaymentToPromises } = await import("./fee-followup.service");
  await allocatePaymentToPromises({
    instituteId: institute.id,
    studentId: result.plan.studentId,
    paymentId: result.payment.id,
    receiptNo: result.receipt.receiptNumber,
    amountPaise,
    actorUid: actor.uid,
  }).catch(() => undefined);

  return result;
}

export async function refundInstituteFee(
  actor: SessionUser,
  input: {
    paymentId: string;
    amountRupees: number;
    reason: string;
    method: FeePaymentMethod;
  }
): Promise<FeeRefundRecord> {
  if (!hasStaffPermission(actor, "fees:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:write permission.");
  }
  if (!input.reason || input.reason.trim().length < 5) {
    throw new AuthError(
      400,
      "REASON_REQUIRED",
      "Refund reason (min 5 chars) is required."
    );
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const amountPaise = Math.round(input.amountRupees * 100);
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    throw new AuthError(400, "INVALID_AMOUNT", "Refund amount must be positive.");
  }

  const db = getAdminFirestore();
  const payRef = feePaymentsCol().doc(input.paymentId);
  const [receiptSnap, existingRefundsSnap, accountsSnap] = await Promise.all([
    feeReceiptsCollection()
      .where("instituteId", "==", institute.id)
      .where("paymentId", "==", input.paymentId)
      .limit(1)
      .get(),
    feeRefundsCollection()
      .where("instituteId", "==", institute.id)
      .where("originalPaymentId", "==", input.paymentId)
      .get(),
    instituteAccountsCollection().where("instituteId", "==", institute.id).get(),
  ]);
  const origReceipt = receiptSnap.docs[0]?.data();
  const alreadyRefundedPaise = existingRefundsSnap.docs
    .map((d) => d.data())
    .filter((r) => {
      const st = (r.status ?? "processed").toLowerCase();
      return st !== "cancelled" && st !== "failed";
    })
    .reduce((sum, r) => sum + r.amountPaise, 0);

  let accounts = accountsSnap.docs.map((d) => d.data());
  if (accounts.length === 0) {
    accounts = await ensureDefaultInstituteAccounts(institute.id);
  }
  const desiredType = input.method === "cash" ? "cash" : "bank";
  const targetAccount =
    accounts.find((a) => a.accountType === desiredType && a.status === "active") ??
    accounts.find((a) => a.status === "active") ??
    null;

  const refundRecord = await db.runTransaction(async (tx) => {
    const paySnap = await tx.get(payRef);
    const payment = paySnap.data();
    if (!paySnap.exists || !payment || payment.instituteId !== institute.id) {
      throw new AuthError(404, "PAYMENT_NOT_FOUND", "Original fee payment not found.");
    }
    if (payment.status === "reversed") {
      throw new AuthError(400, "PAYMENT_REVERSED", "Cannot refund a reversed payment.");
    }
    const refundablePaise = Math.max(0, payment.amountPaise - alreadyRefundedPaise);
    if (amountPaise > refundablePaise) {
      throw new AuthError(
        400,
        "REFUND_EXCEEDS_PAYMENT",
        `Refund amount exceeds remaining refundable balance (₹${(refundablePaise / 100).toFixed(2)}).`
      );
    }

    const planRef = feePlansCol().doc(payment.feePlanId);
    const accRef = targetAccount
      ? instituteAccountsCollection().doc(targetAccount.id)
      : null;
    const [planSnap, accSnap] = await Promise.all([
      tx.get(planRef),
      accRef ? tx.get(accRef) : Promise.resolve(null),
    ]);
    const plan = planSnap.data();
    if (!planSnap.exists || !plan) {
      throw new AuthError(404, "FEE_PLAN_NOT_FOUND", "Linked fee plan not found.");
    }

    const now = new Date().toISOString();
    const refundId = generateId("FRF");
    const ledgerEntryId = generateId("LED");
    const refund: FeeRefundRecord = {
      id: refundId,
      instituteId: institute.id,
      studentId: plan.studentId,
      studentCode: plan.studentCode,
      studentName: plan.studentName,
      feePlanId: plan.id,
      originalPaymentId: payment.id,
      originalReceiptNumber: origReceipt?.receiptNumber ?? null,
      amountPaise,
      reason: input.reason.trim(),
      paymentMethod: input.method,
      status: "processed",
      ledgerEntryId,
      actorUid: actor.uid,
      createdAt: now,
    };

    const nextPaid = Math.max(0, plan.paidPaise - amountPaise);
    const nextPending = plan.pendingPaise + amountPaise;

    tx.update(planRef, {
      paidPaise: nextPaid,
      pendingPaise: nextPending,
      updatedAt: now,
    });
    tx.set(feeRefundsCollection().doc(refundId), refund);

    if (targetAccount && accRef) {
      const currentBal =
        accSnap?.data()?.ledgerBalancePaise ?? targetAccount.ledgerBalancePaise;
      tx.update(accRef, {
        ledgerBalancePaise: currentBal - amountPaise,
        updatedAt: now,
      });
    }

    tx.set(instituteLedgerEntriesCollection().doc(ledgerEntryId), {
      id: ledgerEntryId,
      instituteId: institute.id,
      accountId: targetAccount?.id ?? "",
      entryType: "expense",
      categoryId: "fee_refund",
      categoryName: "Fee Refund",
      amountPaise,
      paymentMethod: input.method,
      date: now.slice(0, 10),
      description: `Fee Refund (${refundId}) for ${plan.studentName} (${plan.studentCode}) — ${input.reason.trim()}`,
      reference: refundId,
      status: "posted",
      vendorOrPayee: `${plan.studentName} (${plan.studentCode})`,
      createdByUid: actor.uid,
      createdAt: now,
    });

    return refund;
  });

  const notifId = generateId("NTF");
  await notificationsCol()
    .doc(notifId)
    .set({
      id: notifId,
      instituteId: institute.id,
      studentId: refundRecord.studentId,
      audience: "student",
      type: "refund_processed",
      title: "Fee Refund Recorded",
      message: `A refund of ₹${(amountPaise / 100).toFixed(2)} was processed (${refundRecord.reason}).`,
      relatedResourceId: refundRecord.id,
      read: false,
      readAt: null,
      createdAt: refundRecord.createdAt,
    });

  await recordAuditLog({
    action: "FEE_REFUND_PROCESSED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: refundRecord.id,
    metadata: {
      originalPaymentId: input.paymentId,
      amountPaise,
      reason: refundRecord.reason,
    },
  });

  // Reverse linked payment promise allocations on refund (idempotent)
  const { reversePromiseAllocationsForPayment } = await import("./fee-followup.service");
  await reversePromiseAllocationsForPayment({
    instituteId: institute.id,
    studentId: refundRecord.studentId,
    paymentId: input.paymentId,
    refundOrReversalId: refundRecord.id,
    amountPaise,
    reason: refundRecord.reason,
    actorUid: actor.uid,
    kind: "refund",
  }).catch(() => undefined);

  return refundRecord;
}

export async function listFinanceAccountsAndLedger(actor: SessionUser) {
  if (!hasStaffPermission(actor, "fees:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);

  const [catSnap, accSnap, entriesSnap] = await Promise.all([
    instituteCategoriesCollection().where("instituteId", "==", institute.id).get(),
    instituteAccountsCollection().where("instituteId", "==", institute.id).get(),
    instituteLedgerEntriesCollection().where("instituteId", "==", institute.id).get(),
  ]);

  let accounts = accSnap.docs
    .map((d) => d.data())
    .sort((a, b) => a.name.localeCompare(b.name));
  if (accounts.length === 0) {
    accounts = await ensureDefaultInstituteAccounts(institute.id);
  }

  const categories = await ensureDefaultInstituteCategories(
    institute.id,
    catSnap.docs.map((d) => d.data())
  );

  return {
    categories: categories.sort((a, b) => a.name.localeCompare(b.name)),
    accounts,
    entries: entriesSnap.docs
      .map((d) => d.data())
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

export const DEFAULT_INCOME_CATEGORIES = [
  "Admission Fee",
  "Course Fee",
  "Examination Fee",
  "Registration Fee",
  "Certificate Fee",
  "Other Income",
] as const;

export const DEFAULT_EXPENSE_CATEGORIES = [
  "Rent",
  "Staff Salary",
  "Electricity",
  "Water",
  "Internet/WiFi",
  "Stationery",
  "Maintenance",
  "Equipment",
  "Marketing",
  "Other Expenses",
] as const;

export async function ensureDefaultInstituteCategories(
  instituteId: string,
  existingCategories?: InstituteCategoryRecord[]
): Promise<InstituteCategoryRecord[]> {
  const existing =
    existingCategories ??
    (
      await instituteCategoriesCollection().where("instituteId", "==", instituteId).get()
    ).docs.map((d) => d.data());

  const existingKeys = new Set(
    existing.map((c) => `${c.type}:${c.name.trim().toLowerCase()}`)
  );

  const toCreate: InstituteCategoryRecord[] = [];
  const now = new Date().toISOString();

  for (const name of DEFAULT_INCOME_CATEGORIES) {
    if (!existingKeys.has(`income:${name.toLowerCase()}`)) {
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "_");
      toCreate.push({
        id: `CAT_${instituteId}_INC_${slug}`,
        instituteId,
        name,
        type: "income",
        status: "active",
        description: "Default income category",
        createdAt: now,
      });
    }
  }

  for (const name of DEFAULT_EXPENSE_CATEGORIES) {
    if (!existingKeys.has(`expense:${name.toLowerCase()}`)) {
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "_");
      toCreate.push({
        id: `CAT_${instituteId}_EXP_${slug}`,
        instituteId,
        name,
        type: "expense",
        status: "active",
        description: "Default expense category",
        createdAt: now,
      });
    }
  }

  if (toCreate.length > 0) {
    const db = getAdminFirestore();
    const batch = db.batch();
    for (const cat of toCreate) {
      batch.set(instituteCategoriesCollection().doc(cat.id), cat, { merge: true });
    }
    await batch.commit();
  }

  return [...existing, ...toCreate];
}

export async function ensureDefaultInstituteAccounts(
  instituteId: string
): Promise<InstituteAccountRecord[]> {
  const existing = await instituteAccountsCollection()
    .where("instituteId", "==", instituteId)
    .limit(1)
    .get();
  if (!existing.empty) {
    const all = await instituteAccountsCollection()
      .where("instituteId", "==", instituteId)
      .get();
    return all.docs.map((d) => d.data());
  }

  const now = new Date().toISOString();
  const cashAcc: InstituteAccountRecord = {
    id: generateId("ACC"),
    instituteId,
    name: "Cash Account",
    accountType: "cash",
    openingBalancePaise: 0,
    ledgerBalancePaise: 0,
    status: "active",
    createdAt: now,
    updatedAt: now,
  };
  const bankAcc: InstituteAccountRecord = {
    id: generateId("ACC"),
    instituteId,
    name: "Bank Account",
    accountType: "bank",
    openingBalancePaise: 0,
    ledgerBalancePaise: 0,
    status: "active",
    createdAt: now,
    updatedAt: now,
  };

  const db = getAdminFirestore();
  const batch = db.batch();
  batch.set(instituteAccountsCollection().doc(cashAcc.id), cashAcc);
  batch.set(instituteAccountsCollection().doc(bankAcc.id), bankAcc);
  await batch.commit();

  return [bankAcc, cashAcc];
}

export async function createFinanceCategory(
  actor: SessionUser,
  input: {
    name: string;
    type: "income" | "expense";
    description?: string | undefined;
  }
): Promise<InstituteCategoryRecord> {
  if (!hasStaffPermission(actor, "fees:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const id = generateId("CAT");
  const record: InstituteCategoryRecord = {
    id,
    instituteId: institute.id,
    name: input.name.trim(),
    type: input.type,
    status: "active",
    description: input.description?.trim() ?? "",
    createdAt: new Date().toISOString(),
  };
  await instituteCategoriesCollection().doc(id).set(record);
  return record;
}

export async function deleteFinanceCategory(actor: SessionUser, categoryId: string) {
  if (!hasStaffPermission(actor, "fees:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const catSnap = await instituteCategoriesCollection().doc(categoryId).get();
  const cat = catSnap.data();
  if (!catSnap.exists || !cat || cat.instituteId !== institute.id) {
    throw new AuthError(404, "CATEGORY_NOT_FOUND", "Category not found.");
  }

  const refSnap = await instituteLedgerEntriesCollection()
    .where("instituteId", "==", institute.id)
    .where("categoryId", "==", categoryId)
    .limit(1)
    .get();
  if (!refSnap.empty) {
    throw new AuthError(
      409,
      "CATEGORY_IN_USE",
      "Cannot delete category referenced by historical transactions."
    );
  }

  await instituteCategoriesCollection().doc(categoryId).delete();
}

export async function createFinanceAccount(
  actor: SessionUser,
  input: {
    name: string;
    accountType: "cash" | "bank" | "upi";
    openingBalanceRupees?: number | undefined;
  }
): Promise<InstituteAccountRecord> {
  if (!hasStaffPermission(actor, "fees:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const openingPaise = Math.max(0, Math.round((input.openingBalanceRupees ?? 0) * 100));
  const now = new Date().toISOString();
  const id = generateId("ACC");
  const record: InstituteAccountRecord = {
    id,
    instituteId: institute.id,
    name: input.name.trim(),
    accountType: input.accountType,
    openingBalancePaise: openingPaise,
    ledgerBalancePaise: openingPaise,
    status: "active",
    createdAt: now,
    updatedAt: now,
  };
  await instituteAccountsCollection().doc(id).set(record);
  return record;
}

export async function recordLedgerEntry(
  actor: SessionUser,
  input: {
    entryType: "income" | "expense" | "transfer";
    date: string;
    categoryId?: string | undefined;
    categoryName?: string | undefined;
    description: string;
    vendorOrPayee?: string | undefined;
    amountRupees: number;
    paymentMethod: FeePaymentMethod;
    accountId: string;
    toAccountId?: string | undefined;
    reference?: string | undefined;
  }
): Promise<InstituteLedgerEntryRecord> {
  if (!hasStaffPermission(actor, "fees:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const amountPaise = Math.round(input.amountRupees * 100);
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    throw new AuthError(400, "INVALID_AMOUNT", "Entry amount must be positive.");
  }
  if (
    input.entryType === "transfer" &&
    (!input.toAccountId || input.toAccountId === input.accountId)
  ) {
    throw new AuthError(
      400,
      "INVALID_TRANSFER",
      "Select a distinct destination account."
    );
  }

  const db = getAdminFirestore();
  const entry = await db.runTransaction(async (tx) => {
    const srcRef = instituteAccountsCollection().doc(input.accountId);
    const srcSnap = await tx.get(srcRef);
    const src = srcSnap.data();
    if (!srcSnap.exists || !src || src.instituteId !== institute.id) {
      throw new AuthError(
        404,
        "ACCOUNT_NOT_FOUND",
        "Selected cash/bank account not found."
      );
    }

    const now = new Date().toISOString();
    if (input.entryType === "income") {
      tx.update(srcRef, {
        ledgerBalancePaise: src.ledgerBalancePaise + amountPaise,
        updatedAt: now,
      });
    } else if (input.entryType === "expense") {
      tx.update(srcRef, {
        ledgerBalancePaise: src.ledgerBalancePaise - amountPaise,
        updatedAt: now,
      });
    } else if (input.entryType === "transfer" && input.toAccountId) {
      const dstRef = instituteAccountsCollection().doc(input.toAccountId);
      const dstSnap = await tx.get(dstRef);
      const dst = dstSnap.data();
      if (!dstSnap.exists || !dst || dst.instituteId !== institute.id) {
        throw new AuthError(404, "ACCOUNT_NOT_FOUND", "Destination account not found.");
      }
      tx.update(srcRef, {
        ledgerBalancePaise: src.ledgerBalancePaise - amountPaise,
        updatedAt: now,
      });
      tx.update(dstRef, {
        ledgerBalancePaise: dst.ledgerBalancePaise + amountPaise,
        updatedAt: now,
      });
    }

    const id = generateId("LED");
    const doc: InstituteLedgerEntryRecord = {
      id,
      instituteId: institute.id,
      entryType: input.entryType,
      date: input.date || now.slice(0, 10),
      categoryId: input.categoryId ?? null,
      categoryName:
        input.categoryName?.trim() ||
        (input.entryType === "transfer" ? "Account Transfer" : "General"),
      description: input.description.trim(),
      vendorOrPayee: input.vendorOrPayee?.trim() || null,
      amountPaise,
      paymentMethod: input.paymentMethod,
      accountId: input.accountId,
      toAccountId: input.toAccountId ?? null,
      reference: input.reference?.trim() || null,
      status: "posted",
      createdByUid: actor.uid,
      createdAt: now,
    };

    tx.set(instituteLedgerEntriesCollection().doc(id), doc);
    return doc;
  });

  await recordAuditLog({
    action: "LEDGER_ENTRY_POSTED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: entry.id,
    metadata: {
      entryType: input.entryType,
      amountPaise,
      accountId: input.accountId,
      category: entry.categoryName,
    },
  });

  return entry;
}

export async function updateFinanceAccount(
  actor: SessionUser,
  accountId: string,
  input: {
    name?: string | undefined;
    accountType?: "cash" | "bank" | "upi" | undefined;
    status?: "active" | "inactive" | undefined;
  }
): Promise<InstituteAccountRecord> {
  if (!hasStaffPermission(actor, "fees:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const ref = instituteAccountsCollection().doc(accountId);
  const snap = await ref.get();
  const existing = snap.data();
  if (!snap.exists || !existing || existing.instituteId !== institute.id) {
    throw new AuthError(404, "ACCOUNT_NOT_FOUND", "Account not found.");
  }

  const updated: InstituteAccountRecord = {
    ...existing,
    ...(input.name?.trim() ? { name: input.name.trim() } : {}),
    ...(input.accountType ? { accountType: input.accountType } : {}),
    ...(input.status ? { status: input.status } : {}),
    updatedAt: new Date().toISOString(),
  };
  await ref.set(updated);

  await recordAuditLog({
    action: "ACCOUNT_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: accountId,
    metadata: { name: updated.name, status: updated.status },
  });
  return updated;
}

export async function deleteFinanceAccount(
  actor: SessionUser,
  accountId: string,
  reason = "Deleted by administrator"
) {
  if (!hasStaffPermission(actor, "fees:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const ref = instituteAccountsCollection().doc(accountId);
  const snap = await ref.get();
  const existing = snap.data();
  if (!snap.exists || !existing || existing.instituteId !== institute.id) {
    throw new AuthError(404, "ACCOUNT_NOT_FOUND", "Account not found.");
  }

  const [ledgerSnap, toLedgerSnap, receiptsSnap] = await Promise.all([
    instituteLedgerEntriesCollection()
      .where("instituteId", "==", institute.id)
      .where("accountId", "==", accountId)
      .limit(1)
      .get(),
    instituteLedgerEntriesCollection()
      .where("instituteId", "==", institute.id)
      .where("toAccountId", "==", accountId)
      .limit(1)
      .get(),
    feeReceiptsCollection()
      .where("instituteId", "==", institute.id)
      .where("accountId", "==", accountId)
      .limit(1)
      .get(),
  ]);

  if (!ledgerSnap.empty || !toLedgerSnap.empty || !receiptsSnap.empty) {
    throw new AuthError(
      409,
      "ACCOUNT_IN_USE",
      `Cannot delete "${existing.name}" because it has linked transactions. Deactivate the account instead.`
    );
  }

  await getAdminFirestore().runTransaction(async (tx) => {
    const account = (await tx.get(ref)).data();
    if (!account || account.instituteId !== institute.id) {
      throw new AuthError(404, "ACCOUNT_NOT_FOUND", "Account not found.");
    }
    if (account.hasUdharPostings) {
      throw new AuthError(
        409,
        "ACCOUNT_IN_USE",
        "This account has linked Udhar Khata transactions. Deactivate the account instead."
      );
    }
    tx.delete(ref);
    await recordAuditLog(
      {
        action: "ACCOUNT_DELETED",
        actorUid: actor.uid,
        actorRole: actor.role,
        instituteId: institute.id,
        targetId: accountId,
        metadata: { name: account.name, reason: reason.trim() },
      },
      tx
    );
  });
  return { deleted: true, accountId };
}

export async function reverseLedgerEntry(
  actor: SessionUser,
  entryId: string,
  reason: string
) {
  if (!hasStaffPermission(actor, "fees:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const db = getAdminFirestore();
  const entryRef = instituteLedgerEntriesCollection().doc(entryId);
  const now = new Date().toISOString();

  const reversed = await db.runTransaction(async (tx) => {
    const snap = await tx.get(entryRef);
    const entry = snap.data();
    if (!snap.exists || !entry || entry.instituteId !== institute.id) {
      throw new AuthError(404, "ENTRY_NOT_FOUND", "Ledger entry not found.");
    }
    if (entry.status === "reversed") {
      throw new AuthError(
        409,
        "ALREADY_REVERSED",
        "This ledger entry has already been reversed."
      );
    }

    const accRef = instituteAccountsCollection().doc(entry.accountId);
    const accSnap = await tx.get(accRef);
    const acc = accSnap.data();

    if (accSnap.exists && acc) {
      if (entry.entryType === "income") {
        tx.update(accRef, {
          ledgerBalancePaise: acc.ledgerBalancePaise - entry.amountPaise,
          updatedAt: now,
        });
      } else if (entry.entryType === "expense") {
        tx.update(accRef, {
          ledgerBalancePaise: acc.ledgerBalancePaise + entry.amountPaise,
          updatedAt: now,
        });
      } else if (entry.entryType === "transfer" && entry.toAccountId) {
        const toRef = instituteAccountsCollection().doc(entry.toAccountId);
        const toSnap = await tx.get(toRef);
        const toAcc = toSnap.data();
        tx.update(accRef, {
          ledgerBalancePaise: acc.ledgerBalancePaise + entry.amountPaise,
          updatedAt: now,
        });
        if (toSnap.exists && toAcc) {
          tx.update(toRef, {
            ledgerBalancePaise: toAcc.ledgerBalancePaise - entry.amountPaise,
            updatedAt: now,
          });
        }
      }
    }

    tx.update(entryRef, {
      status: "reversed",
      reference: `${entry.reference ?? ""} [DELETED: ${reason.trim()}]`.trim(),
    });

    return entry;
  });

  await recordAuditLog({
    action: "LEDGER_ENTRY_REVERSED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: entryId,
    metadata: {
      entryType: reversed.entryType,
      amountPaise: reversed.amountPaise,
      reason: reason.trim(),
    },
  });

  return { reversed: true, entryId };
}

export async function cancelInstituteReceipt(
  actor: SessionUser,
  input: {
    receiptId?: string | undefined;
    paymentId?: string | undefined;
    reason: string;
  }
) {
  if (!hasStaffPermission(actor, "fees:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const db = getAdminFirestore();

  let targetReceiptId = input.receiptId?.trim() || "";
  if (!targetReceiptId && input.paymentId) {
    const byPayment = await feeReceiptsCollection()
      .where("instituteId", "==", institute.id)
      .where("paymentId", "==", input.paymentId)
      .limit(1)
      .get();
    if (!byPayment.empty && byPayment.docs[0]) {
      targetReceiptId = byPayment.docs[0].id;
    }
  }

  const now = new Date().toISOString();
  const reversalRef = `REV-${Date.now().toString().slice(-6)}`;

  if (!targetReceiptId && input.paymentId) {
    const paymentRef = feePaymentsCol().doc(input.paymentId);
    const paymentResult = await db.runTransaction(async (tx) => {
      const paymentSnap = await tx.get(paymentRef);
      const payment = paymentSnap.data();
      if (!paymentSnap.exists || !payment || payment.instituteId !== institute.id) {
        throw new AuthError(404, "RECEIPT_NOT_FOUND", "Fee transaction not found.");
      }
      if (payment.status === "reversed") {
        throw new AuthError(
          409,
          "ALREADY_REVERSED",
          "This fee transaction has already been reversed."
        );
      }

      const planRef = feePlansCol().doc(payment.feePlanId);
      const planSnap = await tx.get(planRef);
      const plan = planSnap.data();
      if (!planSnap.exists || !plan || plan.instituteId !== institute.id) {
        throw new AuthError(
          404,
          "FEE_PLAN_NOT_FOUND",
          "Linked student fee plan not found."
        );
      }

      const nextPaidPaise = Math.max(0, plan.paidPaise - payment.amountPaise);
      const netPayable = Math.max(0, plan.totalFeePaise - plan.discountPaise);
      const nextPendingPaise = Math.max(0, netPayable - nextPaidPaise);

      tx.update(planRef, {
        paidPaise: nextPaidPaise,
        pendingPaise: nextPendingPaise,
        updatedAt: now,
      });

      tx.update(paymentRef, {
        status: "reversed",
        reversalRef,
        note: `${payment.note ?? ""} [REVERSED: ${reversalRef} - ${input.reason.trim()}]`.trim(),
      });

      return {
        receiptId: payment.id,
        paymentId: payment.id,
        receiptNumber: payment.receiptNo,
        studentId: payment.studentId,
        studentName: payment.studentName,
        amountPaise: payment.amountPaise,
        reversalRef,
        nextPaidPaise,
        nextPendingPaise,
      };
    });

    await recordAuditLog({
      action: "FEE_RECEIPT_REVERSED",
      actorUid: actor.uid,
      actorRole: actor.role,
      instituteId: institute.id,
      targetId: paymentResult.paymentId,
      metadata: {
        receiptNumber: paymentResult.receiptNumber,
        paymentId: paymentResult.paymentId,
        reversalRef: paymentResult.reversalRef,
        amountPaise: paymentResult.amountPaise,
        reason: input.reason.trim(),
        nextPendingPaise: paymentResult.nextPendingPaise,
      },
    });

    return paymentResult;
  }

  if (!targetReceiptId) {
    throw new AuthError(404, "RECEIPT_NOT_FOUND", "Linked fee receipt not found.");
  }

  const receiptRef = feeReceiptsCollection().doc(targetReceiptId);

  const result = await db.runTransaction(async (tx) => {
    const receiptSnap = await tx.get(receiptRef);
    const receipt = receiptSnap.data();
    if (!receiptSnap.exists || !receipt || receipt.instituteId !== institute.id) {
      throw new AuthError(404, "RECEIPT_NOT_FOUND", "Fee receipt not found.");
    }
    if (receipt.status === "cancelled") {
      throw new AuthError(
        409,
        "ALREADY_REVERSED",
        "This fee transaction/receipt has already been reversed."
      );
    }

    const planRef = feePlansCol().doc(receipt.feePlanId);
    const planSnap = await tx.get(planRef);
    const plan = planSnap.data();
    if (!planSnap.exists || !plan || plan.instituteId !== institute.id) {
      throw new AuthError(
        404,
        "FEE_PLAN_NOT_FOUND",
        "Linked student fee plan not found."
      );
    }

    const nextPaidPaise = Math.max(0, plan.paidPaise - receipt.amountPaise);
    const netPayable = Math.max(0, plan.totalFeePaise - plan.discountPaise);
    const nextPendingPaise = Math.max(0, netPayable - nextPaidPaise);

    if (receipt.accountId) {
      const accRef = instituteAccountsCollection().doc(receipt.accountId);
      const accSnap = await tx.get(accRef);
      const acc = accSnap.data();
      if (accSnap.exists && acc && acc.instituteId === institute.id) {
        tx.update(accRef, {
          ledgerBalancePaise: acc.ledgerBalancePaise - receipt.amountPaise,
          updatedAt: now,
        });
      }
    }

    tx.update(receiptRef, {
      status: "cancelled",
      reversalRef,
      reversedAt: now,
      reversedByUid: actor.uid,
      reversalReason: input.reason.trim(),
    });

    tx.update(planRef, {
      paidPaise: nextPaidPaise,
      pendingPaise: nextPendingPaise,
      updatedAt: now,
    });

    if (receipt.paymentId) {
      const paymentRef = feePaymentsCol().doc(receipt.paymentId);
      const paymentSnap = await tx.get(paymentRef);
      if (paymentSnap.exists) {
        tx.update(paymentRef, {
          status: "reversed",
          reversalRef,
          note: `${paymentSnap.data()?.note ?? ""} [REVERSED: ${reversalRef}]`.trim(),
        });
      }
    }

    return {
      receiptId: receipt.id,
      paymentId: receipt.paymentId,
      receiptNumber: receipt.receiptNumber,
      studentId: receipt.studentId,
      studentName: receipt.studentName,
      amountPaise: receipt.amountPaise,
      reversalRef,
      nextPaidPaise,
      nextPendingPaise,
    };
  });

  await recordAuditLog({
    action: "FEE_RECEIPT_REVERSED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: result.receiptId,
    metadata: {
      receiptNumber: result.receiptNumber,
      paymentId: result.paymentId,
      reversalRef: result.reversalRef,
      amountPaise: result.amountPaise,
      reason: input.reason.trim(),
      nextPendingPaise: result.nextPendingPaise,
    },
  });

  if (result.paymentId) {
    const { reversePromiseAllocationsForPayment } =
      await import("./fee-followup.service");
    await reversePromiseAllocationsForPayment({
      instituteId: institute.id,
      studentId: result.studentId,
      paymentId: result.paymentId,
      refundOrReversalId: result.reversalRef,
      amountPaise: result.amountPaise,
      reason: input.reason.trim(),
      actorUid: actor.uid,
      kind: "reversal",
    }).catch(() => undefined);
  }

  return result;
}

const TRASH_RETENTION_DAYS = 365;

export async function softDeleteFeeTransaction(
  actor: SessionUser,
  paymentId: string,
  reason: string
): Promise<{
  paymentId: string;
  receiptId: string | null;
  purgeAt: string;
  nextPaidPaise: number;
  nextPendingPaise: number;
}> {
  if (!hasStaffPermission(actor, "fees:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:write permission.");
  }
  if (!reason || reason.trim().length < 4) {
    throw new AuthError(
      400,
      "REASON_REQUIRED",
      "A deletion reason (at least 4 characters) is required."
    );
  }

  const institute = await resolveAuthorizedInstitute(actor);
  const db = getAdminFirestore();
  const now = new Date().toISOString();
  const purgeAt = new Date(
    Date.now() + TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();

  const result = await db.runTransaction(async (tx) => {
    const paymentRef = feePaymentsCol().doc(paymentId);
    const paymentSnap = await tx.get(paymentRef);
    const payment = paymentSnap.data();

    if (!paymentSnap.exists || !payment || payment.instituteId !== institute.id) {
      throw new AuthError(404, "TRANSACTION_NOT_FOUND", "Fee transaction not found.");
    }
    if (
      (payment as { isDeleted?: boolean; status?: string }).isDeleted ||
      (payment as { status?: string }).status === "deleted"
    ) {
      throw new AuthError(409, "ALREADY_DELETED", "Transaction is already in Trash.");
    }

    // Prevent deleting a transaction that has already been refunded
    const refundSnap = await tx.get(
      db
        .collection("feeRefunds")
        .where("instituteId", "==", institute.id)
        .where("originalPaymentId", "==", paymentId)
        .limit(1)
    );
    if (!refundSnap.empty) {
      throw new AuthError(
        409,
        "CANNOT_DELETE_REFUNDED_TRANSACTION",
        "Cannot delete a transaction that has already been refunded. Reverse/reconcile the refund first."
      );
    }

    let nextPaidPaise = 0;
    let nextPendingPaise = 0;
    if (payment.feePlanId) {
      const planRef = db.collection("studentFeePlans").doc(payment.feePlanId);
      const planSnap = await tx.get(planRef);
      const plan = planSnap.data() as
        | {
            instituteId: string;
            paidPaise: number;
            totalFeePaise: number;
            discountPaise: number;
          }
        | undefined;
      if (planSnap.exists && plan && plan.instituteId === institute.id) {
        nextPaidPaise = Math.max(0, plan.paidPaise - payment.amountPaise);
        const netPayable = Math.max(0, plan.totalFeePaise - plan.discountPaise);
        nextPendingPaise = Math.max(0, netPayable - nextPaidPaise);
        tx.update(planRef, {
          paidPaise: nextPaidPaise,
          pendingPaise: nextPendingPaise,
          updatedAt: now,
        });
      }
    }

    tx.update(paymentRef, {
      status: "deleted",
      isDeleted: true,
      deletedAt: now,
      deletedByUid: actor.uid,
      deletedByName: actor.email || actor.uid,
      deletionReason: reason.trim(),
      purgeAt,
      updatedAt: now,
    });

    let receiptId: string | null = null;
    const linkedReceiptId = (payment as { receiptId?: string }).receiptId;
    if (linkedReceiptId) {
      receiptId = linkedReceiptId;
      const receiptRef = db.collection("feeReceipts").doc(linkedReceiptId);
      const receiptSnap = await tx.get(receiptRef);
      if (receiptSnap.exists) {
        tx.update(receiptRef, {
          status: "voided",
          voidedAt: now,
          voidedByUid: actor.uid,
          voidReason: reason.trim(),
        });
      }
    }

    return {
      paymentId,
      receiptId,
      purgeAt,
      nextPaidPaise,
      nextPendingPaise,
    };
  });

  await recordAuditLog({
    action: "FEE_TRANSACTION_DELETED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: paymentId,
    metadata: {
      reason: reason.trim(),
      purgeAt,
      receiptId: result.receiptId,
      nextPaidPaise: result.nextPaidPaise,
      nextPendingPaise: result.nextPendingPaise,
    },
  });

  return result;
}

export async function restoreFeeTransaction(
  actor: SessionUser,
  paymentId: string
): Promise<{
  paymentId: string;
  receiptId: string | null;
  nextPaidPaise: number;
  nextPendingPaise: number;
}> {
  if (!hasStaffPermission(actor, "fees:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:write permission.");
  }

  const institute = await resolveAuthorizedInstitute(actor);
  const db = getAdminFirestore();
  const now = new Date().toISOString();

  const result = await db.runTransaction(async (tx) => {
    const paymentRef = feePaymentsCol().doc(paymentId);
    const paymentSnap = await tx.get(paymentRef);
    const payment = paymentSnap.data();

    if (!paymentSnap.exists || !payment || payment.instituteId !== institute.id) {
      throw new AuthError(404, "TRANSACTION_NOT_FOUND", "Fee transaction not found.");
    }
    if (
      !(payment as { isDeleted?: boolean; status?: string }).isDeleted &&
      (payment as { status?: string }).status !== "deleted"
    ) {
      throw new AuthError(409, "NOT_IN_TRASH", "Transaction is not in Trash.");
    }

    let nextPaidPaise = 0;
    let nextPendingPaise = 0;
    if (payment.feePlanId) {
      const planRef = db.collection("studentFeePlans").doc(payment.feePlanId);
      const planSnap = await tx.get(planRef);
      const plan = planSnap.data() as
        | {
            instituteId: string;
            paidPaise: number;
            totalFeePaise: number;
            discountPaise: number;
          }
        | undefined;
      if (planSnap.exists && plan && plan.instituteId === institute.id) {
        nextPaidPaise = plan.paidPaise + payment.amountPaise;
        const netPayable = Math.max(0, plan.totalFeePaise - plan.discountPaise);
        nextPendingPaise = Math.max(0, netPayable - nextPaidPaise);
        tx.update(planRef, {
          paidPaise: nextPaidPaise,
          pendingPaise: nextPendingPaise,
          updatedAt: now,
        });
      }
    }

    tx.update(paymentRef, {
      status: "completed",
      isDeleted: false,
      restoredAt: now,
      restoredByUid: actor.uid,
      updatedAt: now,
    });

    let receiptId: string | null = null;
    const linkedReceiptId = (payment as { receiptId?: string }).receiptId;
    if (linkedReceiptId) {
      receiptId = linkedReceiptId;
      const receiptRef = db.collection("feeReceipts").doc(linkedReceiptId);
      const receiptSnap = await tx.get(receiptRef);
      if (receiptSnap.exists) {
        tx.update(receiptRef, {
          status: "valid",
          restoredAt: now,
          restoredByUid: actor.uid,
        });
      }
    }

    return {
      paymentId,
      receiptId,
      nextPaidPaise,
      nextPendingPaise,
    };
  });

  await recordAuditLog({
    action: "INSTITUTE_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: paymentId,
    metadata: {
      receiptId: result.receiptId,
      nextPaidPaise: result.nextPaidPaise,
      nextPendingPaise: result.nextPendingPaise,
    },
  });

  return result;
}

export async function purgeExpiredTrashTransactions(
  instituteId?: string
): Promise<{ purgedCount: number; skippedLegalHold: number }> {
  const db = getAdminFirestore();
  const now = new Date().toISOString();

  let query = feePaymentsCol().where("isDeleted", "==", true);
  if (instituteId) {
    query = query.where("instituteId", "==", instituteId);
  }
  const snap = await query.get();

  let purgedCount = 0;
  let skippedLegalHold = 0;
  const batch = db.batch();

  for (const doc of snap.docs) {
    const data = doc.data() as {
      purgeAt?: string;
      legalHold?: boolean;
      instituteId: string;
    };
    if (!data.purgeAt || data.purgeAt > now) continue;
    if (data.legalHold) {
      skippedLegalHold += 1;
      continue;
    }
    batch.delete(doc.ref);
    purgedCount += 1;
  }

  if (purgedCount > 0) {
    await batch.commit();
  }

  return { purgedCount, skippedLegalHold };
}

function toKolkataDateStr(isoOrDate: string | undefined | null): string {
  if (!isoOrDate) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) return isoOrDate;
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate.slice(0, 10);
  // Format in Asia/Kolkata (UTC+5:30)
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
  return parts;
}

export async function getInstituteProfitLossReport(
  actor: SessionUser,
  options?: { startDate?: string; endDate?: string }
) {
  if (!hasStaffPermission(actor, "fees:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const db = getAdminFirestore();

  const startDate = options?.startDate?.trim() || "";
  const endDate = options?.endDate?.trim() || "";
  const inRange = (dateStr: string) => {
    if (!dateStr) return false;
    if (startDate && dateStr < startDate) return false;
    if (endDate && dateStr > endDate) return false;
    return true;
  };

  const [paymentsSnap, refundsSnap, ledgerSnap] = await Promise.all([
    feePaymentsCol().where("instituteId", "==", institute.id).get(),
    db.collection("feeRefunds").where("instituteId", "==", institute.id).get(),
    db
      .collection("instituteLedgerEntries")
      .where("instituteId", "==", institute.id)
      .get(),
  ]);

  // Map refunds by originalPaymentId for partial refund display
  const refundByPaymentId = new Map<string, number>();
  let postedRefundsPaise = 0;
  const monthlyMap = new Map<
    string,
    {
      month: string;
      postedPaymentsPaise: number;
      refundsPaise: number;
      otherIncomePaise: number;
      operatingExpensesPaise: number;
    }
  >();

  const ensureMonth = (m: string) => {
    if (!monthlyMap.has(m)) {
      monthlyMap.set(m, {
        month: m,
        postedPaymentsPaise: 0,
        refundsPaise: 0,
        otherIncomePaise: 0,
        operatingExpensesPaise: 0,
      });
    }
    return monthlyMap.get(m)!;
  };

  for (const doc of refundsSnap.docs) {
    const r = doc.data() as {
      status?: string;
      refundAmountPaise?: number;
      amountPaise?: number;
      originalPaymentId?: string;
      refundDate?: string;
      createdAt?: string;
    };
    const st = (r.status ?? "processed").toLowerCase();
    if (st !== "processed" && st !== "completed" && st !== "posted") continue;
    const rDate = toKolkataDateStr(r.refundDate || r.createdAt);
    if (!inRange(rDate)) continue;
    const amt = r.refundAmountPaise ?? r.amountPaise ?? 0;
    postedRefundsPaise += amt;
    if (r.originalPaymentId) {
      refundByPaymentId.set(
        r.originalPaymentId,
        (refundByPaymentId.get(r.originalPaymentId) ?? 0) + amt
      );
    }
    if (rDate) ensureMonth(rDate.slice(0, 7)).refundsPaise += amt;
  }

  let postedFeePaymentsPaise = 0;
  const feePayments: Array<{
    id: string;
    studentName: string;
    studentCode: string;
    receiptNumber: string;
    paymentDate: string;
    paymentMethod: string;
    originalAmountPaise: number;
    refundAmountPaise: number;
    netAmountPaise: number;
    status: string;
  }> = [];

  for (const doc of paymentsSnap.docs) {
    const p = doc.data() as {
      id: string;
      isDeleted?: boolean;
      status?: string;
      paidAt?: string;
      createdAt?: string;
      studentName?: string;
      studentCode?: string;
      receiptNumber?: string;
      method?: string;
      amountPaise?: number;
    };
    if (
      p.isDeleted ||
      p.status === "deleted" ||
      p.status === "failed" ||
      p.status === "reversed"
    ) {
      continue;
    }
    const pDate = toKolkataDateStr(p.paidAt || p.createdAt);
    if (!inRange(pDate)) continue;
    const amt = p.amountPaise ?? 0;
    postedFeePaymentsPaise += amt;
    const refAmt = refundByPaymentId.get(p.id) ?? 0;
    feePayments.push({
      id: p.id,
      studentName: p.studentName ?? "Student",
      studentCode: p.studentCode ?? "—",
      receiptNumber: p.receiptNumber ?? "—",
      paymentDate: pDate,
      paymentMethod: p.method ?? "cash",
      originalAmountPaise: amt,
      refundAmountPaise: refAmt,
      netAmountPaise: Math.max(0, amt - refAmt),
      status: p.status ?? "completed",
    });
    if (pDate) ensureMonth(pDate.slice(0, 7)).postedPaymentsPaise += amt;
  }

  let otherIncomePaise = 0;
  let totalExpensesPaise = 0;
  const incomeRecords: Array<{
    id: string;
    date: string;
    categoryName: string;
    description: string;
    partyName: string;
    paymentMethod: string;
    accountName: string;
    amountPaise: number;
    status: string;
  }> = [];
  const expenseRecords: typeof incomeRecords = [];
  const expenseCatMap = new Map<string, { totalPaise: number; count: number }>();
  const incomeCatMap = new Map<string, { totalPaise: number; count: number }>();

  for (const doc of ledgerSnap.docs) {
    const e = doc.data() as {
      id: string;
      entryType?: string;
      status?: string;
      entryDate?: string;
      createdAt?: string;
      categoryName?: string;
      description?: string;
      partyName?: string;
      paymentMethod?: string;
      accountName?: string;
      amountPaise?: number;
    };
    if (e.status !== "posted") continue;
    if (e.entryType !== "income" && e.entryType !== "expense") continue;
    const eDate = toKolkataDateStr(e.entryDate || e.createdAt);
    if (!inRange(eDate)) continue;
    const amt = e.amountPaise ?? 0;
    const cat = e.categoryName ?? "Uncategorized";
    const row = {
      id: e.id,
      date: eDate,
      categoryName: cat,
      description: e.description ?? "—",
      partyName: e.partyName ?? "—",
      paymentMethod: e.paymentMethod ?? "cash",
      accountName: e.accountName ?? "Cash",
      amountPaise: amt,
      status: e.status ?? "posted",
    };

    if (e.entryType === "income") {
      otherIncomePaise += amt;
      incomeRecords.push(row);
      const prev = incomeCatMap.get(cat) ?? { totalPaise: 0, count: 0 };
      incomeCatMap.set(cat, { totalPaise: prev.totalPaise + amt, count: prev.count + 1 });
      if (eDate) ensureMonth(eDate.slice(0, 7)).otherIncomePaise += amt;
    } else if (e.categoryName !== "Fee Refund") {
      totalExpensesPaise += amt;
      expenseRecords.push(row);
      const prev = expenseCatMap.get(cat) ?? { totalPaise: 0, count: 0 };
      expenseCatMap.set(cat, {
        totalPaise: prev.totalPaise + amt,
        count: prev.count + 1,
      });
      if (eDate) ensureMonth(eDate.slice(0, 7)).operatingExpensesPaise += amt;
    }
  }

  const netFeeCollectionsPaise = postedFeePaymentsPaise - postedRefundsPaise;
  const operationalSurplusPaise =
    netFeeCollectionsPaise + otherIncomePaise - totalExpensesPaise;

  const expenseCategories = Array.from(expenseCatMap.entries())
    .map(([categoryName, v]) => ({
      categoryName,
      totalPaise: v.totalPaise,
      count: v.count,
      percentage:
        totalExpensesPaise > 0
          ? Math.round((v.totalPaise / totalExpensesPaise) * 1000) / 10
          : 0,
    }))
    .sort((a, b) => b.totalPaise - a.totalPaise);

  const incomeCategories = Array.from(incomeCatMap.entries())
    .map(([categoryName, v]) => ({
      categoryName,
      totalPaise: v.totalPaise,
      count: v.count,
      percentage:
        otherIncomePaise > 0
          ? Math.round((v.totalPaise / otherIncomePaise) * 1000) / 10
          : 0,
    }))
    .sort((a, b) => b.totalPaise - a.totalPaise);

  const monthlyTrend = Array.from(monthlyMap.values())
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => {
      const netFee = m.postedPaymentsPaise - m.refundsPaise;
      const surplus = netFee + m.otherIncomePaise - m.operatingExpensesPaise;
      return {
        month: m.month,
        netFeeCollectionsPaise: netFee,
        otherIncomePaise: m.otherIncomePaise,
        operatingExpensesPaise: m.operatingExpensesPaise,
        surplusPaise: surplus,
      };
    });

  return {
    instituteName: institute.name,
    startDate,
    endDate,
    postedFeePaymentsPaise,
    postedRefundsPaise,
    netFeeCollectionsPaise,
    otherIncomePaise,
    totalExpensesPaise,
    operationalSurplusPaise,
    feePayments: feePayments.sort((a, b) => b.paymentDate.localeCompare(a.paymentDate)),
    incomeRecords: incomeRecords.sort((a, b) => b.date.localeCompare(a.date)),
    expenseRecords: expenseRecords.sort((a, b) => b.date.localeCompare(a.date)),
    expenseCategories,
    incomeCategories,
    monthlyTrend,
  };
}
