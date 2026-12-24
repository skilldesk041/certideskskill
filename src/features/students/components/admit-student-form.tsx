"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Copy } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  computeCourseEndDate,
  parseCourseDurationMonths,
} from "@/lib/utils/course-countdown";
import { resolveAuthoritativeAdmissionChargePaise } from "@/lib/utils/pricing";
import type { BatchRecord, CourseRecord } from "@/types/academic";

interface AdmittedCredentials {
  studentId: string;
  fullName: string;
  studentCode: string;
  loginEmail: string;
  temporaryPassword: string;
  activationUrl?: string | null;
}

export function AdmitStudentForm({
  admissionFeePaise,
  walletBalancePaise,
  courses = [],
  batches = [],
}: {
  admissionFeePaise: number;
  walletBalancePaise: number;
  courses?: CourseRecord[];
  batches?: BatchRecord[];
}) {
  const activeCourses = React.useMemo(
    () => courses.filter((c) => c.status === "active"),
    [courses]
  );
  const [selectedCourseId, setSelectedCourseId] = React.useState(
    activeCourses[0]?.id ?? ""
  );
  const eligibleBatches = React.useMemo(
    () =>
      batches.filter(
        (b) =>
          b.status === "active" &&
          b.courseId === selectedCourseId &&
          b.enrolledCount < b.capacity
      ),
    [batches, selectedCourseId]
  );
  const [selectedBatchId, setSelectedBatchId] = React.useState(
    eligibleBatches[0]?.id ?? ""
  );
  const effectiveBatchId = eligibleBatches.some((b) => b.id === selectedBatchId)
    ? selectedBatchId
    : (eligibleBatches[0]?.id ?? "");

  const [fullName, setFullName] = React.useState("");
  const [studentType, setStudentType] = React.useState<"regular" | "certificate_only">(
    "regular"
  );
  const [certificateFee, setCertificateFee] = React.useState("");
  const certificateOnly = studentType === "certificate_only";
  const [email, setEmail] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [guardianName, setGuardianName] = React.useState("");
  const [motherName, setMotherName] = React.useState("");
  const [guardianPhone, setGuardianPhone] = React.useState("");
  const [dob, setDob] = React.useState("");
  const [gender, setGender] = React.useState<"male" | "female" | "other" | "">("");
  const [sessionFromDate, setSessionFromDate] = React.useState("");
  const [sessionToDate, setSessionToDate] = React.useState("");
  const [qualification, setQualification] = React.useState("");
  const [idProofType, setIdProofType] = React.useState("");
  const [idProofNumber, setIdProofNumber] = React.useState("");
  const [photoDataUrl, setPhotoDataUrl] = React.useState("");
  const [photoError, setPhotoError] = React.useState<string | null>(null);
  const [address, setAddress] = React.useState("");
  const formatMonthValue = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

  const parseLocalDate = (dateStr: string): Date | null => {
    if (!dateStr) return null;
    const d = new Date(`${dateStr}T00:00:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  };

  const getDefaultFeeStartMonth = (
    nextSessionFrom: string,
    nextAdmissionDate: string
  ) => {
    const base =
      parseLocalDate(nextSessionFrom) ?? parseLocalDate(nextAdmissionDate) ?? new Date();
    const admDate = parseLocalDate(nextAdmissionDate);
    const day = admDate ? admDate.getDate() : base.getDate();
    const offset = day > 15 ? 1 : 0;
    return formatMonthValue(new Date(base.getFullYear(), base.getMonth() + offset, 1));
  };

  const [admissionDate, setAdmissionDate] = React.useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [feeStartMonth, setFeeStartMonth] = React.useState(() =>
    getDefaultFeeStartMonth("", new Date().toISOString().slice(0, 10))
  );
  const [courseName, setCourseName] = React.useState("");
  const [batchName, setBatchName] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [admitted, setAdmitted] = React.useState<AdmittedCredentials | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [showConfirmModal, setShowConfirmModal] = React.useState(false);
  const [idempotencyKey] = React.useState(
    () => `adm_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  );

  const activeCourseObj = activeCourses.find((c) => c.id === selectedCourseId);
  const activeBatchObj = eligibleBatches.find((b) => b.id === effectiveBatchId);

  const feeStartMonthOptions = React.useMemo(() => {
    const base =
      parseLocalDate(sessionFromDate) ?? parseLocalDate(admissionDate) ?? new Date();
    return [0, 1].map((offset) => {
      const d = new Date(base.getFullYear(), base.getMonth() + offset, 1);
      return {
        value: formatMonthValue(d),
        label: d.toLocaleDateString("en-IN", {
          month: "long",
          year: "numeric",
        }),
      };
    });
  }, [sessionFromDate, admissionDate]);

  const recalcSessionEndDate = (
    nextCourse: CourseRecord | undefined,
    nextFromDate: string
  ) => {
    if (!nextCourse || !nextFromDate) return;
    const months = parseCourseDurationMonths(
      nextCourse.durationMonths,
      nextCourse.duration
    );
    if (!months) return;
    const computed = computeCourseEndDate(nextFromDate, months);
    if (computed) {
      setSessionToDate(computed);
    }
  };

  const handleCourseChange = (nextCourseId: string) => {
    setSelectedCourseId(nextCourseId);
    const nextCourse = activeCourses.find((c) => c.id === nextCourseId);
    recalcSessionEndDate(nextCourse, sessionFromDate);
  };

  const handleSessionFromChange = (nextFromDate: string) => {
    setSessionFromDate(nextFromDate);
    recalcSessionEndDate(activeCourseObj, nextFromDate);
    setFeeStartMonth(getDefaultFeeStartMonth(nextFromDate, admissionDate));
  };

  const handleAdmissionDateChange = (nextAdmissionDate: string) => {
    setAdmissionDate(nextAdmissionDate);
    setFeeStartMonth(getDefaultFeeStartMonth(sessionFromDate, nextAdmissionDate));
  };
  const effectiveAdmissionFeePaise = resolveAuthoritativeAdmissionChargePaise(
    admissionFeePaise,
    (certificateOnly ? undefined : activeCourseObj) as
      | (CourseRecord & { defaultCourseKey?: string; admissionFeePaise?: number })
      | undefined
  );
  const insufficientBalance = walletBalancePaise < effectiveAdmissionFeePaise;

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPhotoError(null);
    const file = e.target.files?.[0];
    if (!file) {
      setPhotoDataUrl("");
      return;
    }
    if (file.size > 100 * 1024) {
      setPhotoError("Max file size allowed is 100 KB.");
      e.target.value = "";
      setPhotoDataUrl("");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPhotoDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    if (fullName.trim().length < 2) {
      setError("Full Name must be at least 2 characters.");
      return;
    }
    if (
      certificateOnly &&
      (!certificateFee.trim() ||
        !Number.isFinite(Number(certificateFee)) ||
        Number(certificateFee) < 0 ||
        Number(certificateFee) > 1_000_000)
    ) {
      setError("Enter a valid one-time certificate fee.");
      return;
    }
    const phoneDigits = phone.replace(/\D/g, "");
    if (phoneDigits.length < 10 || phoneDigits.length > 15) {
      setError("Enter a valid 10-digit Phone Number.");
      return;
    }
    if (guardianPhone.trim()) {
      const gDigits = guardianPhone.replace(/\D/g, "");
      if (gDigits.length < 10 || gDigits.length > 15) {
        setError("Enter a valid 10-digit Guardian Phone Number.");
        return;
      }
    }
    if (dob && dob > new Date().toISOString().slice(0, 10)) {
      setError("DOB cannot be in the future.");
      return;
    }
    if (sessionFromDate && sessionToDate && sessionToDate <= sessionFromDate) {
      setError("Session To Date must be after Session From Date.");
      return;
    }
    if (idProofType && !idProofNumber.trim()) {
      setError("Enter the Id Proof Number for the selected Id Proof.");
      return;
    }
    if (!idProofType && idProofNumber.trim()) {
      setError("Select an Id Proof type.");
      return;
    }
    if (insufficientBalance) {
      setError("Insufficient wallet balance. Please recharge your wallet first.");
      return;
    }

    setShowConfirmModal(true);
  };

  const executeAdmission = async () => {
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      const extraFields = {
        studentType,
        ...(certificateOnly
          ? { certificateFeePaise: Math.round(Number(certificateFee) * 100) }
          : {}),
        motherName: motherName || undefined,
        dob: dob || undefined,
        gender: gender || undefined,
        sessionFromDate: sessionFromDate || undefined,
        sessionToDate: sessionToDate || undefined,
        feeStartMonth: certificateOnly
          ? admissionDate.slice(0, 7)
          : feeStartMonth || undefined,
        qualification: qualification || undefined,
        idProofType: idProofType || undefined,
        idProofNumber: idProofNumber || undefined,
        photoDataUrl: photoDataUrl || undefined,
        idempotencyKey,
      };
      const payload =
        activeCourses.length > 0
          ? {
              fullName,
              email,
              phone,
              guardianName,
              guardianPhone,
              address,
              admissionDate,
              ...extraFields,
              courseId: activeCourseObj?.id,
              courseName: activeCourseObj?.name ?? courseName,
              batchId: certificateOnly ? undefined : activeBatchObj?.id,
              batchName: certificateOnly ? "" : (activeBatchObj?.name ?? batchName),
            }
          : {
              fullName,
              email,
              phone,
              guardianName,
              guardianPhone,
              address,
              admissionDate,
              ...extraFields,
              courseName,
              batchName,
            };

      const res = await fetch("/api/institute/students", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as
        | {
            ok: true;
            data: {
              student: { id: string; fullName: string };
              credentials: {
                studentCode: string;
                loginEmail: string;
                temporaryPassword: string;
                activationUrl?: string | null;
              };
            };
          }
        | {
            ok: false;
            error?: {
              code?: string;
              message?: string;
              details?: {
                requiredPaise?: number;
                availablePaise?: number;
                shortfallPaise?: number;
              };
            };
          };

      if (!res.ok || !json.ok) {
        if (
          !json.ok &&
          json.error?.code === "INSUFFICIENT_WALLET_BALANCE" &&
          json.error.details
        ) {
          const d = json.error.details;
          setError(
            `Insufficient wallet balance. Required ₹${((d.requiredPaise ?? 0) / 100).toFixed(2)}, Available ₹${((d.availablePaise ?? 0) / 100).toFixed(2)}, Shortfall ₹${((d.shortfallPaise ?? 0) / 100).toFixed(2)}. Please recharge your wallet.`
          );
        } else {
          setError(
            !json.ok
              ? (json.error?.message ?? "Failed to admit student.")
              : "Failed to admit student."
          );
        }
        return;
      }

      setShowConfirmModal(false);
      setAdmitted({
        studentId: json.data.student.id,
        fullName: json.data.student.fullName,
        ...json.data.credentials,
      });
    } catch {
      setError("Network error while admitting student.");
      setShowConfirmModal(false);
    } finally {
      setLoading(false);
    }
  };

  if (admitted) {
    return (
      <Card elevated>
        <CardHeader>
          <div className="flex items-center gap-2">
            <CheckCircle2 className="text-success h-5 w-5" aria-hidden="true" />
            <Badge variant="success">Admission Complete</Badge>
          </div>
          <CardTitle className="mt-2">
            Student Credentials — {admitted.fullName}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-muted text-sm">
            Share these credentials with the student. They will be prompted to change
            their password on first login.
          </p>
          <div className="border-border bg-surface space-y-2 rounded-xl border p-4 font-mono text-sm">
            <div>
              <span className="text-muted">Student ID: </span>
              <span className="text-foreground font-semibold">
                {admitted.studentCode}
              </span>
            </div>
            <div>
              <span className="text-muted">Email: </span>
              <span className="text-foreground font-semibold">{admitted.loginEmail}</span>
            </div>
            <div>
              <span className="text-muted">Temporary Password: </span>
              <span className="text-foreground font-semibold">
                {admitted.temporaryPassword}
              </span>
            </div>
            {admitted.activationUrl && (
              <div className="pt-1">
                <span className="text-muted">One-Click Activation Link: </span>
                <span className="text-primary font-semibold break-all">
                  {typeof window !== "undefined"
                    ? `${window.location.origin}${admitted.activationUrl}`
                    : admitted.activationUrl}
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-3">
            <Button
              variant="outline"
              leftIcon={<Copy className="h-4 w-4" aria-hidden="true" />}
              onClick={async () => {
                const origin =
                  typeof window !== "undefined" ? window.location.origin : "";
                const loginUrl = `${origin}/student/login`;
                const linkLine = admitted.activationUrl
                  ? `\nOne-Click Setup & Login: ${origin}${admitted.activationUrl}`
                  : "";
                await navigator.clipboard.writeText(
                  [
                    `Welcome ${admitted.fullName}!`,
                    `Student Name: ${admitted.fullName}`,
                    `Student ID: ${admitted.studentCode}`,
                    `Temporary Password: ${admitted.temporaryPassword}`,
                    `Student Login URL: ${loginUrl}${linkLine}`,
                  ].join("\n")
                );
                setCopied(true);
              }}
            >
              {copied ? "Copied!" : "Copy Welcome Message"}
            </Button>
            <Link
              prefetch={false}
              href={`/institute/students/${admitted.studentId}`}
              className={buttonVariants({ variant: "primary" })}
            >
              View Student Profile
            </Link>
            <Link
              prefetch={false}
              href="/institute/students"
              className={buttonVariants({ variant: "ghost" })}
            >
              Back to Students
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card elevated>
      <CardContent className="pt-6">
        <div className="border-border bg-surface mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border p-4 text-sm">
          <div>
            <span className="text-muted">Admission Charge: </span>
            <span className="text-foreground font-semibold">
              ₹{(effectiveAdmissionFeePaise / 100).toFixed(2)}
            </span>
          </div>
          <div>
            <span className="text-muted">Wallet Balance: </span>
            <span
              className={
                insufficientBalance
                  ? "text-danger font-semibold"
                  : "text-success font-semibold"
              }
            >
              ₹{(walletBalancePaise / 100).toFixed(2)}
            </span>
          </div>
        </div>

        {insufficientBalance && (
          <div className="bg-danger-soft text-danger mb-5 flex flex-col justify-between gap-3 rounded-lg border border-red-200 p-4 text-sm sm:flex-row sm:items-center">
            <span>
              Insufficient wallet balance to admit a new student. Please recharge your
              wallet first.
            </span>
            <Link
              prefetch={false}
              href="/institute/wallet"
              className={buttonVariants({ variant: "primary", size: "sm" })}
            >
              Recharge Wallet
            </Link>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="bg-danger-soft text-danger mb-5 flex items-start gap-2 rounded-lg border border-red-200 p-3.5 text-sm"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Student Type"
              value={studentType}
              onChange={(event) =>
                setStudentType(event.target.value as typeof studentType)
              }
              options={[
                { label: "Regular Student", value: "regular" },
                { label: "Certificate Only", value: "certificate_only" },
              ]}
            />
            {certificateOnly && (
              <Input
                label="One-time certificate fee (₹)"
                type="number"
                min="0"
                max="1000000"
                step="0.01"
                required
                value={certificateFee}
                onChange={(event) => setCertificateFee(event.target.value)}
              />
            )}
          </div>
          <Input
            label="Full Name"
            placeholder="e.g. Ananya Iyer"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Student Email"
              type="email"
              placeholder="student@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <Input
              label="Phone Number"
              placeholder="+91 98765 43210"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              required
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Father / Guardian Name"
              placeholder="e.g. Suresh Iyer"
              value={guardianName}
              onChange={(e) => setGuardianName(e.target.value)}
            />
            <Input
              label="Mother Name"
              placeholder="e.g. Sunita Iyer"
              value={motherName}
              onChange={(e) => setMotherName(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Guardian Phone"
              placeholder="+91 98765 00000"
              value={guardianPhone}
              onChange={(e) => setGuardianPhone(e.target.value)}
            />
            <Input
              label="DOB"
              type="date"
              value={dob}
              onChange={(e) => setDob(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Input
              label="Session: From Date"
              type="date"
              value={sessionFromDate}
              onChange={(e) => handleSessionFromChange(e.target.value)}
            />
            <Input
              label="Session: To Date"
              type="date"
              value={sessionToDate}
              onChange={(e) => setSessionToDate(e.target.value)}
            />
            {!certificateOnly && (
              <Select
                label="Fee Collection Starting Month"
                value={feeStartMonth}
                onChange={(e) => setFeeStartMonth(e.target.value)}
                options={feeStartMonthOptions}
              />
            )}
            <Select
              label="Gender"
              value={gender}
              onChange={(e) =>
                setGender(e.target.value as "male" | "female" | "other" | "")
              }
              options={[
                { value: "", label: "Select Gender" },
                { value: "male", label: "Male" },
                { value: "female", label: "Female" },
                { value: "other", label: "Other" },
              ]}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Student Qualification"
              placeholder="e.g. 12th Pass, Graduate"
              value={qualification}
              onChange={(e) => setQualification(e.target.value)}
            />
            <div>
              <label className="text-foreground mb-1.5 block text-sm font-medium">
                Student Image{" "}
                <span className="text-danger text-xs font-normal">
                  (Max file size allowed is 100 KB.)
                </span>
              </label>
              <input
                type="file"
                accept="image/*"
                onChange={handlePhotoChange}
                className="border-border bg-background text-foreground block w-full rounded-lg border px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1 file:text-xs file:font-medium dark:file:bg-slate-800"
              />
              {photoError ? (
                <p className="text-danger mt-1 text-xs">{photoError}</p>
              ) : null}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Select Id Proof"
              value={idProofType}
              onChange={(e) => setIdProofType(e.target.value)}
              options={[
                { value: "", label: "Select Id Proof" },
                { value: "aadhaar", label: "Aadhaar Card" },
                { value: "pan", label: "PAN Card" },
                { value: "voter_id", label: "Voter ID" },
                { value: "passport", label: "Passport" },
                { value: "driving_license", label: "Driving License" },
                { value: "school_id", label: "School / College ID" },
              ]}
            />
            <Input
              label="Id Proof Number"
              placeholder="Enter ID proof number"
              value={idProofNumber}
              onChange={(e) => setIdProofNumber(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Address"
              placeholder="City, State"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
            <Input
              label="Admission Date"
              type="date"
              value={admissionDate}
              onChange={(e) => handleAdmissionDateChange(e.target.value)}
            />
          </div>
          {activeCourses.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Select
                label="Course *"
                value={selectedCourseId}
                onChange={(e) => handleCourseChange(e.target.value)}
                options={activeCourses.map((c) => ({
                  label: `${c.name} (${c.code})`,
                  value: c.id,
                }))}
              />
              {!certificateOnly && (
                <Select
                  label="Eligible Batch *"
                  value={effectiveBatchId}
                  onChange={(e) => setSelectedBatchId(e.target.value)}
                  options={
                    eligibleBatches.length === 0
                      ? [{ label: "No active batch with open seats", value: "" }]
                      : eligibleBatches.map((b) => ({
                          label: `${b.name} (${b.capacity - b.enrolledCount} seats left)`,
                          value: b.id,
                        }))
                  }
                />
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="border-border bg-surface text-muted flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-xs">
                <span>
                  Tip: Create structured Courses &amp; Batches to enforce seat capacity
                  and batch rosters.
                </span>
                <div className="flex gap-2">
                  <Link
                    prefetch={false}
                    href="/institute/courses"
                    className="text-primary font-semibold hover:underline"
                  >
                    + Create Course
                  </Link>
                  <Link
                    prefetch={false}
                    href="/institute/batches"
                    className="text-primary font-semibold hover:underline"
                  >
                    + Create Batch
                  </Link>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="Course Name"
                  placeholder="e.g. Diploma in Python"
                  value={courseName}
                  onChange={(e) => setCourseName(e.target.value)}
                  required
                />
                {!certificateOnly && (
                  <Input
                    label="Batch Name"
                    placeholder="e.g. Morning Batch A"
                    value={batchName}
                    onChange={(e) => setBatchName(e.target.value)}
                    required
                  />
                )}
              </div>
            </div>
          )}

          <Button
            type="submit"
            size="lg"
            fullWidth
            loading={loading}
            disabled={
              insufficientBalance ||
              (!certificateOnly && activeCourses.length > 0 && !effectiveBatchId)
            }
          >
            Admit Student &amp; Deduct ₹{(effectiveAdmissionFeePaise / 100).toFixed(2)}
          </Button>
        </form>
      </CardContent>

      {showConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="border-border bg-card w-full max-w-lg space-y-4 rounded-xl border p-6 shadow-xl">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="text-foreground text-lg font-bold">
                  Confirm Student Admission
                </h3>
                <p className="text-muted text-xs">
                  Verify all details before creating student record and deducting wallet
                  balance.
                </p>
              </div>
              {photoDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={photoDataUrl}
                  alt={fullName}
                  className="h-14 w-14 rounded-lg border object-cover"
                />
              ) : (
                <div className="bg-surface text-muted flex h-14 w-14 items-center justify-center rounded-lg border text-sm font-bold">
                  {fullName.trim().slice(0, 2).toUpperCase() || "ST"}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
              <div>
                <span className="text-muted">Full Name:</span>{" "}
                <strong className="text-foreground">{fullName}</strong>
              </div>
              <div>
                <span className="text-muted">Email:</span>{" "}
                <strong className="text-foreground">{email}</strong>
              </div>
              <div>
                <span className="text-muted">Phone:</span>{" "}
                <strong className="text-foreground">{phone}</strong>
              </div>
              <div>
                <span className="text-muted">Father / Guardian:</span>{" "}
                <strong className="text-foreground">{guardianName || "—"}</strong>
              </div>
              <div>
                <span className="text-muted">Course:</span>{" "}
                <strong className="text-foreground">
                  {activeCourseObj?.name ?? courseName}
                </strong>
              </div>
              <div>
                <span className="text-muted">Batch &amp; Timing:</span>{" "}
                <strong className="text-foreground">
                  {certificateOnly
                    ? "—"
                    : activeBatchObj
                      ? `${activeBatchObj.name} (${activeBatchObj.timing})`
                      : batchName}
                </strong>
              </div>
              <div>
                <span className="text-muted">Admission Date:</span>{" "}
                <strong className="text-foreground">{admissionDate}</strong>
              </div>
              <div>
                <span className="text-muted">Session:</span>{" "}
                <strong className="text-foreground">
                  {sessionFromDate || "—"} to {sessionToDate || "—"}
                </strong>
              </div>
            </div>

            <div className="bg-surface border-border space-y-1.5 rounded-lg border p-3 text-xs">
              <div className="flex justify-between">
                <span className="text-muted">
                  {certificateOnly ? "Certificate Fee" : "Total Course Fee"}
                </span>
                <span className="font-semibold tabular-nums">
                  ₹
                  {(certificateOnly
                    ? Number(certificateFee)
                    : (activeCourseObj?.feePaise ?? 0) / 100
                  ).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Course Admission Fee</span>
                <span className="font-semibold tabular-nums">
                  ₹
                  {(
                    (activeCourseObj?.admissionFeePaise ?? effectiveAdmissionFeePaise) /
                    100
                  ).toFixed(2)}
                </span>
              </div>
              <div className="border-border flex justify-between border-t pt-1.5 text-sm font-bold">
                <span>Final Amount to be Deducted</span>
                <span className="text-primary tabular-nums">
                  ₹{(effectiveAdmissionFeePaise / 100).toFixed(2)}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={loading}
                onClick={() => setShowConfirmModal(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                loading={loading}
                onClick={() => void executeAdmission()}
              >
                Confirm Admission &amp; Deduct ₹
                {(effectiveAdmissionFeePaise / 100).toFixed(2)}
              </Button>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
