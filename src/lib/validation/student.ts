import { z } from "zod";

export const admitStudentSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Student name must be at least 2 characters.")
      .max(100),
    email: z.string().trim().email("Enter a valid student email."),
    studentType: z.enum(["regular", "certificate_only"]).optional(),
    certificateFeePaise: z.number().int().min(0).max(100_000_000).optional(),
    phone: z.string().trim().min(8, "Enter a valid phone number.").max(20),
    guardianName: z.string().trim().max(100).optional(),
    motherName: z.string().trim().max(100).optional(),
    guardianPhone: z.string().trim().max(20).optional(),
    dob: z.string().trim().max(20).optional(),
    gender: z.enum(["male", "female", "other"]).optional(),
    sessionFromDate: z.string().trim().max(20).optional(),
    sessionToDate: z.string().trim().max(20).optional(),
    feeStartMonth: z
      .string()
      .trim()
      .regex(
        /^[1-9]\d{3}-(0[1-9]|1[0-2])$/,
        "Enter a valid fee start month in YYYY-MM format."
      )
      .optional(),
    qualification: z.string().trim().max(120).optional(),
    idProofType: z.string().trim().max(60).optional(),
    idProofNumber: z.string().trim().max(60).optional(),
    photoDataUrl: z.string().max(150000).optional(),
    address: z.string().trim().max(300).optional(),
    admissionDate: z.string().trim().optional(),
    courseId: z.string().trim().optional(),
    batchId: z.string().trim().optional(),
    courseName: z.string().trim().min(2, "Course name is required.").max(120),
    batchName: z.string().trim().max(80).default(""),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
  })
  .superRefine((input, context) => {
    if (input.studentType !== "certificate_only" && !input.batchName) {
      context.addIssue({
        code: "custom",
        path: ["batchName"],
        message: "Batch name is required.",
      });
    }
    if (
      input.studentType === "certificate_only" &&
      input.certificateFeePaise === undefined
    ) {
      context.addIssue({
        code: "custom",
        path: ["certificateFeePaise"],
        message: "Enter the one-time certificate fee.",
      });
    }
  });

export const updateStudentSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(8).max(20),
  guardianName: z.string().trim().max(100).optional(),
  motherName: z.string().trim().max(100).optional(),
  guardianPhone: z.string().trim().max(20).optional(),
  dob: z.string().trim().max(20).optional(),
  gender: z.enum(["male", "female", "other"]).optional(),
  sessionFromDate: z.string().trim().max(20).optional(),
  sessionToDate: z.string().trim().max(20).optional(),
  feeStartMonth: z
    .string()
    .trim()
    .regex(
      /^[1-9]\d{3}-(0[1-9]|1[0-2])$/,
      "Enter a valid fee start month in YYYY-MM format."
    )
    .optional(),
  qualification: z.string().trim().max(120).optional(),
  idProofType: z.string().trim().max(60).optional(),
  idProofNumber: z.string().trim().max(60).optional(),
  photoDataUrl: z.string().max(150000).optional(),
  address: z.string().trim().max(300).optional(),
  courseId: z.string().trim().optional(),
  batchId: z.string().trim().optional(),
  courseName: z.string().trim().min(2).max(120),
  batchName: z.string().trim().max(80),
  confirmCharge: z.boolean().optional(),
  confirmFeeStartMonthChange: z.boolean().optional(),
});

export const studentActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("activate") }),
  z.object({ action: z.literal("disable") }),
  z.object({ action: z.literal("restore") }),
  z.object({ action: z.literal("reset_password") }),
]);

export const createStaffSchema = z.object({
  displayName: z.string().trim().min(2).max(80),
  email: z.string().trim().email("Enter a valid staff email."),
  designation: z.string().trim().max(60).optional(),
  assignedSubjects: z.array(z.string().trim()).optional(),
  assignedBatchIds: z.array(z.string().trim()).optional(),
  permissions: z
    .array(
      z.enum([
        "students:read",
        "students:write",
        "courses:read",
        "courses:write",
        "batches:read",
        "batches:write",
        "staff:read",
        "staff:write",
        "attendance:read",
        "attendance:write",
        "fees:read",
        "fees:write",
        "fee_followups:view",
        "fee_followups:create",
        "fee_followups:update",
        "fee_followups:assign",
        "fee_followups:resolve",
        "fee_followups:export",
        "fee_followups:manage_reminders",
        "udhar:read",
        "udhar:manage",
        "udhar:post",
        "udhar:reverse",
        "udhar:followup",
        "udhar:export",
        "exams:read",
        "exams:write",
        "certificates:read",
        "certificates:issue",
        "wallet:read",
        "reports:read",
        "communication:send",
        "settings:write",
      ])
    )
    .min(1, "Select at least one permission."),
});

export type AdmitStudentInput = z.infer<typeof admitStudentSchema>;
export type UpdateStudentInput = z.infer<typeof updateStudentSchema>;
export type CreateStaffInput = z.infer<typeof createStaffSchema>;
