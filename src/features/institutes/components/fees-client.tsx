"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Printer } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  FeePaymentRecord,
  StudentFeePlanRecord,
  StudentUpiPaymentClaimRecord,
} from "@/types/academic";
import type { StudentRecord } from "@/types/domain";

export interface InstituteUpiSettings {
  upiId: string;
  upiDisplayName: string;
  whatsappNumber: string;
  configured: boolean;
}

export function FeesClient({
  students,
  initialPlans,
  initialPayments,
  initialUpiSettings,
  initialUpiClaims,
  canWrite,
}: {
  students: StudentRecord[];
  initialPlans: StudentFeePlanRecord[];
  initialPayments: FeePaymentRecord[];
  initialUpiSettings?: InstituteUpiSettings | undefined;
  initialUpiClaims?: StudentUpiPaymentClaimRecord[] | undefined;
  canWrite: boolean;
}) {
  const [plans, setPlans] = React.useState(initialPlans);
  const [payments, setPayments] = React.useState(initialPayments);
  const [upiClaims, setUpiClaims] = React.useState<StudentUpiPaymentClaimRecord[]>(
    initialUpiClaims ?? []
  );

  const [upiId, setUpiId] = React.useState(initialUpiSettings?.upiId ?? "");
  const [upiDisplayName, setUpiDisplayName] = React.useState(
    initialUpiSettings?.upiDisplayName ?? ""
  );
  const [whatsappNumber, setWhatsappNumber] = React.useState(
    initialUpiSettings?.whatsappNumber ?? ""
  );
  const [upiConfigured, setUpiConfigured] = React.useState(
    Boolean(initialUpiSettings?.configured)
  );
  const [savingUpi, setSavingUpi] = React.useState(false);
  const [reviewingClaimId, setReviewingClaimId] = React.useState<string | null>(null);

  const [studentId, setStudentId] = React.useState(students[0]?.id ?? "");
  const [totalFeeRupees, setTotalFeeRupees] = React.useState("12000");
  const [discountRupees, setDiscountRupees] = React.useState("0");

  const [selectedPlanId, setSelectedPlanId] = React.useState(initialPlans[0]?.id ?? "");
  const [amountRupees, setAmountRupees] = React.useState("3000");
  const [paymentMode, setPaymentMode] = React.useState<
    "cash" | "upi" | "bank_transfer" | "card"
  >("upi");
  const [note, setNote] = React.useState("");

  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/institute/fees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_plan",
          studentId,
          totalFeeRupees: Number(totalFeeRupees),
          discountRupees: Number(discountRupees),
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { plan: StudentFeePlanRecord };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Failed to create fee plan.");
        return;
      }
      setPlans((prev) => [json.data!.plan, ...prev]);
      setSelectedPlanId(json.data.plan.id);
      setMessage("Student fee plan created.");
    } finally {
      setLoading(false);
    }
  };

  const handleCollect = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/institute/fees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "collect_payment",
          feePlanId: selectedPlanId,
          amountRupees: Number(amountRupees),
          paymentMode,
          note,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { plan: StudentFeePlanRecord; payment: FeePaymentRecord };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Failed to collect fee.");
        return;
      }
      setPlans((prev) =>
        prev.map((p) => (p.id === json.data!.plan.id ? json.data!.plan : p))
      );
      setPayments((prev) => [json.data!.payment, ...prev]);
      setNote("");
      setMessage(`Payment collected. Receipt: ${json.data.payment.receiptNo}`);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveUpiSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingUpi(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/institute/finance/upi-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          upiId,
          upiDisplayName,
          whatsappNumber,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { settings: InstituteUpiSettings };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Failed to save UPI settings.");
        return;
      }
      setUpiId(json.data.settings.upiId);
      setUpiDisplayName(json.data.settings.upiDisplayName);
      setWhatsappNumber(json.data.settings.whatsappNumber);
      setUpiConfigured(json.data.settings.configured);
      setMessage("Institute UPI Payment Settings saved successfully.");
    } finally {
      setSavingUpi(false);
    }
  };

  const handleReviewUpiClaim = async (claimId: string, action: "approve" | "reject") => {
    let rejectionReason: string | undefined;
    if (action === "reject") {
      const reason = window.prompt(
        "Reason for rejecting this UPI payment claim (shown to student):",
        "Transaction ID not found in bank statement"
      );
      if (reason === null) return;
      rejectionReason = reason;
    }
    setReviewingClaimId(claimId);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/institute/finance/upi-claims", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ claimId, action, rejectionReason }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { claim: StudentUpiPaymentClaimRecord; plan?: StudentFeePlanRecord };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Failed to process UPI claim.");
        return;
      }
      setUpiClaims((prev) => prev.map((c) => (c.id === claimId ? json.data!.claim : c)));
      if (json.data.plan) {
        setPlans((prev) =>
          prev.map((p) => (p.id === json.data!.plan!.id ? json.data!.plan! : p))
        );
      }
      setMessage(
        action === "approve"
          ? `Approved UPI payment (UTR: ${json.data.claim.utrNumber}). Student dues updated.`
          : `Rejected UPI claim (UTR: ${json.data.claim.utrNumber}).`
      );
    } finally {
      setReviewingClaimId(null);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div
          role="alert"
          className="bg-danger-soft text-danger flex items-start gap-2 rounded-lg border border-red-200 p-3 text-sm"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {message && (
        <div className="bg-success-soft text-success flex items-start gap-2 rounded-lg border border-emerald-200 p-3 text-sm">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{message}</span>
        </div>
      )}

      {canWrite && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Create Student Fee Plan</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreatePlan} className="space-y-3.5">
                <Select
                  label="Student"
                  value={studentId}
                  onChange={(e) => setStudentId(e.target.value)}
                  options={
                    students.length > 0
                      ? students.map((s) => ({
                          label: `${s.fullName} (${s.studentCode})`,
                          value: s.id,
                        }))
                      : [{ label: "No students admitted", value: "" }]
                  }
                  required
                />
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="Total Course Fee (₹)"
                    type="number"
                    min="0"
                    value={totalFeeRupees}
                    onChange={(e) => setTotalFeeRupees(e.target.value)}
                    required
                  />
                  <Input
                    label="Discount (₹)"
                    type="number"
                    min="0"
                    value={discountRupees}
                    onChange={(e) => setDiscountRupees(e.target.value)}
                  />
                </div>
                <Button
                  type="submit"
                  fullWidth
                  loading={loading}
                  disabled={students.length === 0}
                >
                  Create Fee Plan
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Collect Student Fee</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCollect} className="space-y-3.5">
                <Select
                  label="Student Fee Plan"
                  value={selectedPlanId}
                  onChange={(e) => setSelectedPlanId(e.target.value)}
                  options={
                    plans.filter((p) => p.pendingPaise > 0).length > 0
                      ? plans
                          .filter((p) => p.pendingPaise > 0)
                          .map((p) => ({
                            label: `${p.studentName} — Due ₹${(p.pendingPaise / 100).toFixed(2)}`,
                            value: p.id,
                          }))
                      : [{ label: "No pending fee plans", value: "" }]
                  }
                  required
                />
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="Amount (₹)"
                    type="number"
                    min="1"
                    value={amountRupees}
                    onChange={(e) => setAmountRupees(e.target.value)}
                    required
                  />
                  <Select
                    label="Payment Mode"
                    value={paymentMode}
                    onChange={(e) =>
                      setPaymentMode(
                        e.target.value as "cash" | "upi" | "bank_transfer" | "card"
                      )
                    }
                    options={[
                      { label: "UPI", value: "upi" },
                      { label: "Cash", value: "cash" },
                      { label: "Bank Transfer", value: "bank_transfer" },
                      { label: "Card", value: "card" },
                    ]}
                  />
                </div>
                <Input
                  label="Note / Reference"
                  placeholder="Installment #1"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                <Button
                  type="submit"
                  fullWidth
                  loading={loading}
                  disabled={plans.filter((p) => p.pendingPaise > 0).length === 0}
                >
                  Record Payment &amp; Generate Receipt
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Student Fee Plans &amp; Pending Dues</CardTitle>
        </CardHeader>
        <CardContent>
          {plans.length === 0 ? (
            <p className="text-muted text-sm">No student fee plans created yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-border text-muted border-b text-xs uppercase">
                    <th className="py-2 pr-4">Student</th>
                    <th className="py-2 pr-4">Total</th>
                    <th className="py-2 pr-4">Discount</th>
                    <th className="py-2 pr-4">Paid</th>
                    <th className="py-2">Pending</th>
                  </tr>
                </thead>
                <tbody className="divide-border/70 divide-y">
                  {plans.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 pr-4">
                        <p className="font-medium">{p.studentName}</p>
                        <p className="text-muted text-xs">
                          {p.studentCode} &bull; {p.courseName}
                        </p>
                      </td>
                      <td className="py-2.5 pr-4">
                        ₹{(p.totalFeePaise / 100).toFixed(2)}
                      </td>
                      <td className="py-2.5 pr-4">
                        ₹{(p.discountPaise / 100).toFixed(2)}
                      </td>
                      <td className="text-success py-2.5 pr-4">
                        ₹{(p.paidPaise / 100).toFixed(2)}
                      </td>
                      <td className="py-2.5">
                        <Badge variant={p.pendingPaise === 0 ? "success" : "warning"}>
                          ₹{(p.pendingPaise / 100).toFixed(2)}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Institute Fee Collection Receipts</CardTitle>
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Printer className="h-4 w-4" aria-hidden="true" />}
            onClick={() => window.print()}
          >
            Print Ledger
          </Button>
        </CardHeader>
        <CardContent>
          {payments.length === 0 ? (
            <p className="text-muted text-sm">No fee receipts issued yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-border text-muted border-b text-xs uppercase">
                    <th className="py-2 pr-4">Receipt No</th>
                    <th className="py-2 pr-4">Date</th>
                    <th className="py-2 pr-4">Student</th>
                    <th className="py-2 pr-4">Mode</th>
                    <th className="py-2">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-border/70 divide-y">
                  {payments.map((pmt) => (
                    <tr key={pmt.id}>
                      <td className="py-2.5 pr-4 font-mono text-xs font-medium">
                        {pmt.receiptNo}
                      </td>
                      <td className="text-muted py-2.5 pr-4 font-mono text-xs">
                        {pmt.paidAt.slice(0, 10)}
                      </td>
                      <td className="py-2.5 pr-4">{pmt.studentName}</td>
                      <td className="py-2.5 pr-4 text-xs uppercase">{pmt.paymentMode}</td>
                      <td className="text-success py-2.5 font-semibold">
                        ₹{(pmt.amountPaise / 100).toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {canWrite && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Payment Settings / Institute UPI Configuration</CardTitle>
            <Badge variant={upiConfigured ? "success" : "warning"}>
              {upiConfigured ? "UPI Active" : "Not Configured"}
            </Badge>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleSaveUpiSettings}
              className="grid grid-cols-1 gap-4 md:grid-cols-4"
            >
              <Input
                label="Official UPI ID"
                placeholder="e.g. sbci@upi"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                required
              />
              <Input
                label="Account / Business Name"
                placeholder="e.g. SBCI Computer Institute"
                value={upiDisplayName}
                onChange={(e) => setUpiDisplayName(e.target.value)}
                required
              />
              <Input
                label="WhatsApp Number (for screenshots)"
                placeholder="e.g. 919876543210"
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                required
              />
              <div className="flex items-end">
                <Button type="submit" loading={savingUpi} className="w-full">
                  Save UPI Settings
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Student UPI Payment Verifications ({upiClaims.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {upiClaims.length === 0 ? (
            <p className="text-muted text-sm">
              No student UPI payment claims submitted yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-border text-muted border-b text-xs uppercase">
                    <th className="py-2 pr-3">Student</th>
                    <th className="py-2 pr-3">Course</th>
                    <th className="py-2 pr-3">Amount</th>
                    <th className="py-2 pr-3">UTR / Ref</th>
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-border/70 divide-y">
                  {upiClaims.map((claim) => (
                    <tr key={claim.id}>
                      <td className="py-2.5 pr-3">
                        <p className="font-medium">{claim.studentName}</p>
                        <p className="text-muted font-mono text-xs">
                          {claim.studentCode}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 text-xs">{claim.courseName}</td>
                      <td className="py-2.5 pr-3 font-semibold">
                        ₹{(claim.amountPaise / 100).toFixed(2)}{" "}
                        <span className="text-muted text-[11px] uppercase">
                          ({claim.paymentScope})
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{claim.utrNumber}</td>
                      <td className="text-muted py-2.5 pr-3 font-mono text-xs">
                        {claim.paymentDate}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge
                          variant={
                            claim.status === "approved"
                              ? "success"
                              : claim.status === "rejected"
                                ? "danger"
                                : "warning"
                          }
                        >
                          {claim.status.replace("_", " ")}
                        </Badge>
                      </td>
                      <td className="py-2.5 text-right">
                        {claim.status === "pending_verification" && canWrite ? (
                          <div className="flex justify-end gap-2">
                            <Button
                              size="sm"
                              variant="primary"
                              loading={reviewingClaimId === claim.id}
                              onClick={() => handleReviewUpiClaim(claim.id, "approve")}
                            >
                              Verify &amp; Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              loading={reviewingClaimId === claim.id}
                              onClick={() => handleReviewUpiClaim(claim.id, "reject")}
                            >
                              Reject
                            </Button>
                          </div>
                        ) : (
                          <span className="text-muted font-mono text-xs">
                            {claim.receiptNo ?? claim.rejectionReason ?? "—"}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
