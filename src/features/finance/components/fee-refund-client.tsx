"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Search, UserCheck, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { FeePaymentRecord } from "@/types/academic";
import type { FeePaymentMethod, FeeRefundRecord } from "@/types/finance";

interface StudentSuggestion {
  id: string;
  fullName: string;
  studentCode: string;
  courseName?: string;
  mobile?: string;
  phone?: string;
}

export function FeeRefundClient({
  payments,
  refunds,
}: {
  payments: FeePaymentRecord[];
  refunds: FeeRefundRecord[];
}) {
  const router = useRouter();

  // Student search & autocomplete state
  const [searchQuery, setSearchQuery] = React.useState("");
  const [suggestions, setSuggestions] = React.useState<StudentSuggestion[]>([]);
  const [searchingStudents, setSearchingStudents] = React.useState(false);
  const [showSuggestions, setShowSuggestions] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(-1);
  const [selectedStudent, setSelectedStudent] = React.useState<StudentSuggestion | null>(
    null
  );
  const searchContainerRef = React.useRef<HTMLDivElement>(null);

  // Payment list & selection state
  const [studentPayments, setStudentPayments] = React.useState<FeePaymentRecord[]>([]);
  const [loadingPayments, setLoadingPayments] = React.useState(false);
  const [paymentId, setPaymentId] = React.useState(payments[0]?.id ?? "");

  const availablePayments = selectedStudent ? studentPayments : payments;

  // Refund form state
  const [amountRupees, setAmountRupees] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [method, setMethod] = React.useState<FeePaymentMethod>("cash");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);

  // Close suggestions dropdown on outside click
  React.useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setShowSuggestions(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Debounced student search
  React.useEffect(() => {
    const q = searchQuery.trim();
    if (!q || selectedStudent) {
      return;
    }

    const timer = window.setTimeout(async () => {
      setSearchingStudents(true);
      try {
        const res = await fetch(
          `/api/institute/students?search=${encodeURIComponent(q)}`
        );
        const json = (await res.json()) as {
          ok?: boolean;
          data?: { students?: StudentSuggestion[] };
        };
        if (res.ok && json.data?.students) {
          setSuggestions(json.data.students);
          setShowSuggestions(true);
          setActiveIndex(-1);
        }
      } catch {
        // Ignore transient search errors
      } finally {
        setSearchingStudents(false);
      }
    }, 250);

    return () => window.clearTimeout(timer);
  }, [searchQuery, selectedStudent]);

  async function handleSelectStudent(student: StudentSuggestion) {
    setSelectedStudent(student);
    setSearchQuery(`${student.fullName} (${student.studentCode})`);
    setShowSuggestions(false);
    setSuggestions([]);
    setError(null);
    setLoadingPayments(true);

    try {
      const res = await fetch(
        `/api/institute/finance/refund?studentId=${encodeURIComponent(student.id)}`
      );
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { payments?: FeePaymentRecord[] };
        error?: { message?: string };
      };
      if (res.ok && json.data?.payments) {
        setStudentPayments(json.data.payments);
        setPaymentId(json.data.payments[0]?.id ?? "");
      } else {
        setStudentPayments([]);
        setPaymentId("");
        setError(json.error?.message ?? "Failed to fetch student payments.");
      }
    } catch {
      setStudentPayments([]);
      setPaymentId("");
      setError("Network error while fetching student payments.");
    } finally {
      setLoadingPayments(false);
    }
  }

  function handleClearStudent() {
    setSelectedStudent(null);
    setSearchQuery("");
    setSuggestions([]);
    setShowSuggestions(false);
    setStudentPayments([]);
    setPaymentId(payments[0]?.id ?? "");
    setError(null);
  }

  function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!showSuggestions || suggestions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === "Enter" && activeIndex >= 0) {
      e.preventDefault();
      const chosen = suggestions[activeIndex];
      if (chosen) void handleSelectStudent(chosen);
    } else if (e.key === "Escape") {
      setShowSuggestions(false);
    }
  }

  const selectedPayment = availablePayments.find((p) => p.id === paymentId) ?? null;
  const maxRefundRupees = selectedPayment ? selectedPayment.amountPaise / 100 : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentId || !selectedPayment) {
      setError("Please select an original payment transaction.");
      return;
    }
    const numericAmount = Number(amountRupees);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError("Please enter a valid refund amount.");
      return;
    }
    if (numericAmount > maxRefundRupees) {
      setError(
        `Refund amount (₹${numericAmount.toFixed(2)}) cannot exceed original paid amount (₹${maxRefundRupees.toFixed(2)}).`
      );
      return;
    }

    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/institute/finance/refund", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentId,
          amountRupees: numericAmount,
          reason,
          method,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: { message?: string } };
      if (!res.ok || !json.ok) {
        setError(json.error?.message ?? "Refund failed.");
        return;
      }
      setAmountRupees("");
      setReason("");
      setMessage("Refund recorded atomically and student balance updated.");
      router.refresh();
    } catch {
      setError("Network error while processing refund.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <Card className="lg:col-span-5">
        <CardHeader>
          <CardTitle>Issue Fee Refund (Audited)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? (
            <div
              role="alert"
              className="bg-danger-soft text-danger flex items-start gap-2 rounded-lg border border-red-200 p-3 text-xs"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}
          {message ? (
            <div className="bg-success-soft text-success flex items-start gap-2 rounded-lg border border-emerald-200 p-3 text-xs">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{message}</span>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Student Search Autocomplete */}
            <div ref={searchContainerRef} className="relative space-y-1.5">
              <label className="text-foreground block text-xs font-medium">
                Search Student (Name, Code, or Mobile)
              </label>
              <div className="relative">
                <Search
                  className="text-muted pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSearchQuery(val);
                    if (selectedStudent) setSelectedStudent(null);
                    if (!val.trim()) {
                      setSuggestions([]);
                      setShowSuggestions(false);
                    }
                  }}
                  onKeyDown={handleSearchKeyDown}
                  onFocus={() => {
                    if (suggestions.length > 0 && !selectedStudent) {
                      setShowSuggestions(true);
                    }
                  }}
                  placeholder="Type student name, code, or mobile..."
                  className="border-border bg-surface text-foreground placeholder:text-muted focus:border-primary w-full rounded-lg border py-2 pr-8 pl-8 text-xs focus:outline-none"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-controls="refund-student-listbox"
                  aria-expanded={showSuggestions}
                />
                {(searchQuery || selectedStudent) && (
                  <button
                    type="button"
                    onClick={handleClearStudent}
                    aria-label="Clear selected student"
                    className="text-muted hover:text-foreground absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {searchingStudents ? (
                <p className="text-muted text-[11px]">Searching students...</p>
              ) : null}

              {showSuggestions && suggestions.length > 0 ? (
                <ul
                  id="refund-student-listbox"
                  role="listbox"
                  className="border-border bg-card absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border shadow-lg"
                >
                  {suggestions.map((s, idx) => (
                    <li
                      key={s.id}
                      role="option"
                      aria-selected={idx === activeIndex}
                      onClick={() => void handleSelectStudent(s)}
                      className={`cursor-pointer px-3 py-2 text-xs transition-colors ${
                        idx === activeIndex
                          ? "bg-primary/10 text-foreground"
                          : "hover:bg-surface text-foreground"
                      }`}
                    >
                      <p className="font-semibold">{s.fullName}</p>
                      <p className="text-muted text-[11px]">
                        {s.studentCode}
                        {s.courseName ? ` · ${s.courseName}` : ""}
                        {s.mobile || s.phone ? ` · ${s.mobile ?? s.phone}` : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : showSuggestions && !searchingStudents && searchQuery.trim() ? (
                <div className="border-border bg-card text-muted absolute z-30 mt-1 w-full rounded-lg border px-3 py-2 text-xs shadow-lg">
                  No matching students found.
                </div>
              ) : null}

              {selectedStudent ? (
                <div className="border-primary/20 bg-primary/5 text-foreground flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-[11px]">
                  <UserCheck
                    className="text-primary h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    Showing payments for <strong>{selectedStudent.fullName}</strong> (
                    {selectedStudent.studentCode})
                  </span>
                </div>
              ) : null}
            </div>

            {/* Original Payment Dropdown */}
            {loadingPayments ? (
              <p className="text-muted text-xs">Loading student fee payments...</p>
            ) : selectedStudent && availablePayments.length === 0 ? (
              <div className="border-border bg-surface/60 text-muted rounded-lg border p-3 text-xs">
                No fee payment transactions found for{" "}
                <strong className="text-foreground">{selectedStudent.fullName}</strong>.
              </div>
            ) : (
              <Select
                label="Original Payment"
                value={paymentId}
                onChange={(e) => setPaymentId(e.target.value)}
                options={
                  availablePayments.length === 0
                    ? [{ label: "No fee payments available", value: "" }]
                    : availablePayments.map((p) => ({
                        label: `${p.id} — ₹${(p.amountPaise / 100).toFixed(2)} (${p.createdAt.slice(0, 10)})`,
                        value: p.id,
                      }))
                }
              />
            )}

            {/* Original Payment Verification Box */}
            {selectedPayment ? (
              <div className="border-border bg-surface/60 grid grid-cols-2 gap-2 rounded-lg border p-3 text-[11px]">
                <div>
                  <span className="text-muted block">Transaction ID</span>
                  <span className="text-foreground font-semibold">
                    {selectedPayment.id}
                  </span>
                </div>
                <div>
                  <span className="text-muted block">Paid Amount</span>
                  <span className="text-foreground font-semibold">
                    ₹{(selectedPayment.amountPaise / 100).toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-muted block">Payment Date</span>
                  <span className="text-foreground font-semibold">
                    {selectedPayment.createdAt.slice(0, 10)}
                  </span>
                </div>
                <div>
                  <span className="text-muted block">Method</span>
                  <span className="text-foreground font-semibold uppercase">
                    {selectedPayment.paymentMode}
                  </span>
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Refund Amount (₹)"
                type="number"
                min={1}
                max={maxRefundRupees > 0 ? maxRefundRupees : undefined}
                step="0.01"
                required
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
              />
              <Select
                label="Refund Method"
                value={method}
                onChange={(e) => setMethod(e.target.value as FeePaymentMethod)}
                options={[
                  { label: "Cash", value: "cash" },
                  { label: "UPI", value: "upi" },
                  { label: "Bank Transfer", value: "bank_transfer" },
                ]}
              />
            </div>
            <Input
              label="Refund Reason"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Course withdrawal within 7 days"
            />
            <Button
              type="submit"
              className="w-full"
              disabled={loading || !paymentId || availablePayments.length === 0}
            >
              {loading ? "Processing Refund..." : "Record Fee Refund"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="lg:col-span-7">
        <CardHeader>
          <CardTitle>Refund History ({refunds.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {refunds.length === 0 ? (
            <p className="text-muted py-6 text-center text-xs">
              No fee refunds recorded.
            </p>
          ) : (
            <div className="divide-border divide-y text-xs">
              {refunds.map((refund) => (
                <div key={refund.id} className="flex items-center justify-between py-3">
                  <div>
                    <p className="text-foreground font-semibold">
                      {refund.id} · {refund.originalPaymentId}
                    </p>
                    <p className="text-muted">
                      {refund.reason} · {refund.paymentMethod.toUpperCase()}
                    </p>
                  </div>
                  <span className="text-danger font-bold">
                    -₹{(refund.amountPaise / 100).toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
