"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CalendarCheck, CheckCircle2, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  computeMonthlyDueBreakdown,
  resolveFeeStartMonth,
} from "@/lib/finance/monthly-dues";
import type { StudentFeePlanRecord } from "@/types/academic";
import type {
  FeePaymentMethod,
  FeeReceiptRecord,
  InstituteAccountRecord,
} from "@/types/finance";

export interface FeeCollectStudentOption {
  id: string;
  studentId: string;
  fullName: string;
  courseName: string;
  phone?: string | undefined;
  sessionFromDate?: string | undefined;
  feeStartMonth?: string | undefined;
  admissionDate?: string | undefined;
  courseFeePaise?: number | undefined;
  monthlyFeePaise?: number | undefined;
  durationMonths?: number | undefined;
  admissionFeePaise?: number | undefined;
}

export function FeeCollectClient({
  plans,
  accounts,
  students = [],
  initialStudentId,
}: {
  plans: StudentFeePlanRecord[];
  accounts: InstituteAccountRecord[];
  students?: FeeCollectStudentOption[];
  initialStudentId?: string | undefined;
}) {
  const router = useRouter();
  const [query, setQuery] = React.useState("");

  const studentMap = React.useMemo(
    () => new Map(students.map((s) => [s.id, s])),
    [students]
  );

  const unifiedOptions = React.useMemo(() => {
    const planByStudentId = new Map(plans.map((p) => [p.studentId, p]));
    const items: Array<{
      key: string;
      feePlanId: string | null;
      studentId: string;
      studentCode: string;
      studentName: string;
      courseName: string;
      plan: StudentFeePlanRecord | null;
      studentMeta: FeeCollectStudentOption | undefined;
    }> = plans.map((p) => ({
      key: `plan:${p.id}`,
      feePlanId: p.id,
      studentId: p.studentId,
      studentCode: p.studentCode,
      studentName: p.studentName,
      courseName: p.courseName,
      plan: p,
      studentMeta: studentMap.get(p.studentId),
    }));

    for (const st of students) {
      if (!planByStudentId.has(st.id)) {
        items.push({
          key: `student:${st.id}`,
          feePlanId: null,
          studentId: st.id,
          studentCode: st.studentId,
          studentName: st.fullName,
          courseName: st.courseName,
          plan: null,
          studentMeta: st,
        });
      }
    }
    return items;
  }, [plans, students, studentMap]);

  const filteredOptions = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return unifiedOptions;
    return unifiedOptions.filter(
      (o) =>
        o.studentName.toLowerCase().includes(q) ||
        o.studentCode.toLowerCase().includes(q) ||
        o.courseName.toLowerCase().includes(q)
    );
  }, [unifiedOptions, query]);

  const [selectedKey, setSelectedKey] = React.useState(() => {
    if (initialStudentId) {
      const matched = unifiedOptions.find((o) => o.studentId === initialStudentId);
      if (matched) return matched.key;
    }
    const withDue = unifiedOptions.find((o) => o.plan && o.plan.pendingPaise > 0);
    return withDue?.key ?? unifiedOptions[0]?.key ?? "";
  });

  const selectedEntry =
    unifiedOptions.find((o) => o.key === selectedKey) ?? filteredOptions[0] ?? null;

  // Build synthetic plan preview if student has no plan yet so monthly breakdown works seamlessly
  const effectivePlan = React.useMemo<StudentFeePlanRecord | null>(() => {
    if (!selectedEntry) return null;
    const meta = selectedEntry.studentMeta;
    if (selectedEntry.plan) {
      return selectedEntry.plan;
    }
    const feeStartMonth = resolveFeeStartMonth(
      meta?.feeStartMonth,
      meta?.sessionFromDate,
      meta?.admissionDate
    );
    const total = meta?.courseFeePaise ?? 0;
    if (total <= 0) return null;
    return {
      id: "preview",
      instituteId: "",
      studentId: selectedEntry.studentId,
      studentCode: selectedEntry.studentCode,
      studentName: selectedEntry.studentName,
      courseName: selectedEntry.courseName,
      totalFeePaise: total,
      ...(meta?.monthlyFeePaise !== undefined
        ? { monthlyFeePaise: meta.monthlyFeePaise }
        : {}),
      ...(meta?.durationMonths !== undefined
        ? { durationMonths: meta.durationMonths }
        : {}),
      ...(meta?.admissionFeePaise !== undefined
        ? { admissionFeePaise: meta.admissionFeePaise }
        : {}),
      startDate: feeStartMonth
        ? `${feeStartMonth}-01`
        : meta?.admissionDate || new Date().toISOString(),
      ...(feeStartMonth ? { feeStartMonth } : {}),
      discountPaise: 0,
      paidPaise: 0,
      pendingPaise: total,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }, [selectedEntry]);

  const breakdown = React.useMemo(
    () => (effectivePlan ? computeMonthlyDueBreakdown(effectivePlan) : null),
    [effectivePlan]
  );

  const [paymentMode, setPaymentMode] = React.useState<"months" | "custom">("months");
  const [selectedInstallmentIndices, setSelectedInstallmentIndices] = React.useState<
    number[]
  >([]);
  const [totalFeeRupees, setTotalFeeRupees] = React.useState("");
  const [customAmountRupees, setCustomAmountRupees] = React.useState("");
  const [discountRupees, setDiscountRupees] = React.useState("0");
  const [method, setMethod] = React.useState<FeePaymentMethod>("cash");
  const [paymentDate, setPaymentDate] = React.useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [studentDropdownOpen, setStudentDropdownOpen] = React.useState(false);
  const [showConfirmModal, setShowConfirmModal] = React.useState(false);
  const [accountId, setAccountId] = React.useState(
    () => accounts.find((a) => a.accountType === "cash")?.id ?? accounts[0]?.id ?? ""
  );
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [receipt, setReceipt] = React.useState<FeeReceiptRecord | null>(null);

  const unpaidInstallments = React.useMemo(
    () => (breakdown ? breakdown.installments.filter((i) => i.pendingPaise > 0) : []),
    [breakdown]
  );

  const selectedInstallments = unpaidInstallments.filter((i) =>
    selectedInstallmentIndices.includes(i.index)
  );

  const monthsSelectedPaise = selectedInstallments.reduce(
    (sum, i) => sum + i.pendingPaise,
    0
  );

  const effectiveAmountRupees =
    paymentMode === "months" && selectedInstallments.length > 0
      ? String(Math.round(monthsSelectedPaise / 100))
      : customAmountRupees;

  const effectiveFeePeriod =
    paymentMode === "months" && selectedInstallments.length > 0
      ? selectedInstallments.map((i) => i.label).join(", ")
      : "Installment";

  const currentOutstandingPaise =
    selectedEntry?.plan?.pendingPaise ?? selectedEntry?.studentMeta?.courseFeePaise ?? 0;
  const payingPaise = Math.max(0, Math.round((Number(effectiveAmountRupees) || 0) * 100));
  const discountPaise = Math.max(0, Math.round((Number(discountRupees) || 0) * 100));
  const remainingAfterPaise = Math.max(
    0,
    currentOutstandingPaise - payingPaise - discountPaise
  );

  const handleSelectStudent = (nextKey: string) => {
    setSelectedKey(nextKey);
    setSelectedInstallmentIndices([]);
    setCustomAmountRupees("");
    setDiscountRupees("0");
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntry) return;
    const amt = Number(effectiveAmountRupees);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError("Select at least one month or enter a valid collection amount.");
      return;
    }
    setError(null);
    setShowConfirmModal(true);
  };

  const executeCollection = async () => {
    if (!selectedEntry) return;
    const amt = Number(effectiveAmountRupees);
    if (!Number.isFinite(amt) || amt <= 0) return;

    setLoading(true);
    setError(null);
    setReceipt(null);
    try {
      const fallbackTotal =
        selectedEntry.studentMeta?.courseFeePaise &&
        selectedEntry.studentMeta.courseFeePaise > 0
          ? selectedEntry.studentMeta.courseFeePaise / 100
          : undefined;

      const res = await fetch("/api/institute/finance/collect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(selectedEntry.feePlanId
            ? { feePlanId: selectedEntry.feePlanId }
            : {
                studentId: selectedEntry.studentId,
                ...(totalFeeRupees.trim()
                  ? { totalFeeRupees: Number(totalFeeRupees) }
                  : fallbackTotal
                    ? { totalFeeRupees: fallbackTotal }
                    : {}),
              }),
          amountRupees: amt,
          discountRupees: 0,
          method,
          feePeriod: effectiveFeePeriod || "Installment",
          expectedFeeStartMonth: effectivePlan
            ? resolveFeeStartMonth(
                effectivePlan.feeStartMonth,
                effectivePlan.startDate,
                effectivePlan.createdAt
              ) || undefined
            : undefined,
          paymentDate,
          accountId: accountId || undefined,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { receipt: FeeReceiptRecord };
        error?: { code?: string; message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        if (json.error?.code === "FEE_SCHEDULE_CHANGED") {
          setShowConfirmModal(false);
          setSelectedInstallmentIndices([]);
          router.refresh();
        }
        setError(json.error?.message ?? "Failed to record fee collection.");
        return;
      }
      setShowConfirmModal(false);
      setReceipt(json.data.receipt);
      setSelectedInstallmentIndices([]);
      setCustomAmountRupees("");
      setTotalFeeRupees("");
      router.refresh();
    } catch {
      setError("Network error while recording fee collection.");
    } finally {
      setLoading(false);
    }
  };

  const buildWhatsAppUrl = (rec: FeeReceiptRecord) => {
    const rawPhone =
      (selectedEntry as { phone?: string; studentMeta?: { phone?: string } } | undefined)
        ?.studentMeta?.phone ||
      (selectedEntry as { phone?: string } | undefined)?.phone ||
      "";
    const digits = rawPhone.replace(/\D/g, "");
    const phoneWithCountry = digits.length === 10 ? `91${digits}` : digits;
    const paidRupees = (rec.amountPaise / 100).toFixed(2);
    const remainingRupees = (rec.remainingDuesPaise / 100).toFixed(2);
    const msg = [
      `*Fee Payment Receipt*`,
      `Student: ${rec.studentName} (${rec.studentCode})`,
      `Receipt No: ${rec.receiptNumber}`,
      `Period: ${rec.feePeriod || "Installment"}`,
      `Amount Paid: Rs. ${paidRupees}`,
      `Payment Method: ${rec.paymentMethod.toUpperCase()}`,
      `Remaining Balance: Rs. ${remainingRupees}`,
      `Date: ${rec.issuedAt ? rec.issuedAt.slice(0, 10) : new Date().toISOString().slice(0, 10)}`,
    ].join("\n");
    const base = phoneWithCountry
      ? `https://wa.me/${phoneWithCountry}`
      : `https://wa.me/`;
    return `${base}?text=${encodeURIComponent(msg)}`;
  };

  const collectionError = error ? (
    <div
      role="alert"
      className="bg-danger-soft text-danger flex items-start gap-2 rounded-lg border border-red-200 p-3 text-xs dark:border-red-800/70 dark:text-red-300"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{error}</span>
    </div>
  ) : null;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <Card className="lg:col-span-8">
        <CardHeader>
          <CardTitle>Collect Student Fee &amp; Issue Receipt</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!showConfirmModal && collectionError}

          {receipt ? (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Fee Collection Confirmed"
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
              onClick={() => setReceipt(null)}
            >
              <div
                className="border-border bg-background w-full max-w-sm rounded-2xl border p-6 text-center shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="bg-success-soft text-success mx-auto flex h-16 w-16 animate-bounce items-center justify-center rounded-full">
                  <CheckCircle2 className="h-9 w-9" aria-hidden="true" />
                </div>
                <h3 className="text-foreground mt-4 text-lg font-bold">Fee Collected!</h3>
                <p className="text-muted mt-1 text-xs">
                  Receipt{" "}
                  <span className="text-foreground font-mono font-semibold">
                    {receipt.receiptNumber}
                  </span>
                </p>
                <div className="border-border bg-surface mt-4 space-y-1.5 rounded-xl border p-3.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted">Student</span>
                    <span className="text-foreground font-semibold">
                      {receipt.studentName}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted">Period</span>
                    <span className="text-foreground font-medium">
                      {receipt.feePeriod}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted">Amount Paid</span>
                    <span className="text-success font-bold tabular-nums">
                      ₹{(receipt.amountPaise / 100).toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted">Remaining Dues</span>
                    <span className="text-foreground font-semibold tabular-nums">
                      ₹{(receipt.remainingDuesPaise / 100).toFixed(2)}
                    </span>
                  </div>
                </div>
                <div className="mt-5 flex flex-col gap-2">
                  <a
                    href={buildWhatsAppUrl(receipt)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex w-full items-center justify-center rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
                  >
                    Send on WhatsApp
                  </a>
                  <Button type="button" fullWidth onClick={() => setReceipt(null)}>
                    Done
                  </Button>
                </div>
              </div>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Unified Searchable Student Dropdown */}
            <div className="relative">
              <label className="text-foreground mb-1.5 block text-sm font-medium">
                Search &amp; Select Student
              </label>
              <div className="relative">
                <Search
                  className="text-muted pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  placeholder="Type student name, ID, or course..."
                  value={query}
                  onFocus={() => setStudentDropdownOpen(true)}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setStudentDropdownOpen(true);
                  }}
                  className="border-border bg-surface text-foreground placeholder:text-muted focus:border-primary h-10 w-full rounded-xl border pr-3 pl-9 text-sm focus:outline-none"
                />
              </div>

              {selectedEntry && (
                <p className="text-primary mt-1.5 text-xs font-semibold">
                  Selected: {selectedEntry.studentName} ({selectedEntry.studentCode}) —{" "}
                  {selectedEntry.courseName}
                </p>
              )}

              {studentDropdownOpen && (
                <div className="border-border bg-background absolute z-30 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border p-1 shadow-xl">
                  {filteredOptions.length === 0 ? (
                    <p className="text-muted px-3 py-2.5 text-xs">
                      No matching students found.
                    </p>
                  ) : (
                    filteredOptions.map((o) => {
                      const isSel = selectedEntry?.key === o.key;
                      return (
                        <button
                          key={o.key}
                          type="button"
                          onClick={() => {
                            handleSelectStudent(o.key);
                            setQuery(`${o.studentName} (${o.studentCode})`);
                            setStudentDropdownOpen(false);
                          }}
                          className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition ${
                            isSel
                              ? "bg-primary/10 text-primary font-semibold"
                              : "hover:bg-surface text-foreground"
                          }`}
                        >
                          <span className="truncate">
                            {o.studentName} ({o.studentCode}) — {o.courseName}
                          </span>
                          <span className="text-muted shrink-0 font-mono">
                            {o.plan
                              ? `Due ₹${(o.plan.pendingPaise / 100).toFixed(0)}`
                              : o.studentMeta?.courseFeePaise
                                ? `Fee ₹${(o.studentMeta.courseFeePaise / 100).toFixed(0)}`
                                : "New Plan"}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {!effectivePlan && selectedEntry ? (
              <div className="border-border bg-surface rounded-xl border p-3.5">
                <Input
                  label="Total Course Fee (₹) — creates student's fee plan automatically"
                  type="number"
                  min={1}
                  step="1"
                  placeholder="Leave blank to match collected amount"
                  value={totalFeeRupees}
                  onChange={(e) => setTotalFeeRupees(e.target.value)}
                />
              </div>
            ) : null}

            {/* Fee Period Mode Tabs */}
            {unpaidInstallments.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-foreground flex items-center gap-1.5 text-xs font-semibold">
                    <CalendarCheck className="text-primary h-4 w-4" aria-hidden="true" />
                    Fee Period Selection
                  </span>
                  <div className="flex gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setPaymentMode("months")}
                      className={`cursor-pointer rounded-lg px-2.5 py-1 font-semibold ${
                        paymentMode === "months"
                          ? "bg-primary text-white"
                          : "border-border bg-surface text-muted border"
                      }`}
                    >
                      Select Months ({selectedInstallments.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMode("custom")}
                      className={`cursor-pointer rounded-lg px-2.5 py-1 font-semibold ${
                        paymentMode === "custom"
                          ? "bg-primary text-white"
                          : "border-border bg-surface text-muted border"
                      }`}
                    >
                      Partial / Custom Amount
                    </button>
                  </div>
                </div>

                {paymentMode === "months" && (
                  <div className="border-border max-h-60 overflow-auto rounded-xl border">
                    <table className="w-full text-left text-xs">
                      <thead className="border-border bg-surface text-muted border-b">
                        <tr>
                          <th className="px-3 py-2">Select</th>
                          <th className="px-3 py-2">Period</th>
                          <th className="px-3 py-2">Pending</th>
                          <th className="px-3 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-border divide-y">
                        {(breakdown?.installments ?? []).map((inst) => {
                          const isPaid = inst.pendingPaise <= 0;
                          const checked = selectedInstallmentIndices.includes(inst.index);

                          return (
                            <tr
                              key={inst.index}
                              onClick={() => {
                                if (isPaid) return;
                                setSelectedInstallmentIndices((prev) =>
                                  prev.includes(inst.index)
                                    ? prev.filter((x) => x !== inst.index)
                                    : [...prev, inst.index]
                                );
                              }}
                              className={`transition-colors ${
                                isPaid
                                  ? "cursor-not-allowed opacity-55"
                                  : checked
                                    ? "bg-primary-soft/50 cursor-pointer"
                                    : "hover:bg-surface cursor-pointer"
                              }`}
                            >
                              <td className="px-3 py-2">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={isPaid}
                                  onChange={() => undefined}
                                />
                              </td>
                              <td className="px-3 py-2 font-medium">{inst.label}</td>
                              <td className="px-3 py-2 font-semibold tabular-nums">
                                ₹{(inst.pendingPaise / 100).toFixed(2)}
                              </td>
                              <td className="px-3 py-2">
                                <Badge
                                  variant={
                                    isPaid
                                      ? "success"
                                      : inst.status === "OVERDUE"
                                        ? "danger"
                                        : inst.status === "DUE" ||
                                            inst.status === "PARTIAL"
                                          ? "warning"
                                          : "outline"
                                  }
                                >
                                  {isPaid
                                    ? "PAID"
                                    : inst.status === "DUE"
                                      ? "Current Due"
                                      : inst.status}
                                </Badge>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label="Payment Date"
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                required
              />
              <Input
                label="Amount Collecting Now (₹)"
                type="number"
                min={1}
                step="1"
                required
                placeholder="e.g. 1500"
                value={effectiveAmountRupees}
                onChange={(e) => {
                  setPaymentMode("custom");
                  setCustomAmountRupees(e.target.value);
                }}
              />
              <Select
                label="Payment Method"
                value={method}
                onChange={(e) => {
                  const next = e.target.value as FeePaymentMethod;
                  setMethod(next);
                  const wantType = next === "cash" ? "cash" : "bank";
                  const match = accounts.find(
                    (a) => a.accountType === wantType && a.status === "active"
                  );
                  if (match) setAccountId(match.id);
                }}
                options={[
                  { label: "Cash", value: "cash" },
                  { label: "Bank", value: "bank_transfer" },
                  { label: "UPI", value: "upi" },
                ]}
              />
              <Select
                label="Deposit Account (Cash / Bank)"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                options={
                  accounts.length === 0
                    ? [{ label: "Default Cash/Bank Account", value: "" }]
                    : accounts
                        .filter((a) => a.status === "active")
                        .map((a) => ({
                          label: `${a.name} (${a.accountType.toUpperCase()})`,
                          value: a.id,
                        }))
                }
              />
            </div>

            <Button type="submit" loading={loading} fullWidth disabled={!selectedEntry}>
              Confirm Fee Collection &amp; Generate Receipt
            </Button>
          </form>

          {showConfirmModal && selectedEntry && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="fee-collect-confirm-title"
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
            >
              <div className="border-border bg-background max-h-full w-full max-w-md overflow-y-auto rounded-2xl border p-6 shadow-2xl">
                <h3
                  id="fee-collect-confirm-title"
                  className="text-foreground text-lg font-bold"
                >
                  Confirm Fee Collection
                </h3>
                <p className="text-muted mt-1 text-xs">
                  Please verify the fee details below before generating the receipt.
                </p>

                <div className="border-border bg-surface mt-4 space-y-2 rounded-xl border p-4 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted">Student</span>
                    <span className="font-semibold">
                      {selectedEntry.studentName} ({selectedEntry.studentCode})
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-muted shrink-0">Month / Period</span>
                    <span className="min-w-0 text-right font-medium">
                      {effectiveFeePeriod || "Installment"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted">Payment Date</span>
                    <span className="font-mono">{paymentDate}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted">Payment Method</span>
                    <span className="uppercase">{method}</span>
                  </div>
                  <div className="border-border flex justify-between border-t pt-2">
                    <span className="text-muted">Amount Collecting</span>
                    <span className="text-success text-base font-bold">
                      ₹{Number(effectiveAmountRupees || 0).toFixed(2)}
                    </span>
                  </div>
                </div>

                {collectionError && <div className="mt-4">{collectionError}</div>}

                <div className="mt-5 flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowConfirmModal(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    loading={loading}
                    onClick={() => void executeCollection()}
                  >
                    Confirm &amp; Collect Fee
                  </Button>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Live Collection Summary Sidebar */}
      <Card className="lg:col-span-4">
        <CardHeader>
          <CardTitle>Collection Summary</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          {selectedEntry ? (
            <div className="border-border bg-surface space-y-2 rounded-xl border p-4">
              <div className="flex justify-between">
                <span className="text-muted">Student</span>
                <span className="text-foreground font-semibold">
                  {selectedEntry.studentName}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Course</span>
                <span className="text-foreground">{selectedEntry.courseName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Selected Period</span>
                <span className="text-foreground max-w-[160px] truncate font-medium">
                  {effectiveFeePeriod || "—"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Collecting Now</span>
                <span className="text-success font-bold tabular-nums">
                  ₹{(payingPaise / 100).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Discount</span>
                <span className="text-foreground tabular-nums">
                  ₹{(discountPaise / 100).toFixed(2)}
                </span>
              </div>
              <div className="border-border flex justify-between border-t pt-2 font-bold">
                <span className="text-muted">Remaining Balance</span>
                <span className="text-danger tabular-nums">
                  ₹{(remainingAfterPaise / 100).toFixed(2)}
                </span>
              </div>
            </div>
          ) : null}
          <div className="text-muted space-y-1.5 leading-relaxed">
            <p>&bull; Automatically initializes a student fee plan from Course fees.</p>
            <p>&bull; Partial payments never mark a month fully paid.</p>
            <p>&bull; Issues an immutable sequential receipt &amp; updates ledgers.</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
