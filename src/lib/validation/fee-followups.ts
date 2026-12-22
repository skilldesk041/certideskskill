import { z } from "zod";

export const createFollowUpSchema = z.object({
  studentId: z.string().trim().min(1, "Select a student."),
  contactAt: z.string().trim().optional(),
  contactMethod: z.enum(["phone_call", "whatsapp", "sms", "in_person", "other"]),
  contactedPerson: z.enum(["student", "father", "mother", "guardian", "other"]),
  callOutcome: z.enum([
    "promised_to_pay",
    "partial_payment_promised",
    "requested_more_time",
    "call_not_answered",
    "phone_switched_off",
    "unable_to_reach",
    "payment_disputed",
    "already_paid_verification",
    "no_commitment_given",
    "other",
  ]),
  delayReason: z.enum([
    "financial_difficulty",
    "salary_pending",
    "family_circumstances",
    "medical_circumstances",
    "forgot_payment",
    "requested_extension",
    "course_discontinued",
    "fee_dispute",
    "other",
  ]),
  customDelayReason: z.string().trim().max(160).optional(),
  notes: z.string().trim().min(2, "Add discussion notes.").max(2000),
  nextAction: z.string().trim().max(240).optional(),
  assignedTo: z.string().trim().optional(),
  // Optional payment promise
  createPromise: z.boolean().optional(),
  promisedAmountRupees: z.number().finite().positive().optional(),
  promiseDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Promise date must be YYYY-MM-DD.")
    .optional(),
  preferredMethod: z.string().trim().max(40).optional(),
  installmentLabels: z.array(z.string().trim()).optional(),
  promiseNotes: z.string().trim().max(500).optional(),
  idempotencyKey: z.string().trim().max(120).optional(),
  // Optional reminder
  nextFollowUpDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Next follow-up date must be YYYY-MM-DD.")
    .optional(),
  reminderTime: z
    .string()
    .trim()
    .regex(/^\d{2}:\d{2}$/)
    .optional(),
  reminderEnabled: z.boolean().optional(),
  reminderPriority: z.enum(["low", "normal", "high", "urgent"]).optional(),
  remindBeforePromiseDays: z.number().int().min(0).max(14).optional(),
});

export const updateFollowUpTaskSchema = z.object({
  action: z.enum(["complete", "resolve", "cancel", "reopen", "reassign", "revise"]),
  note: z.string().trim().max(1000).optional(),
  assignedTo: z.string().trim().optional(),
  nextFollowUpDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

export const updatePromiseSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("reschedule"),
    newPromiseDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "New promise date must be YYYY-MM-DD."),
    reason: z.string().trim().min(3, "Enter reschedule reason.").max(400),
    newAmountRupees: z.number().finite().positive().optional(),
  }),
  z.object({
    action: z.literal("cancel"),
    reason: z.string().trim().min(3, "Cancellation reason is required.").max(400),
  }),
]);

export type CreateFollowUpInput = z.infer<typeof createFollowUpSchema>;
export type UpdateFollowUpTaskInput = z.infer<typeof updateFollowUpTaskSchema>;
export type UpdatePromiseInput = z.infer<typeof updatePromiseSchema>;
