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
