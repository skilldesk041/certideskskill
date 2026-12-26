import { z } from "zod";

const id = z.string().regex(/^[\w-]{1,150}$/);
const text = z.string().trim().max(500).default("");
const day = z.string().date();
export const followupStatuses = [
  "Pending",
  "Contacted",
  "Promised to Pay",
  "Not Reachable",
  "Partial Payment",
  "Completed",
] as const;

export const personCategories = [
  "Student",
  "Staff",
  "Friend",
  "Relative",
  "Customer",
  "Business",
  "Other",
] as const;

export type PersonCategory = (typeof personCategories)[number];
const posting = {
  personId: id,
  requestId: z.string().uuid(),
  accountId: id,
  date: day,
  amountPaise: z.number().int().min(1).max(100000000000),
  method: z.enum(["cash", "upi", "bank_transfer", "card"]),
  reference: text,
  notes: text,
  proof: z
    .string()
    .max(350000)
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/)
    .optional(),
};
export const udharInput = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("person"),
    personId: id.optional(),
    name: z.string().trim().min(2).max(120),
    mobile: z
      .string()
      .trim()
      .regex(/^\+?\d{10,15}$/),
    address: text,
    notes: text,
    category: z.enum(personCategories).optional(),
  }),
  z.object({ action: z.literal("give"), ...posting, dueDate: day }),
  z.object({ action: z.literal("recover"), ...posting, dueId: id }),
  z.object({
    action: z.literal("reverse"),
    personId: id,
    requestId: z.string().uuid(),
    transactionId: id,
    notes: z.string().trim().min(3).max(500),
  }),
  z.object({
    action: z.literal("followup"),
    personId: id,
    followupId: id.optional(),
    scheduledAt: z.string().datetime(),
    promisedDate: day.or(z.literal("")),
    remindMinutes: z.number().int().min(0).max(10080),
    status: z.enum(followupStatuses),
    notes: text,
  }),
  z.object({ action: z.literal("template"), message: z.string().trim().min(5).max(500) }),
]);
export type UdharInput = z.infer<typeof udharInput>;
export type Person = {
  id: string;
  name: string;
  mobile: string;
  address: string;
  notes: string;
  category?: PersonCategory;
  given: number;
  recovered: number;
  updatedAt: string;
  nameKey: string;
};
export type Due = {
  id: string;
  personId: string;
  dueDate: string;
  amount: number;
  remaining: number;
};
export type Posting = {
  id: string;
  personId: string;
  dueId: string;
  accountId: string;
  type: "give" | "recover" | "reverse";
  amount: number;
  cashDelta: number;
  receivableDelta: number;
  date: string;
  method: string;
  reference: string;
  notes: string;
  createdAt: string;
  reversedBy?: string;
  reverses?: string;
  hasProof: boolean;
  fingerprint: string;
};
export type Followup = {
  id: string;
  personId: string;
  scheduledAt: string;
  promisedDate: string;
  remindMinutes: number;
  status: (typeof followupStatuses)[number];
  notes: string;
  updatedAt: string;
};
export const defaultReminder =
  "Hello {{name}}, your outstanding balance is {{amount}}. Next due date: {{due_date}}. Please contact us to arrange payment.";
export function cashDelta(type: "give" | "recover", amount: number) {
  return type === "give" ? -amount : amount;
}
export function reminderText(template: string, person: Person, dueDate: string) {
  const fields: Record<string, string> = {
    name: person.name,
    amount: new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
      (person.given - person.recovered) / 100
    ),
    due_date: dueDate || "Not scheduled",
  };
  return template.replace(
    /\{\{(name|amount|due_date)\}\}/g,
    (_, key: string) => fields[key]!
  );
}

export type UdharAccountStatus =
  | "Active"
  | "Partially Paid"
  | "Due Today"
  | "Overdue"
  | "Settled"
  | "No Due Date";

export function computeDueSummary(dues: Due[], today: string) {
  let overdue = 0;
  let dueToday = 0;
  let upcoming = 0;
  let nextDueDate = "";
  for (const d of dues) {
    if (d.remaining <= 0) continue;
    if (!nextDueDate || d.dueDate < nextDueDate) nextDueDate = d.dueDate;
    if (d.dueDate < today) overdue += d.remaining;
    else if (d.dueDate === today) dueToday += d.remaining;
    else upcoming += d.remaining;
  }
  return { overdue, dueToday, upcoming, nextDueDate };
}

export function computeAccountStatus(
  person: Pick<Person, "given" | "recovered">,
  dues: Due[],
  today: string
): UdharAccountStatus {
  const outstanding = Math.max(0, person.given - person.recovered);
  if (person.given > 0 && outstanding === 0) return "Settled";
  if (outstanding === 0) return "No Due Date";
  const summary = computeDueSummary(dues, today);
  if (summary.overdue > 0) return "Overdue";
  if (summary.dueToday > 0) return "Due Today";
  if (person.recovered > 0) return "Partially Paid";
  return summary.nextDueDate ? "Active" : "No Due Date";
}

export function computeAgingBuckets(dues: Due[], today: string) {
  const [ty, tm, td] = today.slice(0, 10).split("-").map(Number);
  const todayMs = Date.UTC(ty || 1970, (tm || 1) - 1, td || 1);
  const buckets = {
    notYetDue: 0,
    days1to30: 0,
    days31to60: 0,
    days61to90: 0,
    over90: 0,
  };
  for (const d of dues) {
    if (d.remaining <= 0) continue;
    if (d.dueDate >= today) {
      buckets.notYetDue += d.remaining;
      continue;
    }
    const [dy, dm, dd] = d.dueDate.slice(0, 10).split("-").map(Number);
    const dueMs = Date.UTC(dy || 1970, (dm || 1) - 1, dd || 1);
    const daysLate = Math.floor((todayMs - dueMs) / 86_400_000);
    if (daysLate <= 30) buckets.days1to30 += d.remaining;
    else if (daysLate <= 60) buckets.days31to60 += d.remaining;
    else if (daysLate <= 90) buckets.days61to90 += d.remaining;
    else buckets.over90 += d.remaining;
  }
  return buckets;
}

export function csvEscapeUdhar(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}
