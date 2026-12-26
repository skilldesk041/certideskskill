import { z } from "zod";

export const attendanceStatusSchema = z.enum(["present", "absent", "leave", "late"]);

export const markAttendanceSchema = z.object({
  batchId: z.string().trim().min(1, "Batch is required."),
  batchName: z.string().trim().min(1, "Batch name is required."),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  correctionReason: z.string().trim().max(300).optional(),
  entries: z
    .array(
      z.object({
        studentId: z.string().trim().min(1),
        status: attendanceStatusSchema,
        remarks: z.string().trim().max(250).nullable().optional(),
      })
    )
    .min(1, "Provide at least one attendance entry.")
    .max(500, "Cannot save more than 500 entries in one batch."),
});

export const attendanceSettingsSchema = z.object({
  minRequiredPercentage: z.number().int().min(1).max(100),
  workingDays: z.array(z.number().int().min(0).max(6)).min(1),
  weeklyHolidays: z.array(z.number().int().min(0).max(6)),
  customHolidays: z
    .array(
      z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Holiday date must be YYYY-MM-DD"),
        name: z.string().trim().min(1).max(80),
      })
    )
    .max(200),
  enableLateStatus: z.boolean(),
  lateCountsAsPresent: z.boolean(),
  leaveCountsInDenominator: z.boolean(),
  allowPastDateEditing: z.boolean(),
  pastDateEditWindowDays: z.number().int().min(0).max(365),
  requireCorrectionReason: z.boolean(),
  consecutiveAbsenceThreshold: z.number().int().min(1).max(30),
  lowAttendanceThreshold: z.number().int().min(1).max(100),
});

export const createAttendanceFollowUpSchema = z.object({
  studentId: z.string().trim().min(1),
  note: z.string().trim().min(2, "Enter a follow-up note.").max(500),
  followUpDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  contactStatus: z.enum([
    "not_contacted",
    "called",
    "messaged",
    "parent_notified",
    "no_response",
  ]),
  status: z.enum(["pending", "resolved"]).optional(),
});

export const updateAttendanceFollowUpSchema = z.object({
  id: z.string().trim().min(1),
  note: z.string().trim().min(2).max(500).optional(),
  followUpDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  contactStatus: z
    .enum(["not_contacted", "called", "messaged", "parent_notified", "no_response"])
    .optional(),
  status: z.enum(["pending", "resolved"]).optional(),
});
