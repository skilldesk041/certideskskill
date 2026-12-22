import type {
  FeeFollowUpRecord,
  FeePaymentPromiseRecord,
  FollowUpCallOutcome,
  FollowUpContactMethod,
  FollowUpContactedPerson,
  FollowUpDelayReason,
  FollowUpTaskStatus,
  PaymentPromiseStatus,
} from "@/types/fee-followups";

export const DEFAULT_FOLLOWUP_TIMEZONE = "Asia/Kolkata";

export function getTodayIsoInTz(
  date = new Date(),
  timeZone = DEFAULT_FOLLOWUP_TIMEZONE
): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const base = Date.parse(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(base)) return isoDate;
  return new Date(base + days * 86_400_000).toISOString().slice(0, 10);
}

export function getWeekBounds(isoDate: string): { start: string; end: string } {
  const base = new Date(`${isoDate}T00:00:00Z`);
  const day = base.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const start = addDaysToIsoDate(isoDate, diffToMonday);
  const end = addDaysToIsoDate(start, 6);
  return { start, end };
}

export function getMonthBounds(monthKey: string): { start: string; end: string } {
  const [yStr, mStr] = monthKey.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) {
    return { start: `${monthKey}-01`, end: `${monthKey}-28` };
  }
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return {
    start: `${y}-${mm}-01`,
    end: `${y}-${mm}-${String(lastDay).padStart(2, "0")}`,
  };
}

/**
 * Pure dynamic status derivation for a payment promise without mutating DB on read.
 */
export function computeEffectivePromiseStatus(
  promise: Pick<
    FeePaymentPromiseRecord,
    "status" | "promiseDate" | "promisedAmountPaise" | "fulfilledAmountPaise"
  >,
  todayIso: string
): PaymentPromiseStatus {
  if (promise.status === "cancelled" || promise.status === "rescheduled") {
    return promise.status;
  }
  const remaining = Math.max(
    0,
    promise.promisedAmountPaise - promise.fulfilledAmountPaise
  );
  if (remaining <= 0) return "fulfilled";
  if (promise.promiseDate < todayIso) return "missed";
  if (promise.fulfilledAmountPaise > 0) return "partially_fulfilled";
  if (promise.promiseDate === todayIso) return "due_today";
  return "active";
}

/**
 * Pure dynamic status derivation for a follow-up task without mutating DB on read.
 */
export function computeEffectiveFollowUpStatus(
  followUp: Pick<FeeFollowUpRecord, "status" | "nextFollowUpDate">,
  todayIso: string
): FollowUpTaskStatus {
  if (followUp.status === "completed" || followUp.status === "cancelled") {
    return followUp.status;
  }
  if (!followUp.nextFollowUpDate) return "pending";
  if (followUp.nextFollowUpDate < todayIso) return "overdue";
  if (followUp.nextFollowUpDate === todayIso) return "due_today";
  return "pending";
}

export const CONTACT_METHOD_LABELS: Record<FollowUpContactMethod, string> = {
  phone_call: "Phone Call",
  whatsapp: "WhatsApp",
  sms: "SMS",
  in_person: "In Person",
  other: "Other",
};

export const CONTACTED_PERSON_LABELS: Record<FollowUpContactedPerson, string> = {
  student: "Student",
  father: "Father",
  mother: "Mother",
  guardian: "Guardian",
  other: "Other",
};

export const CALL_OUTCOME_LABELS: Record<FollowUpCallOutcome, string> = {
  promised_to_pay: "Promised to Pay",
  partial_payment_promised: "Partial Payment Promised",
  requested_more_time: "Requested More Time",
  call_not_answered: "Call Not Answered",
  phone_switched_off: "Phone Switched Off",
  unable_to_reach: "Unable to Reach",
  payment_disputed: "Payment Disputed",
  already_paid_verification: "Already Paid — Verification Required",
  no_commitment_given: "No Commitment Given",
  other: "Other",
};

export const DELAY_REASON_LABELS: Record<FollowUpDelayReason, string> = {
  financial_difficulty: "Financial Difficulty",
  salary_pending: "Salary Pending",
  family_circumstances: "Family Circumstances",
  medical_circumstances: "Medical Circumstances",
  forgot_payment: "Forgot Payment",
  requested_extension: "Requested Extension",
  course_discontinued: "Course Discontinued",
  fee_dispute: "Fee Dispute",
  other: "Other",
};

export const PROMISE_STATUS_LABELS: Record<PaymentPromiseStatus, string> = {
  active: "Active",
  due_today: "Due Today",
  missed: "Missed",
  partially_fulfilled: "Partially Fulfilled",
  fulfilled: "Fulfilled",
  rescheduled: "Rescheduled",
  cancelled: "Cancelled",
};

export const FOLLOWUP_STATUS_LABELS: Record<
  FollowUpTaskStatus | "never_contacted",
  string
> = {
  never_contacted: "Never Contacted",
  pending: "Pending",
  due_today: "Due Today",
  overdue: "Overdue",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const DEFAULT_PROMISE_REMINDER_TEMPLATE =
  "Dear {student_name}, this is a reminder from {institute_name} regarding your payment commitment of ₹{promised_amount} scheduled for {promise_date}. Kindly contact the institute if you need assistance. Thank you.";

export const DEFAULT_FEE_REMINDER_TEMPLATE =
  "Dear {student_name}, this is a gentle reminder from {institute_name} regarding your pending fee of ₹{remaining_amount}. Please contact us or visit the office to clear your dues. Thank you.";

export function renderFollowUpTemplate(
  template: string,
  vars: {
    studentName: string;
    instituteName: string;
    promisedAmount?: string;
    promiseDate?: string;
    remainingAmount?: string;
  }
): string {
  return template
    .replace(/\{student_name\}/gi, vars.studentName)
    .replace(/\{institute_name\}/gi, vars.instituteName)
    .replace(/\{promised_amount\}/gi, vars.promisedAmount ?? "0")
    .replace(/\{promise_date\}/gi, vars.promiseDate ?? "")
    .replace(/\{remaining_amount\}/gi, vars.remainingAmount ?? "0");
}

export function normalizeIndianWhatsAppPhone(
  raw: string | null | undefined
): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 10) return null;
  return digits.length === 10 ? `91${digits}` : digits;
}

export function buildWhatsAppLink(
  rawPhone: string | null | undefined,
  message: string
): string | null {
  const normalized = normalizeIndianWhatsAppPhone(rawPhone);
  if (!normalized) return null;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export function formatPaiseINR(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format((paise || 0) / 100);
}

export function formatCsvCell(value: unknown): string {
  const s = value === null || value === undefined ? "" : String(value);
  // Neutralize formula injection in spreadsheet tools
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
