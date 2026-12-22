export type SalaryType = "monthly" | "hourly" | "per_class";

export type PayrollStatus = "pending" | "partial" | "paid";

export type PayrollPaymentMethod = "cash" | "upi" | "bank_transfer" | "cheque";

export type StaffAdjustmentType =
  "advance" | "adjustment_bonus" | "adjustment_deduction" | "repayment";

export interface StaffSalaryConfigRecord {
  id: string;
  instituteId: string;
  staffUid: string;
  staffName: string;
  staffEmail: string;
  designation: string;
  salaryType: SalaryType;
  monthlySalaryPaise: number;
  payDay: number;
  effectiveFrom: string;
  bankDetails: string;
  notes: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface StaffPayrollRecord {
  id: string;
  instituteId: string;
  staffUid: string;
  staffName: string;
  staffEmail: string;
  month: string; // YYYY-MM
  baseSalaryPaise: number;
  bonusPaise: number;
  deductionPaise: number;
  advanceAdjustedPaise: number;
  netPayablePaise: number;
  paidAmountPaise: number;
  pendingPaise: number;
  status: PayrollStatus;
  paymentMethod?: PayrollPaymentMethod | undefined;
  paymentReference?: string | undefined;
  paidAt?: string | null | undefined;
  notes: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface StaffAdvanceRecord {
  id: string;
  instituteId: string;
  staffUid: string;
  staffName: string;
  type: StaffAdjustmentType;
  amountPaise: number;
  remainingPaise: number;
  date: string;
  paymentMethod: PayrollPaymentMethod;
  reason: string;
  status: "open" | "settled";
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface StaffPayrollSummary {
  totalConfiguredMonthlyPaise: number;
  configuredStaffCount: number;
  monthNetPayablePaise: number;
  monthPaidPaise: number;
  monthPendingPaise: number;
  totalOpenAdvancesPaise: number;
}
