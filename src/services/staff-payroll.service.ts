import "server-only";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { usersCollection } from "@/lib/firebase/firestore";
import { hasStaffPermission } from "@/lib/security/permissions";
import { AuthError } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import type { SessionUser } from "@/types/auth";
import type { UserProfileRecord } from "@/types/domain";
import type {
  PayrollPaymentMethod,
  SalaryType,
  StaffAdjustmentType,
  StaffAdvanceRecord,
  StaffPayrollRecord,
  StaffPayrollSummary,
  StaffSalaryConfigRecord,
} from "@/types/staff-payroll";

function salaryConfigsCol() {
  return getAdminFirestore().collection("staffSalaryConfigs");
}

function payrollsCol() {
  return getAdminFirestore().collection("staffPayrolls");
}

function advancesCol() {
  return getAdminFirestore().collection("staffAdvances");
}

function requireStaffPayrollRead(actor: SessionUser) {
  if (
    actor.role !== "institute_admin" &&
    !hasStaffPermission(actor, "staff:read") &&
    !hasStaffPermission(actor, "fees:read")
  ) {
    throw new AuthError(403, "FORBIDDEN", "Missing permission to view staff payroll.");
  }
}

function requireStaffPayrollWrite(actor: SessionUser) {
  if (actor.role !== "institute_admin" && !hasStaffPermission(actor, "staff:write")) {
    throw new AuthError(
      403,
      "FORBIDDEN",
      "Only Institute Admin or authorized staff can manage salary & payroll."
    );
  }
}

function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export async function getStaffPayrollOverview(
  actor: SessionUser,
  month?: string
): Promise<{
  month: string;
  staff: UserProfileRecord[];
  salaries: StaffSalaryConfigRecord[];
  payrolls: StaffPayrollRecord[];
  advances: StaffAdvanceRecord[];
  summary: StaffPayrollSummary;
}> {
  requireStaffPayrollRead(actor);
  const institute = await resolveAuthorizedInstitute(actor);
  const targetMonth = month && /^\d{4}-\d{2}$/.test(month) ? month : currentMonthKey();

  const [staffSnap, salarySnap, payrollSnap, advanceSnap] = await Promise.all([
    usersCollection()
      .where("instituteId", "==", institute.id)
      .where("role", "==", "staff")
      .get(),
    salaryConfigsCol().where("instituteId", "==", institute.id).get(),
    payrollsCol()
      .where("instituteId", "==", institute.id)
      .where("month", "==", targetMonth)
      .get(),
    advancesCol().where("instituteId", "==", institute.id).get(),
  ]);

  const staff = staffSnap.docs.map((d) => d.data());
  const salaries = salarySnap.docs.map((d) => d.data() as StaffSalaryConfigRecord);
  const payrolls = payrollSnap.docs
    .map((d) => d.data() as StaffPayrollRecord)
    .sort((a, b) => a.staffName.localeCompare(b.staffName));
  const advances = advanceSnap.docs
    .map((d) => d.data() as StaffAdvanceRecord)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const totalConfiguredMonthlyPaise = salaries.reduce(
    (s, cfg) => s + (cfg.monthlySalaryPaise || 0),
    0
  );
  const monthNetPayablePaise = payrolls.reduce((s, p) => s + (p.netPayablePaise || 0), 0);
  const monthPaidPaise = payrolls.reduce((s, p) => s + (p.paidAmountPaise || 0), 0);
  const monthPendingPaise = payrolls.reduce((s, p) => s + (p.pendingPaise || 0), 0);
  const totalOpenAdvancesPaise = advances
    .filter((a) => a.type === "advance" && a.status === "open")
    .reduce((s, a) => s + (a.remainingPaise || 0), 0);

  return {
    month: targetMonth,
    staff,
    salaries,
    payrolls,
    advances,
    summary: {
      totalConfiguredMonthlyPaise,
      configuredStaffCount: salaries.length,
      monthNetPayablePaise,
      monthPaidPaise,
      monthPendingPaise,
      totalOpenAdvancesPaise,
    },
  };
}

export async function upsertStaffSalaryConfig(
  actor: SessionUser,
  input: {
    staffUid: string;
    designation?: string | undefined;
    salaryType?: SalaryType | undefined;
    monthlySalaryRupees: number;
    payDay?: number | undefined;
    effectiveFrom?: string | undefined;
    bankDetails?: string | undefined;
    notes?: string | undefined;
  }
): Promise<StaffSalaryConfigRecord> {
  requireStaffPayrollWrite(actor);
  const institute = await resolveAuthorizedInstitute(actor);

  const staffSnap = await usersCollection().doc(input.staffUid).get();
  const staff = staffSnap.data();
  if (
    !staffSnap.exists ||
    !staff ||
    staff.instituteId !== institute.id ||
    staff.role !== "staff"
  ) {
    throw new AuthError(404, "STAFF_NOT_FOUND", "Staff member not found.");
  }

  const docId = `${institute.id}_${input.staffUid}`;
  const ref = salaryConfigsCol().doc(docId);
  const existingSnap = await ref.get();
  const now = new Date().toISOString();

  const record: StaffSalaryConfigRecord = {
    id: docId,
    instituteId: institute.id,
    staffUid: input.staffUid,
    staffName: staff.displayName,
    staffEmail: staff.email,
    designation: input.designation?.trim() || "Teacher",
    salaryType: input.salaryType ?? "monthly",
    monthlySalaryPaise: Math.max(0, Math.round(input.monthlySalaryRupees * 100)),
    payDay: Math.max(1, Math.min(28, input.payDay ?? 5)),
    effectiveFrom: input.effectiveFrom?.trim() || now.slice(0, 10),
    bankDetails: input.bankDetails?.trim() || "",
    notes: input.notes?.trim() || "",
    updatedBy: actor.email || actor.uid,
    createdAt: existingSnap.exists
      ? ((existingSnap.data() as StaffSalaryConfigRecord).createdAt ?? now)
      : now,
    updatedAt: now,
  };

  await ref.set(record);
  return record;
}

export async function generateMonthlyPayroll(
  actor: SessionUser,
  month: string
): Promise<{ created: number; skipped: number; payrolls: StaffPayrollRecord[] }> {
  requireStaffPayrollWrite(actor);
  const institute = await resolveAuthorizedInstitute(actor);
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new AuthError(400, "VALIDATION_ERROR", "Month must be in YYYY-MM format.");
  }

  const [staffSnap, salarySnap, existingSnap] = await Promise.all([
    usersCollection()
      .where("instituteId", "==", institute.id)
      .where("role", "==", "staff")
      .get(),
    salaryConfigsCol().where("instituteId", "==", institute.id).get(),
    payrollsCol()
      .where("instituteId", "==", institute.id)
      .where("month", "==", month)
      .get(),
  ]);

  const activeStaffIds = new Set(
    staffSnap.docs
      .map((d) => d.data())
      .filter((s) => !s.disabled)
      .map((s) => s.uid)
  );
  const existingStaffIds = new Set(
    existingSnap.docs.map((d) => (d.data() as StaffPayrollRecord).staffUid)
  );

  const createdRecords: StaffPayrollRecord[] = [];
  let skipped = 0;
  const now = new Date().toISOString();

  for (const doc of salarySnap.docs) {
    const cfg = doc.data() as StaffSalaryConfigRecord;
    if (!activeStaffIds.has(cfg.staffUid) || existingStaffIds.has(cfg.staffUid)) {
      skipped++;
      continue;
    }
    if (cfg.monthlySalaryPaise <= 0) {
      skipped++;
      continue;
    }
    const ref = payrollsCol().doc();
    const record: StaffPayrollRecord = {
      id: ref.id,
      instituteId: institute.id,
      staffUid: cfg.staffUid,
      staffName: cfg.staffName,
      staffEmail: cfg.staffEmail,
      month,
      baseSalaryPaise: cfg.monthlySalaryPaise,
      bonusPaise: 0,
      deductionPaise: 0,
      advanceAdjustedPaise: 0,
      netPayablePaise: cfg.monthlySalaryPaise,
      paidAmountPaise: 0,
      pendingPaise: cfg.monthlySalaryPaise,
      status: "pending",
      paidAt: null,
      notes: "",
      createdBy: actor.email || actor.uid,
      createdAt: now,
      updatedAt: now,
    };
    await ref.set(record);
    createdRecords.push(record);
  }

  return {
    created: createdRecords.length,
    skipped,
    payrolls: createdRecords,
  };
}

export async function updateOrPayPayroll(
  actor: SessionUser,
  input: {
    payrollId: string;
    bonusRupees?: number | undefined;
    deductionRupees?: number | undefined;
    advanceAdjustedRupees?: number | undefined;
    payNowRupees?: number | undefined;
    paymentMethod?: PayrollPaymentMethod | undefined;
    paymentReference?: string | undefined;
    notes?: string | undefined;
  }
): Promise<StaffPayrollRecord> {
  requireStaffPayrollWrite(actor);
  const institute = await resolveAuthorizedInstitute(actor);
  const ref = payrollsCol().doc(input.payrollId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new AuthError(404, "NOT_FOUND", "Payroll record not found.");
  }
  const existing = snap.data() as StaffPayrollRecord;
  if (existing.instituteId !== institute.id) {
    throw new AuthError(403, "FORBIDDEN", "Access denied to this payroll record.");
  }

  const bonusPaise =
    input.bonusRupees !== undefined
      ? Math.max(0, Math.round(input.bonusRupees * 100))
      : existing.bonusPaise;
  const deductionPaise =
    input.deductionRupees !== undefined
      ? Math.max(0, Math.round(input.deductionRupees * 100))
      : existing.deductionPaise;
  const nextAdvanceAdjPaise =
    input.advanceAdjustedRupees !== undefined
      ? Math.max(0, Math.round(input.advanceAdjustedRupees * 100))
      : existing.advanceAdjustedPaise;

  const advanceDeltaPaise = nextAdvanceAdjPaise - existing.advanceAdjustedPaise;
  const netPayablePaise = Math.max(
    0,
    existing.baseSalaryPaise + bonusPaise - deductionPaise - nextAdvanceAdjPaise
  );

  const payDeltaPaise =
    input.payNowRupees !== undefined
      ? Math.max(0, Math.round(input.payNowRupees * 100))
      : 0;
  const paidAmountPaise = Math.min(
    netPayablePaise,
    existing.paidAmountPaise + payDeltaPaise
  );
  const pendingPaise = Math.max(0, netPayablePaise - paidAmountPaise);
  const status: StaffPayrollRecord["status"] =
    pendingPaise === 0 ? "paid" : paidAmountPaise > 0 ? "partial" : "pending";

  const now = new Date().toISOString();

  // If advance adjusted increased, settle open advances FIFO
  if (advanceDeltaPaise > 0) {
    const openSnap = await advancesCol()
      .where("instituteId", "==", institute.id)
      .where("staffUid", "==", existing.staffUid)
      .get();
    const openAdvances = openSnap.docs
      .map((d) => d.data() as StaffAdvanceRecord)
      .filter((a) => a.type === "advance" && a.status === "open" && a.remainingPaise > 0)
      .sort((a, b) => a.date.localeCompare(b.date));

    let remainingToSettle = advanceDeltaPaise;
    for (const adv of openAdvances) {
      if (remainingToSettle <= 0) break;
      const take = Math.min(adv.remainingPaise, remainingToSettle);
      const nextRemaining = adv.remainingPaise - take;
      await advancesCol()
        .doc(adv.id)
        .update({
          remainingPaise: nextRemaining,
          status: nextRemaining === 0 ? "settled" : "open",
          updatedAt: now,
        });
      remainingToSettle -= take;
    }
  }

  const updated: StaffPayrollRecord = {
    ...existing,
    bonusPaise,
    deductionPaise,
    advanceAdjustedPaise: nextAdvanceAdjPaise,
    netPayablePaise,
    paidAmountPaise,
    pendingPaise,
    status,
    paymentMethod: input.paymentMethod ?? existing.paymentMethod,
    paymentReference: input.paymentReference?.trim() ?? existing.paymentReference,
    paidAt: payDeltaPaise > 0 || status === "paid" ? now : (existing.paidAt ?? null),
    notes: input.notes !== undefined ? input.notes.trim() : existing.notes,
    updatedAt: now,
  };

  await ref.set(updated, { merge: true });
  return updated;
}

export async function recordStaffAdvanceOrAdjustment(
  actor: SessionUser,
  input: {
    staffUid: string;
    type: StaffAdjustmentType;
    amountRupees: number;
    date?: string | undefined;
    paymentMethod?: PayrollPaymentMethod | undefined;
    reason?: string | undefined;
  }
): Promise<StaffAdvanceRecord> {
  requireStaffPayrollWrite(actor);
  const institute = await resolveAuthorizedInstitute(actor);
  const staffSnap = await usersCollection().doc(input.staffUid).get();
  const staff = staffSnap.data();
  if (
    !staffSnap.exists ||
    !staff ||
    staff.instituteId !== institute.id ||
    staff.role !== "staff"
  ) {
    throw new AuthError(404, "STAFF_NOT_FOUND", "Staff member not found.");
  }

  const amountPaise = Math.max(0, Math.round(input.amountRupees * 100));
  if (amountPaise <= 0) {
    throw new AuthError(400, "VALIDATION_ERROR", "Amount must be greater than zero.");
  }

  const now = new Date().toISOString();

  // If repayment, settle open advances FIFO
  if (input.type === "repayment") {
    const openSnap = await advancesCol()
      .where("instituteId", "==", institute.id)
      .where("staffUid", "==", input.staffUid)
      .get();
    const openAdvances = openSnap.docs
      .map((d) => d.data() as StaffAdvanceRecord)
      .filter((a) => a.type === "advance" && a.status === "open" && a.remainingPaise > 0)
      .sort((a, b) => a.date.localeCompare(b.date));

    let left = amountPaise;
    for (const adv of openAdvances) {
      if (left <= 0) break;
      const take = Math.min(adv.remainingPaise, left);
      const nextRem = adv.remainingPaise - take;
      await advancesCol()
        .doc(adv.id)
        .update({
          remainingPaise: nextRem,
          status: nextRem === 0 ? "settled" : "open",
          updatedAt: now,
        });
      left -= take;
    }
  }

  const ref = advancesCol().doc();
  const record: StaffAdvanceRecord = {
    id: ref.id,
    instituteId: institute.id,
    staffUid: input.staffUid,
    staffName: staff.displayName,
    type: input.type,
    amountPaise,
    remainingPaise: input.type === "advance" ? amountPaise : 0,
    date: input.date?.trim() || now.slice(0, 10),
    paymentMethod: input.paymentMethod ?? "upi",
    reason: input.reason?.trim() || "",
    status: input.type === "advance" ? "open" : "settled",
    createdBy: actor.email || actor.uid,
    createdAt: now,
    updatedAt: now,
  };
  await ref.set(record);
  return record;
}

export async function deleteStaffAdvanceOrPayroll(
  actor: SessionUser,
  type: "advance" | "payroll",
  id: string
): Promise<void> {
  requireStaffPayrollWrite(actor);
  const institute = await resolveAuthorizedInstitute(actor);
  const col = type === "advance" ? advancesCol() : payrollsCol();
  const ref = col.doc(id);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new AuthError(404, "NOT_FOUND", "Record not found.");
  }
  const data = snap.data() as { instituteId?: string };
  if (data.instituteId !== institute.id) {
    throw new AuthError(403, "FORBIDDEN", "Access denied to this record.");
  }
  await ref.delete();
}
