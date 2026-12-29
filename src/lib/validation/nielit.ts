import { z } from "zod";
import {
  NIELIT_ADMIT_CARD_STATUSES,
  NIELIT_APPLICATION_FEE_STATUSES,
  NIELIT_APPLICATION_STATUSES,
  NIELIT_CERTIFICATE_STATUSES,
  NIELIT_COURSE_TYPES,
  NIELIT_EXAM_MONTHS,
  NIELIT_RESULT_STATUSES,
} from "@/lib/nielit/constants";

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null));

const optionalIsoDate = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine(
    (v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v),
    "Date must be in YYYY-MM-DD format."
  );

const optionalEmail = z
  .string()
  .trim()
  .max(160)
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v.toLowerCase() : null))
  .refine(
    (v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
    "Please enter a valid email address."
  );

const optionalMobile = z
  .string()
  .trim()
  .max(20)
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine(
    (v) => v === null || /^[0-9+\-\s()]{7,20}$/.test(v),
    "Please enter a valid mobile number."
  );

const optionalExamMonth = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine(
    (v) => v === null || NIELIT_EXAM_MONTHS.includes(v),
    "Please select a valid exam month."
  );

const optionalExamYear = z
  .union([z.number(), z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? Math.trunc(n) : Number.NaN;
  })
  .refine(
    (v) => v === null || (Number.isInteger(v) && v >= 2000 && v <= 2100),
    "Exam year must be between 2000 and 2100."
  );

export const nielitProfileUpdateSchema = z
  .object({
    candidateId: optionalTrimmedString(80),
    registrationNumber: optionalTrimmedString(80),
    registrationDate: optionalIsoDate,
    registrationValidity: optionalIsoDate,
    registeredEmail: optionalEmail,
    registeredMobile: optionalMobile,
    apaarId: optionalTrimmedString(60),
    rollNumber: optionalTrimmedString(60),
    aadhaarLinkedMobile: optionalMobile,
    category: optionalTrimmedString(40),
    fatherName: optionalTrimmedString(100),
    motherName: optionalTrimmedString(100),
    qualification: optionalTrimmedString(160),
    address: optionalTrimmedString(300),
    notes: optionalTrimmedString(1000),
  })
  .strict();

export type NielitProfileUpdateInput = z.infer<typeof nielitProfileUpdateSchema>;

export const nielitApplicationCreateSchema = z
  .object({
    courseType: z.enum(NIELIT_COURSE_TYPES).optional(),
    applicationNumber: optionalTrimmedString(80),
    formFillingDate: optionalIsoDate,
    submissionDate: optionalIsoDate,
    examMonth: optionalExamMonth,
    examYear: optionalExamYear,
    transactionId: optionalTrimmedString(100),
    applicationFeeStatus: z
      .enum(NIELIT_APPLICATION_FEE_STATUSES)
      .optional()
      .nullable()
      .transform((v) => v ?? "Pending"),
    remarks: optionalTrimmedString(1000),
    formStatus: z.enum(NIELIT_APPLICATION_STATUSES).optional().default("Not Filled"),
    rollNumber: optionalTrimmedString(80),
    examinationDate: optionalIsoDate,
    examCentre: optionalTrimmedString(200),
    admitCardStatus: z.enum(NIELIT_ADMIT_CARD_STATUSES).optional().default("Pending"),
    resultDate: optionalIsoDate,
    resultStatus: z.enum(NIELIT_RESULT_STATUSES).optional().default("Pending"),
    gradeOrMarks: optionalTrimmedString(60),
    certificateStatus: z.enum(NIELIT_CERTIFICATE_STATUSES).optional().default("Pending"),
  })
  .strict();

export type NielitApplicationCreateInput = z.infer<typeof nielitApplicationCreateSchema>;

export const nielitApplicationUpdateSchema = z
  .object({
    applicationNumber: optionalTrimmedString(80),
    formFillingDate: optionalIsoDate,
    submissionDate: optionalIsoDate,
    examMonth: optionalExamMonth,
    examYear: optionalExamYear,
    transactionId: optionalTrimmedString(100),
    applicationFeeStatus: z.enum(NIELIT_APPLICATION_FEE_STATUSES).optional().nullable(),
    remarks: optionalTrimmedString(1000),
    formStatus: z.enum(NIELIT_APPLICATION_STATUSES).optional(),
    rollNumber: optionalTrimmedString(80),
    examinationDate: optionalIsoDate,
    examCentre: optionalTrimmedString(200),
    admitCardStatus: z.enum(NIELIT_ADMIT_CARD_STATUSES).optional(),
    resultDate: optionalIsoDate,
    resultStatus: z.enum(NIELIT_RESULT_STATUSES).optional(),
    gradeOrMarks: optionalTrimmedString(60),
    certificateStatus: z.enum(NIELIT_CERTIFICATE_STATUSES).optional(),
  })
  .strict();

export type NielitApplicationUpdateInput = z.infer<typeof nielitApplicationUpdateSchema>;

export const nielitListQuerySchema = z.object({
  tab: z.enum(["all", "ccc", "o_level"]).optional().default("all"),
  courseType: z.enum(["all", "CCC", "O Level"]).optional().default("all"),
  batchId: z.string().trim().max(100).optional(),
  examMonth: z.string().trim().max(20).optional(),
  examYear: z
    .string()
    .trim()
    .optional()
    .transform((v) => {
      if (!v) return undefined;
      const n = Number(v);
      return Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : undefined;
    }),
  formStatus: z.string().trim().max(40).optional(),
  admitCardStatus: z.string().trim().max(30).optional(),
  resultStatus: z.string().trim().max(30).optional(),
  certificateStatus: z.string().trim().max(30).optional(),
  admissionDateFrom: z.string().trim().max(20).optional(),
  admissionDateTo: z.string().trim().max(20).optional(),
  submissionDateFrom: z.string().trim().max(20).optional(),
  submissionDateTo: z.string().trim().max(20).optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(25),
});

export type NielitListQueryInput = z.infer<typeof nielitListQuerySchema>;
