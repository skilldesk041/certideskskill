"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import QRCode from "qrcode";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  IndianRupee,
  MessageCircle,
  QrCode,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type {
  StudentFeePlanRecord,
  StudentUpiPaymentClaimRecord,
} from "@/types/academic";

interface UpiSettings {
  upiId: string;
  upiDisplayName: string;
  whatsappNumber: string;
  configured: boolean;
}

interface Props {
  student: {
    id: string;
    studentCode: string;
    fullName: string;
  };
  instituteName: string;
  initialPlans: StudentFeePlanRecord[];
  initialClaims: StudentUpiPaymentClaimRecord[];
  upiSettings: UpiSettings;
}

export function StudentFeesClient({
  student,
  instituteName,
  initialPlans,
  initialClaims,
  upiSettings,
}: Props) {
  const searchParams = useSearchParams();
  const [plans] = React.useState(initialPlans);
  const [claims, setClaims] = React.useState(initialClaims);

  const initialPayPlan = React.useMemo(() => {
    if (searchParams?.get("pay") === "1" && upiSettings.configured) {
      return initialPlans.find((p) => p.pendingPaise > 0) ?? null;
    }
    return null;
  }, [searchParams, upiSettings.configured, initialPlans]);

  const [activePlan, setActivePlan] = React.useState<StudentFeePlanRecord | null>(
    () => initialPayPlan
  );
  const [paymentScope, setPaymentScope] = React.useState<"full" | "partial">("full");
  const [partialAmount, setPartialAmount] = React.useState(() =>
    initialPayPlan ? (initialPayPlan.pendingPaise / 100).toFixed(2) : ""
  );
  const [utrNumber, setUtrNumber] = React.useState("");
  const [paymentDate, setPaymentDate] = React.useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [qrDataUrl, setQrDataUrl] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);

  const openPayModal = React.useCallback((plan: StudentFeePlanRecord) => {
    setActivePlan(plan);
    setPaymentScope("full");
    setPartialAmount((plan.pendingPaise / 100).toFixed(2));
    setUtrNumber("");
    setPaymentDate(new Date().toISOString().slice(0, 10));
    setError(null);
  }, []);

  const selectedAmountRupees = React.useMemo(() => {
    if (!activePlan) return 0;
    if (paymentScope === "full") {
      return Number((activePlan.pendingPaise / 100).toFixed(2));
    }
    const val = Number(partialAmount);
    return Number.isFinite(val) ? val : 0;
  }, [activePlan, paymentScope, partialAmount]);

  const upiIntentUrl = React.useMemo(() => {
    if (!activePlan || !upiSettings.configured || selectedAmountRupees <= 0) return "";
    const params = new URLSearchParams({
      pa: upiSettings.upiId,
      pn: upiSettings.upiDisplayName || instituteName,
      am: selectedAmountRupees.toFixed(2),
      cu: "INR",
      tn: `${student.studentCode} Fee`,
    });
    return `upi://pay?${params.toString()}`;
  }, [activePlan, upiSettings, instituteName, selectedAmountRupees, student.studentCode]);

  React.useEffect(() => {
    if (!upiIntentUrl) {
      return;
    }
    let active = true;
    QRCode.toDataURL(upiIntentUrl, { width: 220, margin: 1 })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [upiIntentUrl]);

  const whatsappHref = React.useMemo(() => {
    const cleanPhone = upiSettings.whatsappNumber.replace(/\D+/g, "");
    if (!cleanPhone || !activePlan) return "";
    const text = [
      `Fee Payment Verification`,
      `Student ID: ${student.studentCode}`,
      `Student Name: ${student.fullName}`,
      `Course: ${activePlan.courseName}`,
      `Amount Paid: ₹${selectedAmountRupees.toFixed(2)}`,
      `UTR / Txn ID: ${utrNumber.trim() || "(attach screenshot)"}`,
      `Date: ${paymentDate}`,
    ].join("\n");
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
  }, [
    upiSettings.whatsappNumber,
    activePlan,
    student.studentCode,
    student.fullName,
    selectedAmountRupees,
    utrNumber,
    paymentDate,
  ]);

  const handleSubmitClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlan) return;
    setError(null);
    setMessage(null);

    const maxRupees = activePlan.pendingPaise / 100;
    if (
      paymentScope === "partial" &&
      (selectedAmountRupees < 1 || selectedAmountRupees > maxRupees)
    ) {
      setError(`Partial amount must be between ₹1.00 and ₹${maxRupees.toFixed(2)}.`);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/student/fees/upi-claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          feePlanId: activePlan.id,
          paymentScope,
          amountRupees: selectedAmountRupees,
          utrNumber,
          paymentDate,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { claim: StudentUpiPaymentClaimRecord };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Failed to submit UPI payment claim.");
        return;
      }
      setClaims((prev) => [json.data!.claim, ...prev]);
      setActivePlan(null);
      setMessage(
        `Payment claim submitted (UTR: ${json.data.claim.utrNumber}). Status: Pending Verification by your institute.`
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted text-sm">
          Your institute-managed tuition fee plans, pending balances, and UPI payment
          verification.
        </p>
        <Link
          prefetch={false}
          href="/student/payments"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          View Receipts
        </Link>
      </div>

      {!upiSettings.configured && plans.some((p) => p.pendingPaise > 0) && (
        <div className="bg-warning-soft text-warning rounded-xl border border-amber-200 p-4 text-sm">
          Online UPI payment is currently unavailable because your institute has not
          configured its official UPI ID yet. Please contact {instituteName}.
        </div>
      )}

      {message && (
        <div
          role="status"
          className="bg-success-soft text-success flex items-center gap-2 rounded-xl border border-emerald-200 p-3.5 text-sm"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{message}</span>
        </div>
      )}

      {plans.length === 0 ? (
        <Card>
          <CardContent className="text-muted py-10 text-center text-sm">
            No fee plans assigned to your enrollment yet.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {plans.map((p) => (
            <Card key={p.id}>
              <CardHeader className="border-border flex flex-row flex-wrap items-center justify-between gap-2 border-b pb-3">
                <CardTitle className="text-base">{p.courseName}</CardTitle>
                <div className="flex items-center gap-2">
                  <Badge variant={p.pendingPaise === 0 ? "success" : "warning"}>
                    {p.pendingPaise === 0 ? "Fully Paid" : "Balance Pending"}
                  </Badge>
                  {p.pendingPaise > 0 && (
                    <Button
                      size="sm"
                      disabled={!upiSettings.configured}
                      onClick={() => openPayModal(p)}
                      leftIcon={
                        <IndianRupee className="h-3.5 w-3.5" aria-hidden="true" />
                      }
                    >
                      Pay Now
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-4 pt-4 text-sm sm:grid-cols-4">
                <div>
                  <p className="text-muted text-xs">Total Fee</p>
                  <p className="font-semibold">₹{(p.totalFeePaise / 100).toFixed(2)}</p>
                </div>
                <div>
                  <p className="text-muted text-xs">Discount</p>
                  <p className="font-semibold">₹{(p.discountPaise / 100).toFixed(2)}</p>
                </div>
                <div>
                  <p className="text-muted text-xs">Amount Paid</p>
                  <p className="text-success font-semibold">
                    ₹{(p.paidPaise / 100).toFixed(2)}
                  </p>
                </div>
                <div>
                  <p className="text-muted text-xs">Pending Balance</p>
                  <p className="text-warning font-semibold">
                    ₹{(p.pendingPaise / 100).toFixed(2)}
                  </p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {claims.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Submitted UPI Payment Claims ({claims.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {claims.map((c) => (
              <div
                key={c.id}
                className="border-border flex flex-col justify-between gap-2 rounded-xl border p-3 text-sm sm:flex-row sm:items-center"
              >
                <div>
                  <p className="font-semibold">
                    ₹{(c.amountPaise / 100).toFixed(2)}{" "}
                    <span className="text-muted text-xs font-normal uppercase">
                      ({c.paymentScope})
                    </span>
                  </p>
                  <p className="text-muted font-mono text-xs">
                    UTR: {c.utrNumber} &bull; Date: {c.paymentDate}
                  </p>
                  {c.status === "rejected" && c.rejectionReason && (
                    <p className="text-danger mt-1 text-xs">
                      Reason: {c.rejectionReason}
                    </p>
                  )}
                </div>
                <Badge
                  variant={
                    c.status === "approved"
                      ? "success"
                      : c.status === "rejected"
                        ? "danger"
                        : "warning"
                  }
                >
                  {c.status === "pending_verification"
                    ? "Pending Verification"
                    : c.status === "approved"
                      ? "Verified & Paid"
                      : "Rejected"}
                </Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {activePlan && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="student-upi-pay-title"
        >
          <div className="bg-surface border-border max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border p-5 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="student-upi-pay-title"
                  className="text-foreground text-lg font-bold"
                >
                  Pay Course Fee via UPI
                </h3>
                <p className="text-muted text-xs">
                  {student.fullName} ({student.studentCode}) &bull; {instituteName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActivePlan(null)}
                className="text-muted hover:text-foreground rounded-lg p-1"
                aria-label="Close payment modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="bg-background border-border mt-4 grid grid-cols-3 gap-2 rounded-xl border p-3 text-xs">
              <div>
                <p className="text-muted">Total Fee</p>
                <p className="font-semibold">
                  ₹
                  {((activePlan.totalFeePaise - activePlan.discountPaise) / 100).toFixed(
                    2
                  )}
                </p>
              </div>
              <div>
                <p className="text-muted">Already Paid</p>
                <p className="text-success font-semibold">
                  ₹{(activePlan.paidPaise / 100).toFixed(2)}
                </p>
              </div>
              <div>
                <p className="text-muted">Remaining Dues</p>
                <p className="text-warning font-semibold">
                  ₹{(activePlan.pendingPaise / 100).toFixed(2)}
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPaymentScope("full")}
                className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                  paymentScope === "full"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-muted hover:text-foreground"
                }`}
              >
                Full Payment
                <span className="block text-[11px] font-normal">
                  ₹{(activePlan.pendingPaise / 100).toFixed(2)}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setPaymentScope("partial")}
                className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                  paymentScope === "partial"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-muted hover:text-foreground"
                }`}
              >
                Partial Payment
                <span className="block text-[11px] font-normal">Custom amount</span>
              </button>
            </div>

            {paymentScope === "partial" && (
              <div className="mt-3">
                <Input
                  label="Enter Payment Amount (₹)"
                  type="number"
                  min={1}
                  max={activePlan.pendingPaise / 100}
                  step="0.01"
                  value={partialAmount}
                  onChange={(e) => setPartialAmount(e.target.value)}
                  required
                />
              </div>
            )}

            <div className="border-border bg-background mt-4 flex flex-col items-center gap-2 rounded-xl border p-4 text-center">
              {qrDataUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={qrDataUrl}
                  alt="Institute UPI QR Code"
                  className="h-44 w-44 rounded-lg border border-slate-200 bg-white p-1"
                />
              ) : (
                <div className="text-muted flex h-32 items-center gap-2 text-xs">
                  <QrCode className="h-5 w-5" />
                  Generating UPI QR...
                </div>
              )}
              <p className="text-foreground text-xs font-semibold">
                Pay ₹{selectedAmountRupees.toFixed(2)} to{" "}
                <span className="text-primary font-mono">{upiSettings.upiId}</span>
              </p>
              <p className="text-muted text-[11px]">{upiSettings.upiDisplayName}</p>
              {upiIntentUrl && (
                <a
                  href={upiIntentUrl}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  Open in UPI App
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
            </div>

            <div className="bg-primary-soft/60 text-foreground mt-4 rounded-xl p-3 text-xs leading-relaxed">
              Payment complete hone ke baad apna UPI transaction ID aur payment screenshot
              institute ke WhatsApp number par verification ke liye bhejein.
            </div>

            {error && (
              <div
                role="alert"
                className="bg-danger-soft text-danger mt-3 flex items-center gap-2 rounded-lg p-2.5 text-xs"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmitClaim} className="mt-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label="UPI Transaction ID / UTR *"
                  placeholder="e.g. 412345678901"
                  value={utrNumber}
                  onChange={(e) => setUtrNumber(e.target.value)}
                  required
                />
                <Input
                  label="Payment Date *"
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  required
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                {whatsappHref && (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    Send on WhatsApp
                  </a>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setActivePlan(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" loading={submitting}>
                  Submit for Verification
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
