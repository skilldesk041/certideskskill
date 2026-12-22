"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, MessageCircle, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDeleteModal } from "@/components/ui/confirm-delete-modal";
import { SearchWithCategory } from "@/components/ui/search-with-category";
import type { FeePaymentRecord, StudentFeePlanRecord } from "@/types/academic";

export function FeeTransactionsClient({
  initialPayments,
  plans = [],
  studentPhones = {},
  instituteName = "",
}: {
  initialPayments: FeePaymentRecord[];
  plans?: StudentFeePlanRecord[];
  studentPhones?: Record<string, string>;
  instituteName?: string;
}) {
  const router = useRouter();
  const [payments, setPayments] = React.useState(initialPayments);
  const [search, setSearch] = React.useState("");
  const [methodFilter, setMethodFilter] = React.useState("all");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");
  const [page, setPage] = React.useState(1);
  const pageSize = 15;

  const planById = React.useMemo(() => {
    const map = new Map<string, StudentFeePlanRecord>();
    for (const plan of plans) map.set(plan.id, plan);
    return map;
  }, [plans]);

  const filteredPayments = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      const plan = planById.get(p.feePlanId);
      const st = p.status ?? "posted";
      if (methodFilter !== "all" && p.paymentMode !== methodFilter) return false;
      if (statusFilter !== "all" && st !== statusFilter) return false;
      const pDate = (p.paidAt || p.createdAt || "").slice(0, 10);
      if (dateFrom && pDate < dateFrom) return false;
      if (dateTo && pDate > dateTo) return false;
      if (!q) return true;
      return (
        p.id.toLowerCase().includes(q) ||
        p.studentName.toLowerCase().includes(q) ||
        p.studentId.toLowerCase().includes(q) ||
        (plan?.studentCode ?? "").toLowerCase().includes(q) ||
        (plan?.courseName ?? "").toLowerCase().includes(q) ||
        (p.receiptNo ?? "").toLowerCase().includes(q)
      );
    });
  }, [payments, planById, search, methodFilter, statusFilter, dateFrom, dateTo]);

  const totalPages = Math.max(1, Math.ceil(filteredPayments.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedPayments = filteredPayments.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize
  );
  const [deleteTarget, setDeleteTarget] = React.useState<FeePaymentRecord | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);

  const handleDeleteTransaction = async (reason: string) => {
    if (!deleteTarget) return;
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/institute/finance/reverse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentId: deleteTarget.id, reason }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { reversalRef: string; receiptNumber: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setError(json.error?.message ?? "Failed to reverse fee transaction.");
        return;
      }
      setPayments((prev) =>
        prev.map((p) =>
          p.id === deleteTarget.id
            ? {
                ...p,
                status: "reversed",
                reversalRef: json.data?.reversalRef ?? "REV",
              }
            : p
        )
      );
      setMessage(
        `Transaction ${deleteTarget.id} reversed (${json.data?.reversalRef ?? ""}). Student balance, receipt ${json.data?.receiptNumber ?? ""}, and account ledger updated.`
      );
      setDeleteTarget(null);
      router.refresh();
    } catch {
      setError("Network error while reversing fee transaction.");
    } finally {
      setLoading(false);
    }
  };

  const buildWhatsAppUrl = (p: FeePaymentRecord, plan?: StudentFeePlanRecord) => {
    const rawPhone = studentPhones[p.studentId] ?? "";
    const digits = rawPhone.replace(/\D/g, "");
    const phoneWithCountry = digits.length === 10 ? `91${digits}` : digits;
    const isReversed = p.status === "reversed";
    const lines = [
      instituteName ? `*${instituteName} — Fee Transaction*` : "*Fee Transaction Detail*",
      `Student: ${p.studentName}${plan?.studentCode ? ` (${plan.studentCode})` : ""}`,
      ...(plan?.courseName ? [`Course: ${plan.courseName}`] : []),
      `Transaction ID: ${p.id}`,
      ...(p.receiptNo ? [`Receipt No: ${p.receiptNo}`] : []),
      ...(p.note ? [`Period / Ref: ${p.note}`] : []),
      `Amount: Rs. ${(p.amountPaise / 100).toFixed(2)}`,
      `Payment Method: ${p.paymentMode.toUpperCase()}`,
      `Status: ${isReversed ? `Reversed${p.reversalRef ? ` (${p.reversalRef})` : ""}` : "Posted"}`,
      ...(plan ? [`Remaining Balance: Rs. ${(plan.pendingPaise / 100).toFixed(2)}`] : []),
      `Date: ${(p.paidAt || p.createdAt).slice(0, 10)}`,
    ];
    const base = phoneWithCountry
      ? `https://wa.me/${phoneWithCountry}`
      : "https://wa.me/";
    return `${base}?text=${encodeURIComponent(lines.join("\n"))}`;
  };

  return (
    <div className="space-y-4">
      {error && (
        <div
          role="alert"
          className="bg-danger-soft text-danger flex items-start gap-2 rounded-lg border border-red-200 p-3 text-xs dark:border-red-800/60"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {message && (
        <div className="bg-success-soft text-success flex items-start gap-2 rounded-lg border border-emerald-200 p-3 text-xs dark:border-emerald-800/60">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{message}</span>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Fee Transactions ({payments.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="lg:col-span-2">
              <SearchWithCategory
                value={search}
                onChange={(val) => {
                  setSearch(val);
                  setPage(1);
                }}
                category={methodFilter}
                onCategoryChange={(val) => {
                  setMethodFilter(val);
                  setPage(1);
                }}
                categories={[
                  { label: "All Methods", value: "all" },
                  { label: "Cash", value: "cash" },
                  { label: "UPI", value: "upi" },
                  { label: "Bank Transfer", value: "bank_transfer" },
                  { label: "Card", value: "card" },
                ]}
                placeholder="Search student name, ID, code, course, or TXN ID..."
                showEmptyHint={filteredPayments.length === 0}
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by status"
              className="border-border bg-surface text-foreground focus:border-primary rounded-lg border px-3 py-2 text-xs focus:outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="posted">Posted</option>
              <option value="reversed">Reversed</option>
            </select>
            <div className="flex gap-2">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
                aria-label="From date"
                className="border-border bg-surface text-foreground w-full rounded-lg border px-2 py-2 text-xs focus:outline-none"
              />
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
                aria-label="To date"
                className="border-border bg-surface text-foreground w-full rounded-lg border px-2 py-2 text-xs focus:outline-none"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-border bg-surface text-muted border-b">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Transaction ID</th>
                  <th className="px-3 py-2.5 font-semibold">Student</th>
                  <th className="px-3 py-2.5 font-semibold">Method</th>
                  <th className="px-3 py-2.5 font-semibold">Amount</th>
                  <th className="px-3 py-2.5 font-semibold">Receipt / Ref</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 font-semibold">Date</th>
                  <th className="px-3 py-2.5 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {pagedPayments.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-muted px-3 py-6 text-center">
                      No matching fee transactions found.
                    </td>
                  </tr>
                ) : (
                  pagedPayments.map((p) => {
                    const isReversed = p.status === "reversed";
                    const plan = planById.get(p.feePlanId);
                    return (
                      <tr key={p.id}>
                        <td className="px-3 py-2.5 font-mono">{p.id}</td>
                        <td className="px-3 py-2.5">
                          <p className="font-medium">{p.studentName}</p>
                          {(plan?.studentCode || plan?.courseName) && (
                            <p className="text-muted text-[11px]">
                              {plan?.studentCode}
                              {plan?.courseName ? ` · ${plan.courseName}` : ""}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge variant="outline">{p.paymentMode.toUpperCase()}</Badge>
                        </td>
                        <td
                          className={`px-3 py-2.5 font-semibold tabular-nums ${
                            isReversed ? "text-muted line-through" : "text-success"
                          }`}
                        >
                          ₹{(p.amountPaise / 100).toFixed(2)}
                        </td>
                        <td className="text-muted px-3 py-2.5">
                          {p.receiptNo || p.note || "—"}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge variant={isReversed ? "danger" : "success"}>
                            {isReversed ? `Reversed (${p.reversalRef ?? ""})` : "Posted"}
                          </Badge>
                        </td>
                        <td className="text-muted px-3 py-2.5">
                          {p.createdAt.slice(0, 10)}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1">
                            <a
                              href={buildWhatsAppUrl(p, plan)}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Send transaction details on WhatsApp"
                              aria-label={`Send ${p.id} details on WhatsApp`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-emerald-600 transition-colors hover:bg-emerald-500/15 dark:text-emerald-400"
                            >
                              <MessageCircle className="h-4 w-4" aria-hidden="true" />
                            </a>
                            {!isReversed && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Delete / Reverse ${p.id}`}
                                onClick={() => setDeleteTarget(p)}
                              >
                                <Trash2
                                  className="text-danger h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                              </Button>
                            )}
                          </div>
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

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={(reason) => handleDeleteTransaction(reason)}
        title="Delete / Reverse Fee Transaction"
        recordLabel={
          deleteTarget
            ? `${deleteTarget.id} · ${deleteTarget.studentName} (₹${(deleteTarget.amountPaise / 100).toFixed(2)})`
            : ""
        }
        affectedSummary="Reverses this fee transaction, cancels the linked receipt, restores the student's outstanding balance, reverses the linked Cash/Bank account balance, and records an immutable audit log."
        confirmLabel="Confirm Delete & Reverse"
        loading={loading}
      />
    </div>
  );
}
