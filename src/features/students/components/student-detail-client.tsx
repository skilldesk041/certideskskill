"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Copy,
  IndianRupee,
  KeyRound,
  Link2,
  MessageCircle,
  QrCode,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { resolveFeeStartMonth } from "@/lib/finance/monthly-dues";
import type { BatchRecord, CourseRecord } from "@/types/academic";
import type { StudentRecord } from "@/types/domain";

export function StudentDetailClient({
  initialStudent,
  initialFeeStartMonth,
  profileUpdateFeePaise,
  chargeForStudentEditing = profileUpdateFeePaise > 0,
  courses = [],
  batches = [],
  instituteName = "Your Institute",
  pendingFeePaise = 0,
  whatsappNumber = "",
}: {
  initialStudent: StudentRecord;
  initialFeeStartMonth?: string;
  profileUpdateFeePaise: number;
  chargeForStudentEditing?: boolean;
  courses?: CourseRecord[];
  batches?: BatchRecord[];
  instituteName?: string;
  pendingFeePaise?: number;
  whatsappNumber?: string;
}) {
  const router = useRouter();
  const [student, setStudent] = React.useState(initialStudent);
  const [fullName, setFullName] = React.useState(initialStudent.fullName);
  const [phone, setPhone] = React.useState(initialStudent.phone);
  const activeCourses = courses.filter((c) => c.status === "active");
  const activeBatches = batches.filter((b) => b.status === "active");
  const [courseId, setCourseId] = React.useState(initialStudent.courseId ?? "");
  const [batchId, setBatchId] = React.useState(initialStudent.batchId ?? "");
  const [courseName, setCourseName] = React.useState(initialStudent.courseName);
  const [batchName, setBatchName] = React.useState(initialStudent.batchName);
  const [showEditChargeConfirm, setShowEditChargeConfirm] = React.useState(false);
  const [guardianName, setGuardianName] = React.useState(
    initialStudent.guardianName ?? ""
  );
  const [motherName, setMotherName] = React.useState(initialStudent.motherName ?? "");
  const [guardianPhone, setGuardianPhone] = React.useState(
    initialStudent.guardianPhone ?? ""
  );
  const [dob, setDob] = React.useState(initialStudent.dob ?? "");
  const [gender, setGender] = React.useState<"male" | "female" | "other">(
    initialStudent.gender ?? "male"
  );
  const [sessionFromDate, setSessionFromDate] = React.useState(
    initialStudent.sessionFromDate ?? ""
  );
  const [sessionToDate, setSessionToDate] = React.useState(
    initialStudent.sessionToDate ?? ""
  );
  const [savedFeeStartMonth, setSavedFeeStartMonth] = React.useState(() =>
    resolveFeeStartMonth(
      initialFeeStartMonth,
      initialStudent.feeStartMonth,
      initialStudent.sessionFromDate,
      initialStudent.admissionDate,
      initialStudent.createdAt
    )
  );
  const [feeStartMonth, setFeeStartMonth] = React.useState(savedFeeStartMonth);
  const [qualification, setQualification] = React.useState(
    initialStudent.qualification ?? ""
  );
  const [idProofType, setIdProofType] = React.useState(initialStudent.idProofType ?? "");
  const [idProofNumber, setIdProofNumber] = React.useState(
    initialStudent.idProofNumber ?? ""
  );
  const [address, setAddress] = React.useState(initialStudent.address ?? "");
  const [photoDataUrl, setPhotoDataUrl] = React.useState(
    initialStudent.photoDataUrl || initialStudent.photoUrl || ""
  );
  const [photoDirty, setPhotoDirty] = React.useState(false);
  const [photoError, setPhotoError] = React.useState<string | null>(null);
  const photoInputRef = React.useRef<HTMLInputElement | null>(null);

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPhotoError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setPhotoError("Please select a valid image file (JPG, PNG, WEBP).");
      return;
    }
    if (file.size > 100 * 1024) {
      setPhotoError("Max file size allowed is 100 KB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPhotoDataUrl(reader.result);
        setPhotoDirty(true);
      }
    };
    reader.readAsDataURL(file);
  };

  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [resetPass, setResetPass] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [msgCategory, setMsgCategory] = React.useState<
    "announcement" | "fee_reminder" | "exam_notice" | "urgent"
  >("announcement");

  const getTemplateForCategory = React.useCallback(
    (category: "announcement" | "fee_reminder" | "exam_notice" | "urgent") => {
      const pendingRupees = (pendingFeePaise / 100).toFixed(2);
      const dueDate = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
      if (category === "fee_reminder") {
        return {
          title: "Monthly Fee Reminder",
          message:
            pendingFeePaise > 0
              ? `Dear ${initialStudent.fullName}, your course fee of ₹${pendingRupees} for ${initialStudent.courseName} is due by ${dueDate}. Please click Pay Now to complete your payment.`
              : `Dear ${initialStudent.fullName}, this is a fee status reminder for ${initialStudent.courseName} at ${instituteName}. Contact ${whatsappNumber || "your institute"} for any assistance.`,
        };
      }
      if (category === "exam_notice") {
        return {
          title: "Examination Notice",
          message: `Dear ${initialStudent.fullName}, your upcoming examination schedule for ${initialStudent.courseName} has been updated. Please check the Examinations section in your Student Portal.`,
        };
      }
      if (category === "urgent") {
        return {
          title: "Urgent Notice from Institute",
          message: `Dear ${initialStudent.fullName}, please contact ${instituteName}${whatsappNumber ? ` (${whatsappNumber})` : ""} today regarding an important update for your ${initialStudent.courseName} enrollment.`,
        };
      }
      return {
        title: `Update from ${instituteName}`,
        message: `Dear ${initialStudent.fullName}, there is a new announcement for ${initialStudent.courseName}. Please review your Student Portal dashboard.`,
      };
    },
    [
      initialStudent.fullName,
      initialStudent.courseName,
      instituteName,
      pendingFeePaise,
      whatsappNumber,
    ]
  );

  const initialTpl = getTemplateForCategory("announcement");
  const [msgTitle, setMsgTitle] = React.useState(initialTpl.title);
  const [msgBody, setMsgBody] = React.useState(initialTpl.message);
  const [sendingMsg, setSendingMsg] = React.useState(false);

  const [qrLoginState, setQrLoginState] = React.useState<{
    qrDataUrl: string;
    loginUrl: string;
    expiresAt: string;
  } | null>(null);
  const [directLinkState, setDirectLinkState] = React.useState<{
    loginUrl: string;
    permanentLoginUrl: string;
    expiresAt: string;
    expiresInMinutes: number;
  } | null>(null);
  const [linkExpiryMinutes, setLinkExpiryMinutes] = React.useState("1440");
  const [generatingAuth, setGeneratingAuth] = React.useState<
    "qr_login" | "direct_login" | null
  >(null);

  const handleGenerateDirectAuth = async (purpose: "qr_login" | "direct_login") => {
    setGeneratingAuth(purpose);
    setError(null);
    try {
      const res = await fetch(`/api/institute/students/${student.id}/direct-login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purpose,
          expiryMinutes: purpose === "qr_login" ? 15 : Number(linkExpiryMinutes),
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          qrDataUrl?: string;
          loginUrl: string;
          permanentLoginUrl: string;
          expiresAt: string;
          expiresInMinutes: number;
        };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Failed to generate login token.");
        return;
      }
      if (purpose === "qr_login" && json.data.qrDataUrl) {
        setQrLoginState({
          qrDataUrl: json.data.qrDataUrl,
          loginUrl: json.data.loginUrl,
          expiresAt: json.data.expiresAt,
        });
      } else {
        setDirectLinkState({
          loginUrl: json.data.loginUrl,
          permanentLoginUrl: json.data.permanentLoginUrl,
          expiresAt: json.data.expiresAt,
          expiresInMinutes: json.data.expiresInMinutes,
        });
      }
    } finally {
      setGeneratingAuth(null);
    }
  };

  const filteredBatches = React.useMemo(() => {
    if (!courseId) return activeBatches;
    const matched = activeBatches.filter((b) => b.courseId === courseId);
    return matched.length > 0 ? matched : activeBatches;
  }, [activeBatches, courseId]);

  const hasChargeableChanges =
    fullName.trim() !== student.fullName.trim() ||
    phone.trim() !== student.phone.trim() ||
    courseName.trim() !== student.courseName.trim() ||
    batchName.trim() !== student.batchName.trim() ||
    guardianName.trim() !== (student.guardianName ?? "").trim() ||
    address.trim() !== (student.address ?? "").trim();

  const effectiveEditFeePaise = chargeForStudentEditing ? profileUpdateFeePaise : 0;

  const executeUpdate = async (
    confirmCharge: boolean,
    confirmFeeStartMonthChange = false
  ): Promise<void> => {
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/institute/students/${student.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          phone,
          courseId: courseId || undefined,
          batchId: batchId || undefined,
          courseName,
          batchName,
          guardianName: guardianName || undefined,
          motherName: motherName || undefined,
          guardianPhone: guardianPhone || undefined,
          dob: dob || undefined,
          gender,
          sessionFromDate: sessionFromDate || undefined,
          sessionToDate: sessionToDate || undefined,
          feeStartMonth: feeStartMonth !== savedFeeStartMonth ? feeStartMonth : undefined,
          confirmFeeStartMonthChange,
          qualification: qualification || undefined,
          idProofType: idProofType || undefined,
          idProofNumber: idProofNumber || undefined,
          address: address || undefined,
          ...(photoDirty ? { photoDataUrl } : {}),
          confirmCharge,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { student: StudentRecord };
        error?: { code?: string; message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        if (
          json.error?.code === "FEE_START_MONTH_CONFIRMATION_REQUIRED" &&
          !confirmFeeStartMonthChange
        ) {
          setShowEditChargeConfirm(false);
          if (window.confirm(json.error.message)) {
            await executeUpdate(confirmCharge, true);
          }
          return;
        }
        setError(json.error?.message ?? "Failed to update student.");
        return;
      }
      setStudent(json.data.student);
      setSessionFromDate(json.data.student.sessionFromDate ?? "");
      setSessionToDate(json.data.student.sessionToDate ?? "");
      const savedMonth = json.data.student.feeStartMonth || savedFeeStartMonth;
      setSavedFeeStartMonth(savedMonth);
      setFeeStartMonth(savedMonth);
      setPhotoDataUrl(
        json.data.student.photoDataUrl || json.data.student.photoUrl || ""
      );
      setPhotoDirty(false);
      setPhotoError(null);
      if (photoInputRef.current) photoInputRef.current.value = "";
      setShowEditChargeConfirm(false);
      setMessage("Student profile updated successfully.");
      router.refresh();
    } catch {
      setError("Could not save the student profile. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleUpdate = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (effectiveEditFeePaise > 0 && hasChargeableChanges) {
      setShowEditChargeConfirm(true);
      return;
    }
    await executeUpdate(false);
  };

  const runAction = async (action: "activate" | "disable" | "reset_password") => {
    setLoading(true);
    setError(null);
    setMessage(null);
    setResetPass(null);
    try {
      const res = await fetch(`/api/institute/students/${student.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          student?: StudentRecord;
          reset?: { studentCode: string; temporaryPassword: string };
        };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setError(json.error?.message ?? "Action failed.");
        return;
      }
      if (json.data?.student) {
        setStudent(json.data.student);
        setMessage(`Student account is now ${json.data.student.status}.`);
      }
      if (json.data?.reset) {
        setResetPass(json.data.reset.temporaryPassword);
        setMessage("Student password reset. Share the temporary password securely.");
      }
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/institute/students/${student.id}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setError(json.error?.message ?? "Failed to delete student.");
        return;
      }
      router.replace("/institute/students");
      router.refresh();
    } finally {
      setLoading(false);
      setConfirmDelete(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSendingMsg(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/institute/students/${student.id}/message`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: msgCategory,
          title: msgTitle,
          message: msgBody,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setError(json.error?.message ?? "Failed to send message.");
        return;
      }
      setMsgTitle("");
      setMsgBody("");
      setMessage("Popup & notification message sent to student portal.");
    } finally {
      setSendingMsg(false);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div
          role="alert"
          className="bg-danger-soft text-danger flex items-start gap-2 rounded-lg border border-red-200 p-3.5 text-sm dark:border-red-800/60"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {message && (
        <div className="bg-success-soft text-success flex items-start gap-2 rounded-lg border border-emerald-200 p-3.5 text-sm dark:border-emerald-800/60">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{message}</span>
        </div>
      )}
      {resetPass && (
        <div className="bg-warning-soft rounded-xl border border-amber-200 p-4 font-mono text-sm dark:border-amber-800/60">
          New Temporary Password:{" "}
          <span className="text-foreground font-bold">{resetPass}</span>
        </div>
      )}

      <div className="border-border bg-surface/60 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5">
        <div className="text-xs">
          <p className="text-foreground font-semibold">Quick Student Actions</p>
          <p className="text-muted">
            Direct fee collection or send welcome message via WhatsApp (opens WhatsApp
            with prefilled text; press Send inside WhatsApp).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            prefetch={false}
            href={`/institute/fees/collect?studentId=${encodeURIComponent(student.id)}`}
            className="bg-primary text-primary-foreground inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold hover:opacity-90"
          >
            <IndianRupee className="h-3.5 w-3.5" aria-hidden="true" />
            Collect Fee
          </Link>
          {(() => {
            const digits = (student.phone ?? "").replace(/\D/g, "");
            if (digits.length < 10) return null;
            const normalized = digits.length === 10 ? `91${digits}` : digits;
            const loginUrl =
              typeof window !== "undefined"
                ? `${window.location.origin}/student/login`
                : "https://certidesk.sbci.online/student/login";
            const welcomeText = [
              `Welcome ${student.fullName} to ${instituteName}!`,
              `Your admission for ${student.courseName} is confirmed.`,
              `Student Name: ${student.fullName}`,
              `Institute: ${instituteName}`,
              `Student ID: ${student.studentCode}`,
              resetPass
                ? `Temporary Password: ${resetPass}`
                : `Temporary Password: (Use your issued temporary password or click Reset Password)`,
              `Student Login URL: ${loginUrl}`,
            ].join("\n");
            return (
              <a
                href={`https://wa.me/${normalized}?text=${encodeURIComponent(welcomeText)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-600 hover:bg-emerald-500/20"
              >
                <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Send Welcome (WhatsApp)
              </a>
            );
          })()}
        </div>
      </div>

      {/* Student QR Code Login & Temporary Direct Login Link */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <QrCode className="text-primary h-4 w-4" aria-hidden="true" />
              Student QR Code Login
            </CardTitle>
            <Button
              type="button"
              size="sm"
              variant="outline"
              loading={generatingAuth === "qr_login"}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => void handleGenerateDirectAuth("qr_login")}
            >
              {qrLoginState ? "Regenerate QR" : "Generate QR"}
            </Button>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <p className="text-muted">
              Scan from any phone to open {student.fullName}&apos;s Student Dashboard
              without typing credentials. Single-use &bull; expires in 15 minutes.
            </p>
            {qrLoginState && (
              <div className="bg-surface border-border flex flex-col items-center gap-2 rounded-xl border p-4 text-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrLoginState.qrDataUrl}
                  alt={`QR Login for ${student.fullName}`}
                  className="h-44 w-44 rounded-lg border border-slate-200 bg-white p-1"
                />
                <p className="text-muted font-mono text-[11px]">
                  Expires at: {new Date(qrLoginState.expiresAt).toLocaleTimeString()}
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Link2 className="text-primary h-4 w-4" aria-hidden="true" />
              Temporary Direct Login Link
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <p className="text-muted">
              Generate a single-use direct login link for {student.fullName} and share it
              on WhatsApp.
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-40">
                <Select
                  label="Link Expiry"
                  value={linkExpiryMinutes}
                  onChange={(e) => setLinkExpiryMinutes(e.target.value)}
                  options={[
                    { label: "1 Hour", value: "60" },
                    { label: "6 Hours", value: "360" },
                    { label: "24 Hours", value: "1440" },
                    { label: "72 Hours", value: "4320" },
                  ]}
                />
              </div>
              <Button
                type="button"
                size="sm"
                loading={generatingAuth === "direct_login"}
                onClick={() => void handleGenerateDirectAuth("direct_login")}
              >
                Generate Direct Link
              </Button>
            </div>

            {directLinkState && (
              <div className="bg-surface border-border space-y-2 rounded-xl border p-3">
                <p className="text-foreground font-semibold">
                  Single-Use Direct Login Link (Expires{" "}
                  {new Date(directLinkState.expiresAt).toLocaleString()}):
                </p>
                <p className="text-primary font-mono text-[11px] break-all">
                  {directLinkState.loginUrl}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    leftIcon={<Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() =>
                      void navigator.clipboard.writeText(directLinkState.loginUrl)
                    }
                  >
                    Copy Link
                  </Button>
                  <a
                    href={`https://wa.me/${student.phone.replace(/\D+/g, "")}?text=${encodeURIComponent(
                      `Hello ${student.fullName},\n\nUse this one-time quick login link to open your ${instituteName} Student Portal:\n${directLinkState.loginUrl}\n\nPermanent Student Login URL (with Student ID ${student.studentCode}):\n${directLinkState.permanentLoginUrl}`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    Send on WhatsApp
                  </a>
                </div>
                <p className="text-muted pt-1 text-[11px]">
                  Permanent Login URL:{" "}
                  <span className="font-mono">{directLinkState.permanentLoginUrl}</span>
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>
              Student Profile (Update Fee: ₹{(profileUpdateFeePaise / 100).toFixed(2)})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleUpdate} className="space-y-4">
              <div className="border-border bg-surface/50 flex flex-wrap items-center gap-4 rounded-xl border p-3.5">
                <div className="border-border bg-background flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border">
                  {photoDataUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={photoDataUrl}
                      alt={fullName || student.fullName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-muted text-xl font-bold">
                      {(fullName || student.fullName).slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="min-w-[200px] flex-1 space-y-1.5">
                  <label className="text-foreground block text-xs font-semibold">
                    Student Image{" "}
                    <span className="text-muted font-normal">
                      (Free to update • Max 100 KB)
                    </span>
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoChange}
                      className="border-border bg-background text-foreground file:bg-surface block w-full max-w-xs rounded-lg border px-2.5 py-1.5 text-xs file:mr-2.5 file:rounded-md file:border-0 file:px-2.5 file:py-1 file:text-xs file:font-medium"
                    />
                    {photoDataUrl ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setPhotoDataUrl("");
                          setPhotoDirty(true);
                          setPhotoError(null);
                          if (photoInputRef.current) photoInputRef.current.value = "";
                        }}
                      >
                        Remove
                      </Button>
                    ) : null}
                  </div>
                  {photoError ? (
                    <p className="text-danger text-xs">{photoError}</p>
                  ) : photoDirty ? (
                    <p className="text-primary text-xs">
                      Photo updated — click &ldquo;Save Changes&rdquo; below to apply.
                    </p>
                  ) : null}
                </div>
              </div>
              <Input
                label="Full Name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="Father / Guardian Name"
                  value={guardianName}
                  onChange={(e) => setGuardianName(e.target.value)}
                />
                <Input
                  label="Mother Name"
                  value={motherName}
                  onChange={(e) => setMotherName(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="Guardian Phone"
                  value={guardianPhone}
                  onChange={(e) => setGuardianPhone(e.target.value)}
                />
                <Input
                  label="Date of Birth"
                  type="date"
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="text-foreground mb-1 block text-xs font-medium">
                    Gender
                  </label>
                  <select
                    value={gender}
                    onChange={(e) =>
                      setGender(e.target.value as "male" | "female" | "other")
                    }
                    className="border-border bg-surface text-foreground focus:border-primary w-full rounded-lg border px-3 py-2 text-xs focus:outline-none"
                  >
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <Input
                  label="Qualification"
                  value={qualification}
                  onChange={(e) => setQualification(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input
                    label="Session From"
                    type="date"
                    value={sessionFromDate}
                    onChange={(e) => setSessionFromDate(e.target.value)}
                  />
                  <Input
                    label="Session To"
                    type="date"
                    value={sessionToDate}
                    onChange={(e) => setSessionToDate(e.target.value)}
                  />
                </div>
              </div>
              <Input
                label="Fee Start Month"
                type="month"
                min="1000-01"
                max="9999-12"
                value={feeStartMonth}
                onChange={(e) => setFeeStartMonth(e.target.value)}
                required
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="ID Proof Type"
                  value={idProofType}
                  onChange={(e) => setIdProofType(e.target.value)}
                  placeholder="e.g. Aadhaar, PAN"
                />
                <Input
                  label="ID Proof Number"
                  value={idProofNumber}
                  onChange={(e) => setIdProofNumber(e.target.value)}
                />
              </div>
              <Input
                label="Address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input label="Email (Read-Only)" value={student.email} disabled />
                <Input
                  label="Phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {activeCourses.length > 0 ? (
                  <>
                    <Select
                      label="Course"
                      value={courseId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setCourseId(nextId);
                        const c = activeCourses.find((item) => item.id === nextId);
                        if (c) setCourseName(c.name);
                        const nextBatches = activeBatches.filter(
                          (b) => b.courseId === nextId
                        );
                        const firstBatch = nextBatches[0] ?? activeBatches[0];
                        if (firstBatch && student.studentType !== "certificate_only") {
                          setBatchId(firstBatch.id);
                          setBatchName(firstBatch.name);
                        }
                      }}
                      options={[
                        ...(courseId ? [] : [{ label: courseName, value: "" }]),
                        ...activeCourses.map((c) => ({
                          label: `${c.name} (${c.code})`,
                          value: c.id,
                        })),
                      ]}
                    />
                    {student.studentType !== "certificate_only" && (
                      <Select
                        label="Batch & Timing"
                        value={batchId}
                        onChange={(e) => {
                          const nextBatchId = e.target.value;
                          setBatchId(nextBatchId);
                          const b = activeBatches.find((item) => item.id === nextBatchId);
                          if (b) setBatchName(b.name);
                        }}
                        options={[
                          ...(batchId ? [] : [{ label: batchName, value: "" }]),
                          ...filteredBatches.map((b) => ({
                            label: `${b.name} (${b.timing})`,
                            value: b.id,
                          })),
                        ]}
                      />
                    )}
                  </>
                ) : (
                  <>
                    <Input
                      label="Course Name"
                      value={courseName}
                      onChange={(e) => setCourseName(e.target.value)}
                      required
                    />
                    {student.studentType !== "certificate_only" && (
                      <Input
                        label="Batch Name"
                        value={batchName}
                        onChange={(e) => setBatchName(e.target.value)}
                        required
                      />
                    )}
                  </>
                )}
              </div>
              <Button type="submit" loading={loading}>
                {effectiveEditFeePaise > 0 && hasChargeableChanges
                  ? `Update Profile (₹${(effectiveEditFeePaise / 100).toFixed(2)})`
                  : "Save Changes (Free)"}
              </Button>
            </form>

            {showEditChargeConfirm && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                <div className="border-border bg-card w-full max-w-md space-y-4 rounded-xl border p-6 shadow-xl">
                  <h3 className="text-foreground text-base font-bold">
                    Confirm Student Profile Edit Charge
                  </h3>
                  <p className="text-muted text-xs">
                    Updating core student details incurs an edit charge of{" "}
                    <strong className="text-foreground">
                      ₹{(effectiveEditFeePaise / 100).toFixed(2)}
                    </strong>{" "}
                    from your institute wallet. Existing fees, attendance, marks, and
                    issued documents will remain preserved.
                  </p>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={loading}
                      onClick={() => setShowEditChargeConfirm(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      loading={loading}
                      onClick={() => void executeUpdate(true)}
                    >
                      Confirm &amp; Deduct ₹{(effectiveEditFeePaise / 100).toFixed(2)}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card id="account-access" className="scroll-mt-24 lg:col-span-5">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Account Access</CardTitle>
              <Badge variant={student.status === "active" ? "success" : "danger"}>
                {student.status}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="border-border bg-surface rounded-xl border p-4 font-mono text-xs">
              Student ID: <span className="font-semibold">{student.studentCode}</span>
            </div>
            <div className="flex flex-col gap-2.5">
              {student.status === "active" ? (
                <Button
                  variant="destructive"
                  loading={loading}
                  leftIcon={<ShieldAlert className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => runAction("disable")}
                >
                  Disable Student Account
                </Button>
              ) : (
                <Button
                  variant="primary"
                  loading={loading}
                  onClick={() => runAction("activate")}
                >
                  Activate Student Account
                </Button>
              )}
              <Button
                variant="outline"
                loading={loading}
                leftIcon={<KeyRound className="h-4 w-4" aria-hidden="true" />}
                onClick={() => runAction("reset_password")}
              >
                Reset Student Password
              </Button>
              {!confirmDelete ? (
                <Button
                  variant="outline"
                  loading={loading}
                  leftIcon={<Trash2 className="text-danger h-4 w-4" aria-hidden="true" />}
                  onClick={() => setConfirmDelete(true)}
                >
                  Delete Student Permanently
                </Button>
              ) : (
                <div className="bg-danger-soft space-y-2 rounded-xl border border-red-200 p-3 dark:border-red-800/60">
                  <p className="text-danger text-xs font-semibold">
                    Confirm deleting {student.fullName} ({student.studentCode})?
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="destructive"
                      size="sm"
                      loading={loading}
                      onClick={() => void handleDelete()}
                    >
                      Yes, Delete
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setConfirmDelete(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
              <div className="border-border flex flex-wrap gap-2 border-t pt-3">
                <Link
                  prefetch={false}
                  href="/institute/marksheets"
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  Add / Edit Marksheet
                </Link>
                <Link
                  prefetch={false}
                  href="/institute/certificates"
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  Issue / Manage Certificate
                </Link>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bell className="text-primary h-4 w-4" aria-hidden="true" />
            Send Custom Popup &amp; Notification to {student.fullName}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSendMessage} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Select
                label="Message Category"
                value={msgCategory}
                onChange={(e) => {
                  const nextCategory = e.target.value as
                    "announcement" | "fee_reminder" | "exam_notice" | "urgent";
                  setMsgCategory(nextCategory);
                  const tpl = getTemplateForCategory(nextCategory);
                  setMsgTitle(tpl.title);
                  setMsgBody(tpl.message);
                }}
                options={[
                  { label: "Announcement", value: "announcement" },
                  { label: "Fee Reminder", value: "fee_reminder" },
                  { label: "Exam Notice", value: "exam_notice" },
                  { label: "Urgent Alert", value: "urgent" },
                ]}
              />
              <div className="sm:col-span-2">
                <Input
                  label="Popup / Notification Title"
                  placeholder="e.g. Monthly Fee Reminder or Document Verification"
                  value={msgTitle}
                  onChange={(e) => setMsgTitle(e.target.value)}
                  required
                />
              </div>
            </div>
            <Textarea
              label="Message Content"
              rows={3}
              placeholder="Write the message to display as a popup & notification in the student portal..."
              value={msgBody}
              onChange={(e) => setMsgBody(e.target.value)}
              required
            />
            <Button
              type="submit"
              loading={sendingMsg}
              leftIcon={<Send className="h-4 w-4" aria-hidden="true" />}
            >
              Send Popup &amp; Notification
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
