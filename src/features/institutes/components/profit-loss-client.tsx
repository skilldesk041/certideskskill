"use client";

import * as React from "react";
import {
  Calendar,
  Download,
  Printer,
  RotateCcw,
  Search,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ResponsiveFormModal } from "@/components/ui/responsive-form-modal";

export interface ProfitLossReportData {
  instituteName: string;
  startDate: string;
  endDate: string;
  postedFeePaymentsPaise: number;
  postedRefundsPaise: number;
  netFeeCollectionsPaise: number;
  otherIncomePaise: number;
  totalExpensesPaise: number;
  operationalSurplusPaise: number;
  feePayments: Array<{
    id: string;
    studentName: string;
    studentCode: string;
    receiptNumber: string;
    paymentDate: string;
    paymentMethod: string;
    originalAmountPaise: number;
    refundAmountPaise: number;
    netAmountPaise: number;
    status: string;
  }>;
  incomeRecords: Array<{
    id: string;
    date: string;
    categoryName: string;
    description: string;
    partyName: string;
    paymentMethod: string;
    accountName: string;
    amountPaise: number;
    status: string;
  }>;
  expenseRecords: Array<{
    id: string;
    date: string;
    categoryName: string;
    description: string;
    partyName: string;
    paymentMethod: string;
    accountName: string;
    amountPaise: number;
    status: string;
  }>;
  expenseCategories: Array<{
    categoryName: string;
    totalPaise: number;
    count: number;
    percentage: number;
  }>;
  incomeCategories: Array<{
    categoryName: string;
    totalPaise: number;
    count: number;
    percentage: number;
  }>;
  monthlyTrend: Array<{
    month: string;
    netFeeCollectionsPaise: number;
    otherIncomePaise: number;
    operatingExpensesPaise: number;
    surplusPaise: number;
  }>;
}

type DatePreset =
  | "today"
  | "this_week"
  | "this_month"
  | "last_month"
  | "last_3_months"
  | "last_6_months"
  | "this_fy"
  | "prev_fy"
  | "all_time"
  | "custom";

type DrilldownKind = "fees" | "income" | "expenses" | "surplus" | null;

function formatINR(paise: number): string {
  return `₹${(paise / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getKolkataToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function computePresetRange(preset: DatePreset): { start: string; end: string } {
  const today = getKolkataToday();
  const [y = 2026, m = 1, d = 1] = today.split("-").map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");

  if (preset === "today") return { start: today, end: today };
  if (preset === "this_week") {
    const dt = new Date(Date.UTC(y, m - 1, d));
    const day = dt.getUTCDay();
    const diff = day === 0 ? 6 : day - 1;
    dt.setUTCDate(dt.getUTCDate() - diff);
    return {
      start: `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`,
      end: today,
    };
  }
  if (preset === "this_month") {
    return { start: `${y}-${pad(m)}-01`, end: today };
  }
  if (preset === "last_month") {
    const prevM = m === 1 ? 12 : m - 1;
    const prevY = m === 1 ? y - 1 : y;
    const lastDay = new Date(Date.UTC(prevY, prevM, 0)).getUTCDate();
    return {
      start: `${prevY}-${pad(prevM)}-01`,
      end: `${prevY}-${pad(prevM)}-${pad(lastDay)}`,
    };
  }
  if (preset === "last_3_months") {
    const dt = new Date(Date.UTC(y, m - 3, 1));
    return {
      start: `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-01`,
      end: today,
    };
  }
  if (preset === "last_6_months") {
    const dt = new Date(Date.UTC(y, m - 6, 1));
    return {
      start: `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-01`,
      end: today,
    };
  }
  if (preset === "this_fy") {
    const fyStartYear = m >= 4 ? y : y - 1;
    return { start: `${fyStartYear}-04-01`, end: today };
  }
  if (preset === "prev_fy") {
    const fyStartYear = m >= 4 ? y - 1 : y - 2;
    return { start: `${fyStartYear}-04-01`, end: `${fyStartYear + 1}-03-31` };
  }
  return { start: "", end: "" };
}

function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows
    .map((r) => r.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(","))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ProfitLossClient({
  initialReport,
}: {
  initialReport: ProfitLossReportData;
}) {
  const [report, setReport] = React.useState<ProfitLossReportData>(initialReport);
  const [preset, setPreset] = React.useState<DatePreset>("all_time");
  const [customStart, setCustomStart] = React.useState("");
  const [customEnd, setCustomEnd] = React.useState("");
  const [loading, setLoading] = React.useState(false);

  // Drill-down modal state
  const [drilldown, setDrilldown] = React.useState<DrilldownKind>(null);
  const [modalSearch, setModalSearch] = React.useState("");
  const [modalCategory, setModalCategory] = React.useState("");
  const [modalPage, setModalPage] = React.useState(1);
  const pageSize = 15;

  const fetchReport = async (start: string, end: string) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (start) params.set("startDate", start);
      if (end) params.set("endDate", end);
      const res = await fetch(`/api/institute/accounts/profit-loss?${params.toString()}`);
      const json = (await res.json()) as {
        ok: boolean;
        data?: ProfitLossReportData;
      };
      if (res.ok && json.ok && json.data) {
        setReport(json.data);
      }
    } finally {
      setLoading(false);
    }
  };

  const handlePresetChange = (next: DatePreset) => {
    setPreset(next);
    if (next === "custom") return;
    const { start, end } = computePresetRange(next);
    setCustomStart(start);
    setCustomEnd(end);
    void fetchReport(start, end);
  };

  const handleApplyCustom = () => {
    setPreset("custom");
    void fetchReport(customStart, customEnd);
  };

  const handleReset = () => {
    setPreset("all_time");
    setCustomStart("");
    setCustomEnd("");
    void fetchReport("", "");
  };

  const openDrilldown = (kind: DrilldownKind, category = "") => {
    setDrilldown(kind);
    setModalSearch("");
    setModalCategory(category);
    setModalPage(1);
  };

  const periodLabel =
    report.startDate || report.endDate
      ? `${report.startDate || "Start"} to ${report.endDate || "Today"}`
      : "All Time";

  const handleExportSummaryCsv = () => {
    const rows: string[][] = [
      ["Institute", report.instituteName],
      ["Reporting Period", periodLabel],
      ["Generated At", new Date().toISOString()],
      [],
      ["Metric", "Amount (INR)"],
      ["Posted Fee Payments", (report.postedFeePaymentsPaise / 100).toFixed(2)],
      ["Less: Posted Refunds", (report.postedRefundsPaise / 100).toFixed(2)],
      ["Net Fee Collections", (report.netFeeCollectionsPaise / 100).toFixed(2)],
      ["Other Non-Fee Income", (report.otherIncomePaise / 100).toFixed(2)],
      ["Operating Expenses", (report.totalExpensesPaise / 100).toFixed(2)],
      [
        "Operational Surplus / Deficit",
        (report.operationalSurplusPaise / 100).toFixed(2),
      ],
      [],
      ["Expense Category", "Transactions", "Amount (INR)", "Share %"],
      ...report.expenseCategories.map((c) => [
        c.categoryName,
        String(c.count),
        (c.totalPaise / 100).toFixed(2),
        `${c.percentage}%`,
      ]),
      [],
      ["Non-Fee Income Category", "Records", "Amount (INR)", "Share %"],
      ...report.incomeCategories.map((c) => [
        c.categoryName,
        String(c.count),
        (c.totalPaise / 100).toFixed(2),
        `${c.percentage}%`,
      ]),
    ];
    downloadCsv(`profit-loss-summary-${periodLabel.replace(/\s+/g, "_")}.csv`, rows);
  };

  const handleExportMonthlyCsv = () => {
    const rows: string[][] = [
      [
        "Month",
        "Net Fee Collections",
        "Other Income",
        "Operating Expenses",
        "Surplus / Deficit",
      ],
      ...report.monthlyTrend.map((m) => [
        m.month,
        (m.netFeeCollectionsPaise / 100).toFixed(2),
        (m.otherIncomePaise / 100).toFixed(2),
        (m.operatingExpensesPaise / 100).toFixed(2),
        (m.surplusPaise / 100).toFixed(2),
      ]),
    ];
    downloadCsv(`profit-loss-monthly-${periodLabel.replace(/\s+/g, "_")}.csv`, rows);
  };

  const q = modalSearch.trim().toLowerCase();
  const filteredFeeRows = report.feePayments.filter(
    (r) =>
      !q ||
      r.studentName.toLowerCase().includes(q) ||
      r.studentCode.toLowerCase().includes(q) ||
      r.receiptNumber.toLowerCase().includes(q) ||
      r.id.toLowerCase().includes(q)
  );
  const filteredIncomeRows = report.incomeRecords.filter(
    (r) =>
      (!modalCategory || r.categoryName === modalCategory) &&
      (!q ||
        r.description.toLowerCase().includes(q) ||
        r.partyName.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        r.categoryName.toLowerCase().includes(q))
  );
  const filteredExpenseRows = report.expenseRecords.filter(
    (r) =>
      (!modalCategory || r.categoryName === modalCategory) &&
      (!q ||
        r.description.toLowerCase().includes(q) ||
        r.partyName.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        r.categoryName.toLowerCase().includes(q))
  );

  return (
    <div className="space-y-6">
      {/* Date Filter Bar */}
      <Card>
        <CardContent className="space-y-3 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-foreground flex items-center gap-2 text-xs font-semibold">
              <Calendar className="text-primary h-4 w-4" />
              <span>Reporting Period:</span>
              <Badge variant="outline">{periodLabel}</Badge>
              {loading && <span className="text-muted">Updating...</span>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleExportSummaryCsv}
              >
                <Download className="mr-1.5 h-3.5 w-3.5" />
                Export P&amp;L CSV
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleExportMonthlyCsv}
              >
                <Download className="mr-1.5 h-3.5 w-3.5" />
                Export Monthly CSV
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => window.print()}
              >
                <Printer className="mr-1.5 h-3.5 w-3.5" />
                Print / PDF
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["today", "Today"],
                ["this_week", "This Week"],
                ["this_month", "This Month"],
                ["last_month", "Last Month"],
                ["last_3_months", "Last 3 Months"],
                ["last_6_months", "Last 6 Months"],
                ["this_fy", "This Financial Year"],
                ["prev_fy", "Previous Financial Year"],
                ["all_time", "All Time"],
                ["custom", "Custom Range"],
              ] as Array<[DatePreset, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => handlePresetChange(key)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                  preset === key
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-surface text-muted hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {preset === "custom" && (
            <div className="flex flex-wrap items-end gap-2 pt-1">
              <div>
                <label className="text-muted mb-1 block text-xs">Start Date</label>
                <Input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                />
              </div>
              <div>
                <label className="text-muted mb-1 block text-xs">End Date</label>
                <Input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                />
              </div>
              <Button type="button" size="sm" onClick={handleApplyCustom}>
                Apply Filter
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={handleReset}>
                <RotateCcw className="mr-1 h-3.5 w-3.5" />
                Reset
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Accounting Basis Notice */}
      <div className="border-border bg-surface text-muted rounded-xl border p-4 text-xs">
        <strong>Accounting Basis Notice:</strong> This is an operational cash-basis
        financial summary derived from recorded student fee collections, refunds, non-fee
        income, and operating expenses (Asia/Kolkata). It excludes deleted/voided records
        and internal transfers.
      </div>

      {/* 4 Clickable KPI Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <Card
          className="hover:border-primary/60 cursor-pointer transition hover:shadow-sm"
          onClick={() => openDrilldown("fees")}
        >
          <CardHeader>
            <CardTitle className="text-muted text-xs">Net Fee Collections</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-foreground text-2xl font-bold tabular-nums">
              {formatINR(report.netFeeCollectionsPaise)}
            </p>
            <p className="text-muted mt-1 text-xs">
              Click to view {report.feePayments.length} payment(s)
            </p>
          </CardContent>
        </Card>

        <Card
          className="hover:border-primary/60 cursor-pointer transition hover:shadow-sm"
          onClick={() => openDrilldown("income")}
        >
          <CardHeader>
            <CardTitle className="text-muted text-xs">Other Non-Fee Income</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-foreground text-2xl font-bold tabular-nums">
              {formatINR(report.otherIncomePaise)}
            </p>
            <p className="text-muted mt-1 text-xs">
              Click to view {report.incomeRecords.length} record(s)
            </p>
          </CardContent>
        </Card>

        <Card
          className="hover:border-primary/60 cursor-pointer transition hover:shadow-sm"
          onClick={() => openDrilldown("expenses")}
        >
          <CardHeader>
            <CardTitle className="text-muted text-xs">Operating Expenses</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-danger text-2xl font-bold tabular-nums">
              {formatINR(report.totalExpensesPaise)}
            </p>
            <p className="text-muted mt-1 text-xs">
              Click to view {report.expenseRecords.length} expense(s)
            </p>
          </CardContent>
        </Card>

        <Card
          className="hover:border-primary/60 cursor-pointer transition hover:shadow-sm"
          onClick={() => openDrilldown("surplus")}
        >
          <CardHeader>
            <CardTitle className="text-muted text-xs">
              Operational Surplus / Deficit
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p
              className={`flex items-center gap-1.5 text-2xl font-bold tabular-nums ${
                report.operationalSurplusPaise > 0
                  ? "text-success"
                  : report.operationalSurplusPaise < 0
                    ? "text-danger"
                    : "text-foreground"
              }`}
            >
              {report.operationalSurplusPaise >= 0 ? (
                <TrendingUp className="h-5 w-5" />
              ) : (
                <TrendingDown className="h-5 w-5" />
              )}
              {formatINR(report.operationalSurplusPaise)}
            </p>
            <p className="text-muted mt-1 text-xs">Click for full reconciliation</p>
          </CardContent>
        </Card>
      </div>

      {/* Category Breakdowns */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Expense Category Breakdown</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {report.expenseCategories.length === 0 ? (
              <p className="text-muted text-sm">No posted expenses in this period.</p>
            ) : (
              report.expenseCategories.map((cat) => (
                <button
                  key={cat.categoryName}
                  type="button"
                  onClick={() => openDrilldown("expenses", cat.categoryName)}
                  className="border-border hover:bg-surface-muted/60 w-full rounded-lg border p-2.5 text-left transition"
                >
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span>
                      {cat.categoryName}{" "}
                      <span className="text-muted">({cat.count} tx)</span>
                    </span>
                    <span className="font-semibold tabular-nums">
                      {formatINR(cat.totalPaise)} ({cat.percentage}%)
                    </span>
                  </div>
                  <div className="bg-surface-muted mt-1.5 h-2 w-full overflow-hidden rounded-full">
                    <div
                      className="h-full rounded-full bg-red-500"
                      style={{ width: `${Math.min(100, cat.percentage)}%` }}
                    />
                  </div>
                </button>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Non-Fee Income Category Breakdown</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {report.incomeCategories.length === 0 ? (
              <p className="text-muted text-sm">No non-fee income in this period.</p>
            ) : (
              report.incomeCategories.map((cat) => (
                <button
                  key={cat.categoryName}
                  type="button"
                  onClick={() => openDrilldown("income", cat.categoryName)}
                  className="border-border hover:bg-surface-muted/60 w-full rounded-lg border p-2.5 text-left transition"
                >
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span>
                      {cat.categoryName}{" "}
                      <span className="text-muted">({cat.count} rec)</span>
                    </span>
                    <span className="font-semibold tabular-nums">
                      {formatINR(cat.totalPaise)} ({cat.percentage}%)
                    </span>
                  </div>
                  <div className="bg-surface-muted mt-1.5 h-2 w-full overflow-hidden rounded-full">
                    <div
                      className="h-full rounded-full bg-emerald-500"
                      style={{ width: `${Math.min(100, cat.percentage)}%` }}
                    />
                  </div>
                </button>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Month-wise Financial Analysis */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Month-wise Financial Analysis</CardTitle>
        </CardHeader>
        <CardContent>
          {report.monthlyTrend.length === 0 ? (
            <p className="text-muted text-sm">No monthly data in this period.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-border text-muted border-b uppercase">
                    <th className="py-2 pr-4">Month</th>
                    <th className="py-2 pr-4">Net Fee Collections</th>
                    <th className="py-2 pr-4">Other Income</th>
                    <th className="py-2 pr-4">Operating Expenses</th>
                    <th className="py-2 text-right">Surplus / Deficit</th>
                  </tr>
                </thead>
                <tbody className="divide-border/60 divide-y">
                  {report.monthlyTrend.map((m) => (
                    <tr key={m.month}>
                      <td className="py-2.5 pr-4 font-semibold">{m.month}</td>
                      <td className="py-2.5 pr-4 tabular-nums">
                        {formatINR(m.netFeeCollectionsPaise)}
                      </td>
                      <td className="py-2.5 pr-4 tabular-nums">
                        {formatINR(m.otherIncomePaise)}
                      </td>
                      <td className="text-danger py-2.5 pr-4 tabular-nums">
                        {formatINR(m.operatingExpensesPaise)}
                      </td>
                      <td
                        className={`py-2.5 text-right font-semibold tabular-nums ${
                          m.surplusPaise >= 0 ? "text-success" : "text-danger"
                        }`}
                      >
                        {formatINR(m.surplusPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* KPI Drill-down Modal */}
      <ResponsiveFormModal
        open={drilldown !== null}
        onClose={() => setDrilldown(null)}
        title={
          drilldown === "fees"
            ? "Net Fee Collections Breakdown"
            : drilldown === "income"
              ? `Other Non-Fee Income${modalCategory ? ` — ${modalCategory}` : ""}`
              : drilldown === "expenses"
                ? `Operating Expenses${modalCategory ? ` — ${modalCategory}` : ""}`
                : "Operational Surplus / Deficit Reconciliation"
        }
        subtitle={`Reporting Period: ${periodLabel}`}
        maxWidthClass="max-w-4xl"
      >
        {drilldown === "surplus" ? (
          <div className="space-y-4 text-sm">
            <div className="border-border bg-surface space-y-2 rounded-lg border p-4">
              <div className="flex justify-between">
                <span>Total Net Fee Collections</span>
                <span className="font-semibold tabular-nums">
                  {formatINR(report.netFeeCollectionsPaise)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>+ Other Non-Fee Income</span>
                <span className="font-semibold tabular-nums">
                  {formatINR(report.otherIncomePaise)}
                </span>
              </div>
              <div className="text-danger flex justify-between">
                <span>- Operating Expenses</span>
                <span className="font-semibold tabular-nums">
                  {formatINR(report.totalExpensesPaise)}
                </span>
              </div>
              <div className="border-border flex justify-between border-t pt-2 text-base font-bold">
                <span>
                  {report.operationalSurplusPaise >= 0
                    ? "Operational Surplus"
                    : "Operational Deficit"}
                </span>
                <span
                  className={
                    report.operationalSurplusPaise >= 0 ? "text-success" : "text-danger"
                  }
                >
                  {formatINR(report.operationalSurplusPaise)}
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="max-w-xs flex-1">
                <Input
                  placeholder="Search..."
                  leftAddon={<Search className="h-4 w-4" />}
                  value={modalSearch}
                  onChange={(e) => {
                    setModalSearch(e.target.value);
                    setModalPage(1);
                  }}
                />
              </div>
              {modalCategory && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setModalCategory("")}
                >
                  Clear Category ({modalCategory})
                </Button>
              )}
            </div>

            {drilldown === "fees" && (
              <>
                <div className="border-border bg-surface grid grid-cols-3 gap-2 rounded-lg border p-3 text-xs">
                  <div>
                    <span className="text-muted">Posted Payments:</span>{" "}
                    <strong>{formatINR(report.postedFeePaymentsPaise)}</strong>
                  </div>
                  <div>
                    <span className="text-muted">Less Refunds:</span>{" "}
                    <strong className="text-danger">
                      {formatINR(report.postedRefundsPaise)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted">Net Collections:</span>{" "}
                    <strong className="text-success">
                      {formatINR(report.netFeeCollectionsPaise)}
                    </strong>
                  </div>
                </div>
                <div className="border-border max-h-80 overflow-auto rounded-lg border">
                  <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                    <thead className="bg-surface/80 border-border text-muted sticky top-0 border-b uppercase">
                      <tr>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Student</th>
                        <th className="px-3 py-2">Receipt / Tx</th>
                        <th className="px-3 py-2">Method</th>
                        <th className="px-3 py-2 text-right">Net Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-border/60 divide-y">
                      {filteredFeeRows
                        .slice((modalPage - 1) * pageSize, modalPage * pageSize)
                        .map((r) => (
                          <tr key={r.id}>
                            <td className="px-3 py-2">{r.paymentDate}</td>
                            <td className="px-3 py-2">
                              <div className="font-medium">{r.studentName}</div>
                              <div className="text-muted">{r.studentCode}</div>
                            </td>
                            <td className="px-3 py-2">
                              <div>{r.receiptNumber}</div>
                              <div className="text-muted">{r.id}</div>
                            </td>
                            <td className="px-3 py-2 uppercase">{r.paymentMethod}</td>
                            <td className="px-3 py-2 text-right font-semibold tabular-nums">
                              {formatINR(r.netAmountPaise)}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {(drilldown === "income" || drilldown === "expenses") && (
              <div className="border-border max-h-80 overflow-auto rounded-lg border">
                <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                  <thead className="bg-surface/80 border-border text-muted sticky top-0 border-b uppercase">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2">Description / Party</th>
                      <th className="px-3 py-2">Method</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-border/60 divide-y">
                    {(drilldown === "income" ? filteredIncomeRows : filteredExpenseRows)
                      .slice((modalPage - 1) * pageSize, modalPage * pageSize)
                      .map((r) => (
                        <tr key={r.id}>
                          <td className="px-3 py-2">{r.date}</td>
                          <td className="px-3 py-2 font-medium">{r.categoryName}</td>
                          <td className="px-3 py-2">
                            <div>{r.description}</div>
                            <div className="text-muted">{r.partyName}</div>
                          </td>
                          <td className="px-3 py-2 uppercase">{r.paymentMethod}</td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">
                            {formatINR(r.amountPaise)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </ResponsiveFormModal>
    </div>
  );
}
