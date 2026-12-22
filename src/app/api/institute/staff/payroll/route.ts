import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";
import {
  deleteStaffAdvanceOrPayroll,
  generateMonthlyPayroll,
  getStaffPayrollOverview,
  recordStaffAdvanceOrAdjustment,
  updateOrPayPayroll,
  upsertStaffSalaryConfig,
} from "@/services/staff-payroll.service";

const setSalarySchema = z.object({
  action: z.literal("set_salary"),
  staffUid: z.string().trim().min(1),
  designation: z.string().trim().max(80).optional(),
  salaryType: z.enum(["monthly", "hourly", "per_class"]).optional(),
  monthlySalaryRupees: z.coerce.number().min(0).max(10_000_000),
  payDay: z.coerce.number().int().min(1).max(28).optional(),
  effectiveFrom: z.string().trim().max(20).optional(),
  bankDetails: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(300).optional(),
});

const generatePayrollSchema = z.object({
  action: z.literal("generate_payroll"),
  month: z.string().regex(/^\d{4}-\d{2}$/, "Month must be YYYY-MM."),
});

const updatePayrollSchema = z.object({
  action: z.literal("update_payroll"),
  payrollId: z.string().trim().min(1),
  bonusRupees: z.coerce.number().min(0).max(10_000_000).optional(),
  deductionRupees: z.coerce.number().min(0).max(10_000_000).optional(),
  advanceAdjustedRupees: z.coerce.number().min(0).max(10_000_000).optional(),
  payNowRupees: z.coerce.number().min(0).max(10_000_000).optional(),
  paymentMethod: z.enum(["cash", "upi", "bank_transfer", "cheque"]).optional(),
  paymentReference: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(300).optional(),
});

const recordAdvanceSchema = z.object({
  action: z.literal("record_advance"),
  staffUid: z.string().trim().min(1),
  type: z.enum(["advance", "adjustment_bonus", "adjustment_deduction", "repayment"]),
  amountRupees: z.coerce.number().positive().max(10_000_000),
  date: z.string().trim().max(20).optional(),
  paymentMethod: z.enum(["cash", "upi", "bank_transfer", "cheque"]).optional(),
  reason: z.string().trim().max(300).optional(),
});

const postSchema = z.discriminatedUnion("action", [
  setSalarySchema,
  generatePayrollSchema,
  updatePayrollSchema,
  recordAdvanceSchema,
]);

export async function GET(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const month = request.nextUrl.searchParams.get("month") ?? undefined;
    const overview = await getStaffPayrollOverview(actor, month);
    return jsonOk(overview);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const body: unknown = await request.json().catch(() => null);
    const parsed = postSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid payroll request payload."
      );
    }

    const data = parsed.data;
    if (data.action === "set_salary") {
      const salary = await upsertStaffSalaryConfig(actor, data);
      return jsonOk({ salary });
    }
    if (data.action === "generate_payroll") {
      const result = await generateMonthlyPayroll(actor, data.month);
      return jsonOk(result, 201);
    }
    if (data.action === "update_payroll") {
      const payroll = await updateOrPayPayroll(actor, data);
      return jsonOk({ payroll });
    }
    const advance = await recordStaffAdvanceOrAdjustment(actor, data);
    return jsonOk({ advance }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const type = request.nextUrl.searchParams.get("type");
    const id = request.nextUrl.searchParams.get("id")?.trim();
    if ((type !== "advance" && type !== "payroll") || !id) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        "Valid type (advance|payroll) and id are required."
      );
    }
    await deleteStaffAdvanceOrPayroll(actor, type, id);
    return jsonOk({ deleted: true });
  } catch (error) {
    return handleApiError(error);
  }
}
