"use client";

import * as React from "react";
import {
  AlertCircle,
  Banknote,
  Calendar,
  CheckCircle2,
  IndianRupee,
  Plus,
  RefreshCw,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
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

function formatINR(paise: number): string {
  return `₹${(paise / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

function getCurrentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

const ADJUSTMENT_LABELS: Record<StaffAdjustmentType, string> = {
  advance: "Advance Given",
  adjustment_bonus: "Bonus Adjustment",
  adjustment_deduction: "Deduction",
  repayment: "Advance Repayment",
};

export function StaffPayrollPanel({
  initialStaff,
  canManage,
}: {
  initialStaff: UserProfileRecord[];
  canManage: boolean;
}) {
  const [month, setMonth] = React.useState(getCurrentMonth);
  const [staff, setStaff] = React.useState<UserProfileRecord[]>(initialStaff);
  const [salaries, setSalaries] = React.useState<StaffSalaryConfigRecord[]>([]);
  const [payrolls, setPayrolls] = React.useState<StaffPayrollRecord[]>([]);
  const [advances, setAdvances] = React.useState<StaffAdvanceRecord[]>([]);
  const [summary, setSummary] = React.useState<StaffPayrollSummary>({
    totalConfiguredMonthlyPaise: 0,
    configuredStaffCount: 0,
    monthNetPayablePaise: 0,
    monthPaidPaise: 0,
    monthPendingPaise: 0,
    totalOpenAdvancesPaise: 0,
  });
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Set Salary Modal
  const [salaryTarget, setSalaryTarget] = React.useState<UserProfileRecord | null>(null);
  const [designation, setDesignation] = React.useState("Teacher");
  const [salaryType, setSalaryType] = React.useState<SalaryType>("monthly");
  const [monthlySalary, setMonthlySalary] = React.useState("");
  const [payDay, setPayDay] = React.useState("5");
  const [bankDetails, setBankDetails] = React.useState("");
  const [salaryNotes, setSalaryNotes] = React.useState("");

  // Pay / Adjust Payroll Modal
  const [payrollTarget, setPayrollTarget] = React.useState<StaffPayrollRecord | null>(
    null
  );
  const [bonusRupees, setBonusRupees] = React.useState("0");
  const [deductionRupees, setDeductionRupees] = React.useState("0");
  const [advanceAdjustedRupees, setAdvanceAdjustedRupees] = React.useState("0");
  const [payNowRupees, setPayNowRupees] = React.useState("0");
  const [paymentMethod, setPaymentMethod] = React.useState<PayrollPaymentMethod>("upi");
  const [paymentRef, setPaymentRef] = React.useState("");
  const [payrollNotes, setPayrollNotes] = React.useState("");

  // Advance / Adjustment Modal
  const [advanceModalOpen, setAdvanceModalOpen] = React.useState(false);
  const [advStaffUid, setAdvStaffUid] = React.useState(initialStaff[0]?.uid ?? "");
  const [advType, setAdvType] = React.useState<StaffAdjustmentType>("advance");
  const [advAmount, setAdvAmount] = React.useState("");
  const [advDate, setAdvDate] = React.useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [advMethod, setAdvMethod] = React.useState<PayrollPaymentMethod>("upi");
  const [advReason, setAdvReason] = React.useState("");

  const loadOverview = React.useCallback(async (targetMonth: string) => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/institute/staff/payroll?month=${encodeURIComponent(targetMonth)}`,
        { cache: "no-store" }
      );
      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          month: string;
          staff: UserProfileRecord[];
          salaries: StaffSalaryConfigRecord[];
          payrolls: StaffPayrollRecord[];
          advances: StaffAdvanceRecord[];
          summary: StaffPayrollSummary;
        };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Failed to load payroll data.",
        });
        return;
      }
      setStaff(json.data.staff);
      setSalaries(json.data.salaries);
      setPayrolls(json.data.payrolls);
      setAdvances(json.data.advances);
      setSummary(json.data.summary);
    } catch {
      setFeedback({ type: "error", text: "Network error while loading payroll data." });
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const t = setTimeout(() => {
      void loadOverview(month);
    }, 0);
    return () => clearTimeout(t);
  }, [month, loadOverview]);

  const salaryByUid = React.useMemo(() => {
    const map = new Map<string, StaffSalaryConfigRecord>();
    for (const s of salaries) map.set(s.staffUid, s);
    return map;
  }, [salaries]);

  const openAdvanceByUid = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const a of advances) {
      if (a.type === "advance" && a.status === "open") {
        map.set(a.staffUid, (map.get(a.staffUid) ?? 0) + a.remainingPaise);
      }
    }
    return map;
  }, [advances]);

  const openSalaryModal = (member: UserProfileRecord) => {
    const cfg = salaryByUid.get(member.uid);
    setSalaryTarget(member);
    setDesignation(cfg?.designation ?? "Teacher");
    setSalaryType(cfg?.salaryType ?? "monthly");
    setMonthlySalary(cfg ? String(cfg.monthlySalaryPaise / 100) : "");
    setPayDay(String(cfg?.payDay ?? 5));
    setBankDetails(cfg?.bankDetails ?? "");
    setSalaryNotes(cfg?.notes ?? "");
  };

  const handleSaveSalary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!salaryTarget) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/institute/staff/payroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set_salary",
          staffUid: salaryTarget.uid,
          designation,
          salaryType,
          monthlySalaryRupees: Number(monthlySalary),
          payDay: Number(payDay) || 5,
          bankDetails,
          notes: salaryNotes,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Failed to save salary.",
        });
        return;
      }
      setSalaryTarget(null);
      setFeedback({
        type: "success",
        text: `Salary saved for ${salaryTarget.displayName}.`,
      });
      await loadOverview(month);
    } finally {
      setBusy(false);
    }
  };

  const handleGeneratePayroll = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/institute/staff/payroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "generate_payroll", month }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { created: number; skipped: number };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Failed to generate payroll.",
        });
        return;
      }
      setFeedback({
        type: "success",
        text: `Generated ${json.data.created} payroll record(s) for ${month} (${json.data.skipped} skipped).`,
      });
      await loadOverview(month);
    } finally {
      setBusy(false);
    }
  };

  const openPayrollModal = (p: StaffPayrollRecord) => {
    setPayrollTarget(p);
    setBonusRupees(String(p.bonusPaise / 100));
    setDeductionRupees(String(p.deductionPaise / 100));
    setAdvanceAdjustedRupees(String(p.advanceAdjustedPaise / 100));
    setPayNowRupees(String(p.pendingPaise / 100));
    setPaymentMethod(p.paymentMethod ?? "upi");
    setPaymentRef(p.paymentReference ?? "");
    setPayrollNotes(p.notes ?? "");
  };

  const handleSavePayroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payrollTarget) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/institute/staff/payroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_payroll",
          payrollId: payrollTarget.id,
          bonusRupees: Number(bonusRupees) || 0,
          deductionRupees: Number(deductionRupees) || 0,
          advanceAdjustedRupees: Number(advanceAdjustedRupees) || 0,
          payNowRupees: Number(payNowRupees) || 0,
          paymentMethod,
          paymentReference: paymentRef,
          notes: payrollNotes,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Failed to update payroll.",
        });
        return;
      }
      setPayrollTarget(null);
      setFeedback({
        type: "success",
        text: `Payroll updated for ${payrollTarget.staffName}.`,
      });
      await loadOverview(month);
    } finally {
      setBusy(false);
    }
  };

  const handleRecordAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!advStaffUid) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/institute/staff/payroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "record_advance",
          staffUid: advStaffUid,
          type: advType,
          amountRupees: Number(advAmount),
          date: advDate,
          paymentMethod: advMethod,
          reason: advReason,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Failed to record advance/adjustment.",
        });
        return;
      }
      setAdvanceModalOpen(false);
      setAdvAmount("");
      setAdvReason("");
      setFeedback({
        type: "success",
        text: `${ADJUSTMENT_LABELS[advType]} recorded successfully.`,
      });
      await loadOverview(month);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRecord = async (type: "advance" | "payroll", id: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/institute/staff/payroll?type=${type}&id=${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        setFeedback({ type: "error", text: "Could not delete record." });
        return;
      }
      setFeedback({ type: "success", text: "Record deleted." });
      await loadOverview(month);
    } finally {
      setBusy(false);
    }
  };

  const computedNetForModal = payrollTarget
    ? Math.max(
        0,
        payrollTarget.baseSalaryPaise / 100 +
          (Number(bonusRupees) || 0) -
          (Number(deductionRupees) || 0) -
          (Number(advanceAdjustedRupees) || 0)
      )
    : 0;

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="border-border bg-background rounded-xl border p-4 shadow-xs">
          <p className="text-muted text-xs font-medium">Monthly Salary Budget</p>
          <p className="text-foreground mt-1 text-xl font-bold tabular-nums">
            {formatINR(summary.totalConfiguredMonthlyPaise)}
          </p>
          <p className="text-muted mt-0.5 text-[11px]">
            {summary.configuredStaffCount} staff configured
          </p>
        </div>
        <div className="border-border bg-background rounded-xl border p-4 shadow-xs">
          <p className="text-muted text-xs font-medium">Paid ({month})</p>
          <p className="mt-1 text-xl font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
            {formatINR(summary.monthPaidPaise)}
          </p>
          <p className="text-muted mt-0.5 text-[11px]">
            of {formatINR(summary.monthNetPayablePaise)} net payable
          </p>
        </div>
        <div className="border-border bg-background rounded-xl border p-4 shadow-xs">
          <p className="text-muted text-xs font-medium">Pending Payroll ({month})</p>
          <p className="mt-1 text-xl font-bold text-amber-600 tabular-nums dark:text-amber-400">
            {formatINR(summary.monthPendingPaise)}
          </p>
          <p className="text-muted mt-0.5 text-[11px]">
            {payrolls.filter((p) => p.status !== "paid").length} unpaid record(s)
          </p>
        </div>
        <div className="border-border bg-background rounded-xl border p-4 shadow-xs">
          <p className="text-muted text-xs font-medium">Open Advances</p>
          <p className="text-danger mt-1 text-xl font-bold tabular-nums">
            {formatINR(summary.totalOpenAdvancesPaise)}
          </p>
          <p className="text-muted mt-0.5 text-[11px]">Pending recovery / adjustment</p>
        </div>
      </div>

      {feedback ? (
        <div
          className={`flex items-center justify-between gap-2 rounded-lg border p-3 text-sm ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
              : "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} aria-label="Dismiss">
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {/* Salary Configuration */}
      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <IndianRupee className="h-4 w-4" />
            Staff &amp; Teacher Salary Setup
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            {canManage ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setAdvStaffUid(staff[0]?.uid ?? "");
                  setAdvanceModalOpen(true);
                }}
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Advance / Adjustment
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-border bg-surface text-muted border-b">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Staff / Teacher</th>
                  <th className="px-3 py-2.5 font-semibold">Designation</th>
                  <th className="px-3 py-2.5 font-semibold">Type</th>
                  <th className="px-3 py-2.5 font-semibold">Monthly Salary</th>
                  <th className="px-3 py-2.5 font-semibold">Pay Day</th>
                  <th className="px-3 py-2.5 font-semibold">Open Advance</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {staff.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-muted px-3 py-6 text-center">
                      No staff or teachers added yet. Add them from the Staff &amp;
                      Permissions tab.
                    </td>
                  </tr>
                ) : (
                  staff.map((m) => {
                    const cfg = salaryByUid.get(m.uid);
                    const openAdv = openAdvanceByUid.get(m.uid) ?? 0;
                    return (
                      <tr key={m.uid}>
                        <td className="px-3 py-2.5">
                          <p className="text-foreground font-medium">{m.displayName}</p>
                          <p className="text-muted text-[11px]">{m.email}</p>
                        </td>
                        <td className="px-3 py-2.5">{cfg?.designation ?? "—"}</td>
                        <td className="px-3 py-2.5 capitalize">
                          {cfg ? cfg.salaryType.replace("_", " ") : "—"}
                        </td>
                        <td className="text-foreground px-3 py-2.5 font-semibold tabular-nums">
                          {cfg ? formatINR(cfg.monthlySalaryPaise) : "Not set"}
                        </td>
                        <td className="px-3 py-2.5 tabular-nums">
                          {cfg ? `${cfg.payDay}th` : "—"}
                        </td>
                        <td className="text-danger px-3 py-2.5 font-medium tabular-nums">
                          {openAdv > 0 ? formatINR(openAdv) : "₹0"}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge variant={m.disabled ? "danger" : "success"}>
                            {m.disabled ? "Suspended" : "Active"}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {canManage ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openSalaryModal(m)}
                            >
                              {cfg ? "Edit Salary" : "Set Salary"}
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Monthly Payroll Table */}
      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Banknote className="h-4 w-4" />
            Monthly Payroll
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <Calendar className="text-muted h-3.5 w-3.5" />
              <input
                type="month"
                aria-label="Select payroll month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="border-border bg-surface text-foreground h-9 rounded-lg border px-2.5 text-xs focus:outline-none"
              />
            </div>
            <Button
              size="sm"
              variant="outline"
              loading={loading}
              onClick={() => void loadOverview(month)}
            >
              <RefreshCw className="mr-1 h-3.5 w-3.5" />
              Refresh
            </Button>
            {canManage ? (
              <Button
                size="sm"
                loading={busy}
                onClick={() => void handleGeneratePayroll()}
              >
                Generate Payroll ({month})
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-border bg-surface text-muted border-b">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Staff</th>
                  <th className="px-3 py-2.5 font-semibold">Base</th>
                  <th className="px-3 py-2.5 font-semibold">Bonus</th>
                  <th className="px-3 py-2.5 font-semibold">Deduction</th>
                  <th className="px-3 py-2.5 font-semibold">Adv. Adjusted</th>
                  <th className="px-3 py-2.5 font-semibold">Net Payable</th>
                  <th className="px-3 py-2.5 font-semibold">Paid</th>
                  <th className="px-3 py-2.5 font-semibold">Pending</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {payrolls.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="text-muted px-3 py-6 text-center">
                      No payroll generated for {month}. Set salaries above and click{" "}
                      <strong>Generate Payroll</strong>.
                    </td>
                  </tr>
                ) : (
                  payrolls.map((p) => (
                    <tr key={p.id}>
                      <td className="text-foreground px-3 py-2.5 font-medium">
                        {p.staffName}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums">
                        {formatINR(p.baseSalaryPaise)}
                      </td>
                      <td className="text-success px-3 py-2.5 tabular-nums">
                        +{formatINR(p.bonusPaise)}
                      </td>
                      <td className="text-danger px-3 py-2.5 tabular-nums">
                        -{formatINR(p.deductionPaise)}
                      </td>
                      <td className="text-warning px-3 py-2.5 tabular-nums">
                        -{formatINR(p.advanceAdjustedPaise)}
                      </td>
                      <td className="text-foreground px-3 py-2.5 font-bold tabular-nums">
                        {formatINR(p.netPayablePaise)}
                      </td>
                      <td className="text-success px-3 py-2.5 font-semibold tabular-nums">
                        {formatINR(p.paidAmountPaise)}
                      </td>
                      <td className="text-foreground px-3 py-2.5 font-semibold tabular-nums">
                        {formatINR(p.pendingPaise)}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge
                          variant={
                            p.status === "paid"
                              ? "success"
                              : p.status === "partial"
                                ? "warning"
                                : "outline"
                          }
                        >
                          {p.status.toUpperCase()}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {canManage ? (
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant={p.status === "paid" ? "outline" : "primary"}
                              onClick={() => openPayrollModal(p)}
                            >
                              {p.status === "paid" ? "View / Adjust" : "Adjust / Pay"}
                            </Button>
                            {p.paidAmountPaise === 0 ? (
                              <Button
                                size="sm"
                                variant="outline"
                                aria-label="Delete payroll"
                                onClick={() => void handleDeleteRecord("payroll", p.id)}
                                className="text-danger hover:bg-danger/10"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            ) : null}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Advances & Adjustments Ledger */}
      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Wallet className="h-4 w-4" />
            Advances &amp; Adjustments Ledger
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-border bg-surface text-muted border-b">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Date</th>
                  <th className="px-3 py-2.5 font-semibold">Staff</th>
                  <th className="px-3 py-2.5 font-semibold">Type</th>
                  <th className="px-3 py-2.5 font-semibold">Amount</th>
                  <th className="px-3 py-2.5 font-semibold">Remaining</th>
                  <th className="px-3 py-2.5 font-semibold">Method</th>
                  <th className="px-3 py-2.5 font-semibold">Reason</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {advances.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="text-muted px-3 py-6 text-center">
                      No advance payments or adjustments recorded yet.
                    </td>
                  </tr>
                ) : (
                  advances.map((a) => (
                    <tr key={a.id}>
                      <td className="px-3 py-2.5 font-mono">{a.date}</td>
                      <td className="text-foreground px-3 py-2.5 font-medium">
                        {a.staffName}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge
                          variant={
                            a.type === "advance"
                              ? "warning"
                              : a.type === "adjustment_bonus"
                                ? "success"
                                : a.type === "adjustment_deduction"
                                  ? "danger"
                                  : "primary"
                          }
                        >
                          {ADJUSTMENT_LABELS[a.type]}
                        </Badge>
                      </td>
                      <td className="text-foreground px-3 py-2.5 font-semibold tabular-nums">
                        {formatINR(a.amountPaise)}
                      </td>
                      <td className="text-danger px-3 py-2.5 tabular-nums">
                        {a.type === "advance" ? formatINR(a.remainingPaise) : "—"}
                      </td>
                      <td className="px-3 py-2.5 uppercase">
                        {a.paymentMethod.replace("_", " ")}
                      </td>
                      <td className="text-muted px-3 py-2.5">{a.reason || "—"}</td>
                      <td className="px-3 py-2.5">
                        <Badge variant={a.status === "open" ? "warning" : "success"}>
                          {a.status}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {canManage ? (
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label="Delete entry"
                            onClick={() => void handleDeleteRecord("advance", a.id)}
                            className="text-danger hover:bg-danger/10"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Set Salary Modal */}
      {salaryTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setSalaryTarget(null)}
        >
          <div
            className="border-border bg-background w-full max-w-md rounded-2xl border p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-foreground text-base font-bold">
                Salary Setup — {salaryTarget.displayName}
              </h3>
              <button type="button" onClick={() => setSalaryTarget(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveSalary} className="space-y-3">
              <Input
                label="Designation"
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                placeholder="e.g. Senior Teacher, Accountant"
              />
              <div className="grid grid-cols-2 gap-3">
                <Select
                  label="Salary Type"
                  value={salaryType}
                  onChange={(e) => setSalaryType(e.target.value as SalaryType)}
                  options={[
                    { value: "monthly", label: "Monthly Fixed" },
                    { value: "hourly", label: "Hourly Estimate" },
                    { value: "per_class", label: "Per Class Estimate" },
                  ]}
                />
                <Input
                  label="Pay Day (1-28)"
                  type="number"
                  min={1}
                  max={28}
                  value={payDay}
                  onChange={(e) => setPayDay(e.target.value)}
                />
              </div>
              <Input
                label="Monthly Salary (INR)"
                type="number"
                min={0}
                step="0.01"
                required
                value={monthlySalary}
                onChange={(e) => setMonthlySalary(e.target.value)}
                placeholder="e.g. 15000"
              />
              <Input
                label="Bank / UPI Details (Optional)"
                value={bankDetails}
                onChange={(e) => setBankDetails(e.target.value)}
                placeholder="UPI ID or Account Number"
              />
              <Input
                label="Notes (Optional)"
                value={salaryNotes}
                onChange={(e) => setSalaryNotes(e.target.value)}
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSalaryTarget(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" loading={busy}>
                  Save Salary
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Adjust / Pay Payroll Modal */}
      {payrollTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setPayrollTarget(null)}
        >
          <div
            className="border-border bg-background w-full max-w-md rounded-2xl border p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-foreground text-base font-bold">
                Payroll — {payrollTarget.staffName} ({payrollTarget.month})
              </h3>
              <button type="button" onClick={() => setPayrollTarget(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="border-border bg-surface mb-3 flex justify-between rounded-lg border px-3 py-2 text-xs">
              <span>Base: {formatINR(payrollTarget.baseSalaryPaise)}</span>
              <span>
                Open Advance:{" "}
                <strong className="text-danger">
                  {formatINR(openAdvanceByUid.get(payrollTarget.staffUid) ?? 0)}
                </strong>
              </span>
            </div>
            <form onSubmit={handleSavePayroll} className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <Input
                  label="Bonus (₹)"
                  type="number"
                  min={0}
                  step="0.01"
                  value={bonusRupees}
                  onChange={(e) => setBonusRupees(e.target.value)}
                />
                <Input
                  label="Deduction (₹)"
                  type="number"
                  min={0}
                  step="0.01"
                  value={deductionRupees}
                  onChange={(e) => setDeductionRupees(e.target.value)}
                />
                <Input
                  label="Adv. Adjust (₹)"
                  type="number"
                  min={0}
                  step="0.01"
                  value={advanceAdjustedRupees}
                  onChange={(e) => setAdvanceAdjustedRupees(e.target.value)}
                />
              </div>
              <div className="border-border bg-primary/5 flex items-center justify-between rounded-lg border px-3 py-2 text-xs">
                <span>Computed Net Payable</span>
                <strong className="text-foreground text-sm tabular-nums">
                  ₹{computedNetForModal.toLocaleString("en-IN")}
                </strong>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Pay Now Amount (₹)"
                  type="number"
                  min={0}
                  step="0.01"
                  value={payNowRupees}
                  onChange={(e) => setPayNowRupees(e.target.value)}
                />
                <Select
                  label="Payment Method"
                  value={paymentMethod}
                  onChange={(e) =>
                    setPaymentMethod(e.target.value as PayrollPaymentMethod)
                  }
                  options={[
                    { value: "upi", label: "UPI" },
                    { value: "cash", label: "Cash" },
                    { value: "bank_transfer", label: "Bank Transfer" },
                    { value: "cheque", label: "Cheque" },
                  ]}
                />
              </div>
              <Input
                label="Reference / Transaction ID"
                value={paymentRef}
                onChange={(e) => setPaymentRef(e.target.value)}
              />
              <Input
                label="Notes"
                value={payrollNotes}
                onChange={(e) => setPayrollNotes(e.target.value)}
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPayrollTarget(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" loading={busy}>
                  Save &amp; Record Payment
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Advance / Adjustment Modal */}
      {advanceModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setAdvanceModalOpen(false)}
        >
          <div
            className="border-border bg-background w-full max-w-md rounded-2xl border p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-foreground text-base font-bold">
                Record Advance / Adjustment
              </h3>
              <button type="button" onClick={() => setAdvanceModalOpen(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleRecordAdvance} className="space-y-3">
              <Select
                label="Staff / Teacher"
                value={advStaffUid}
                onChange={(e) => setAdvStaffUid(e.target.value)}
                options={staff.map((m) => ({
                  value: m.uid,
                  label: `${m.displayName} (${m.email})`,
                }))}
              />
              <div className="grid grid-cols-2 gap-3">
                <Select
                  label="Entry Type"
                  value={advType}
                  onChange={(e) => setAdvType(e.target.value as StaffAdjustmentType)}
                  options={[
                    { value: "advance", label: "Advance Given" },
                    { value: "repayment", label: "Advance Repayment" },
                    { value: "adjustment_bonus", label: "Bonus Adjustment" },
                    { value: "adjustment_deduction", label: "Deduction" },
                  ]}
                />
                <Input
                  label="Amount (₹)"
                  type="number"
                  min={1}
                  step="0.01"
                  required
                  value={advAmount}
                  onChange={(e) => setAdvAmount(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Date"
                  type="date"
                  value={advDate}
                  onChange={(e) => setAdvDate(e.target.value)}
                />
                <Select
                  label="Payment Method"
                  value={advMethod}
                  onChange={(e) => setAdvMethod(e.target.value as PayrollPaymentMethod)}
                  options={[
                    { value: "upi", label: "UPI" },
                    { value: "cash", label: "Cash" },
                    { value: "bank_transfer", label: "Bank Transfer" },
                    { value: "cheque", label: "Cheque" },
                  ]}
                />
              </div>
              <Input
                label="Reason / Notes"
                value={advReason}
                onChange={(e) => setAdvReason(e.target.value)}
                placeholder="e.g. Festival advance, leave deduction..."
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAdvanceModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" loading={busy}>
                  Save Entry
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
