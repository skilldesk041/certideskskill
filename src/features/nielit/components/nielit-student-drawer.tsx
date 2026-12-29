"use client";

import * as React from "react";
import Link from "next/link";
import {
  Download,
  ExternalLink,
  FileText,
  IndianRupee,
  Pencil,
  PhoneCall,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
  Upload,
  User,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  NIELIT_ADMIT_CARD_STATUSES,
  NIELIT_APPLICATION_FEE_STATUSES,
  NIELIT_APPLICATION_STATUSES,
  NIELIT_CERTIFICATE_STATUSES,
  NIELIT_COURSE_TYPES,
  NIELIT_EXAM_MONTHS,
  NIELIT_RESULT_STATUSES,
  formatExamMonthYear,
} from "@/lib/nielit/constants";
import type {
  NielitAdmitCardStatus,
  NielitApplicationFeeStatus,
  NielitApplicationRecord,
  NielitApplicationStatus,
  NielitAttachmentKind,
  NielitCertificateStatus,
  NielitCourseType,
  NielitResultStatus,
  NielitStudentDetailResponse,
} from "@/types/nielit";
import { AddFollowUpModal } from "@/features/finance/components/add-follow-up-modal";

interface ProfileFormState {
  candidateId: string;
  registrationNumber: string;
  registrationDate: string;
  registrationValidity: string;
  registeredEmail: string;
  registeredMobile: string;
  apaarId: string;
  rollNumber: string;
  aadhaarLinkedMobile: string;
  category: string;
  fatherName: string;
  motherName: string;
  qualification: string;
  address: string;
  notes: string;
}

interface ApplicationFormState {
  courseType: NielitCourseType;
  applicationNumber: string;
  formFillingDate: string;
  submissionDate: string;
  examMonth: string;
  examYear: string;
  transactionId: string;
  applicationFeeStatus: NielitApplicationFeeStatus;
  remarks: string;
  formStatus: NielitApplicationStatus;
  rollNumber: string;
  examinationDate: string;
  examCentre: string;
  admitCardStatus: NielitAdmitCardStatus;
  resultDate: string;
  resultStatus: NielitResultStatus;
  gradeOrMarks: string;
  certificateStatus: NielitCertificateStatus;
}

function emptyProfileForm(detail: NielitStudentDetailResponse | null): ProfileFormState {
  return {
    candidateId: detail?.profile?.candidateId ?? "",
    registrationNumber: detail?.profile?.registrationNumber ?? "",
    registrationDate: detail?.profile?.registrationDate ?? "",
    registrationValidity: detail?.profile?.registrationValidity ?? "",
    registeredEmail: detail?.profile?.registeredEmail ?? detail?.student.email ?? "",
    registeredMobile: detail?.profile?.registeredMobile ?? detail?.student.phone ?? "",
    apaarId: detail?.profile?.apaarId ?? "",
    rollNumber: detail?.profile?.rollNumber ?? detail?.applications[0]?.rollNumber ?? "",
    aadhaarLinkedMobile: detail?.profile?.aadhaarLinkedMobile ?? "",
    category: detail?.profile?.category ?? "",
    fatherName: detail?.profile?.fatherName ?? detail?.student.guardianName ?? "",
    motherName: detail?.profile?.motherName ?? detail?.student.motherName ?? "",
    qualification: detail?.profile?.qualification ?? "",
    address: detail?.profile?.address ?? detail?.student.address ?? "",
    notes: detail?.profile?.notes ?? "",
  };
}

function applicationToForm(
  app: NielitApplicationRecord | null,
  fallbackCourseType: NielitCourseType
): ApplicationFormState {
  return {
    courseType: app?.courseType ?? fallbackCourseType,
    applicationNumber: app?.applicationNumber ?? "",
    formFillingDate: app?.formFillingDate ?? "",
    submissionDate: app?.submissionDate ?? "",
    examMonth: app?.examMonth ?? "",
    examYear: app?.examYear ? String(app.examYear) : "",
    transactionId: app?.transactionId ?? "",
    applicationFeeStatus: app?.applicationFeeStatus ?? "Pending",
    remarks: app?.remarks ?? "",
    formStatus: app?.formStatus ?? "Not Filled",
    rollNumber: app?.rollNumber ?? "",
    examinationDate: app?.examinationDate ?? "",
    examCentre: app?.examCentre ?? "",
    admitCardStatus: app?.admitCardStatus ?? "Pending",
    resultDate: app?.resultDate ?? "",
    resultStatus: app?.resultStatus ?? "Pending",
    gradeOrMarks: app?.gradeOrMarks ?? "",
    certificateStatus: app?.certificateStatus ?? "Pending",
  };
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <label className="text-muted-foreground mb-1 block text-xs font-medium">
      {children}
    </label>
  );
}

export function NielitStudentDrawer({
  studentId,
  canWrite,
  onClose,
  onDataChanged,
}: {
  studentId: string | null;
  canWrite: boolean;
  onClose: () => void;
  onDataChanged: () => void;
}) {
  const [loading, setLoading] = React.useState(Boolean(studentId));
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<NielitStudentDetailResponse | null>(null);

  const [profileForm, setProfileForm] = React.useState<ProfileFormState>(
    emptyProfileForm(null)
  );
  const [savingProfile, setSavingProfile] = React.useState(false);

  const [selectedAppId, setSelectedAppId] = React.useState<string | "new">("new");
  const [appForm, setAppForm] = React.useState<ApplicationFormState>(
    applicationToForm(null, "CCC")
  );
  const [savingApp, setSavingApp] = React.useState(false);
  const [deletingApp, setDeletingApp] = React.useState(false);
  const [uploadingKind, setUploadingKind] = React.useState<NielitAttachmentKind | null>(
    null
  );

  const [followUpOpen, setFollowUpOpen] = React.useState(false);

  React.useEffect(() => {
    if (!studentId) return;

    let cancelled = false;

    fetch(`/api/institute/nielit-students/${encodeURIComponent(studentId)}`)
      .then(async (res) => {
        const json = (await res.json()) as {
          ok?: boolean;
          data?: NielitStudentDetailResponse;
          error?: { message?: string };
        };
        if (!res.ok || !json.ok || !json.data) {
          throw new Error(json.error?.message ?? "Failed to load student details.");
        }
        return json.data;
      })
      .then((data) => {
        if (cancelled) return;
        setDetail(data);
        setProfileForm(emptyProfileForm(data));
        const latest = data.applications[0] ?? null;
        if (latest) {
          setSelectedAppId(latest.id);
          setAppForm(applicationToForm(latest, data.student.courseType));
        } else {
          setSelectedAppId("new");
          setAppForm(applicationToForm(null, data.student.courseType));
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Failed to load student details."
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [studentId]);

  React.useEffect(() => {
    if (!studentId) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !followUpOpen) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [studentId, followUpOpen, onClose]);

  if (!studentId) return null;

  const selectedApp =
    selectedAppId === "new"
      ? null
      : (detail?.applications.find((a) => a.id === selectedAppId) ?? null);

  function selectApplication(appId: string | "new") {
    if (!detail) return;
    setSelectedAppId(appId);
    setError(null);
    setNotice(null);
    if (appId === "new") {
      setAppForm(applicationToForm(null, detail.student.courseType));
    } else {
      const target = detail.applications.find((a) => a.id === appId) ?? null;
      setAppForm(applicationToForm(target, detail.student.courseType));
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setSavingProfile(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/institute/nielit-students/${encodeURIComponent(detail.student.id)}/profile`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            candidateId: profileForm.candidateId || null,
            registrationNumber: profileForm.registrationNumber || null,
            registrationDate: profileForm.registrationDate || null,
            registrationValidity: profileForm.registrationValidity || null,
            registeredEmail: profileForm.registeredEmail || null,
            registeredMobile: profileForm.registeredMobile || null,
            apaarId: profileForm.apaarId || null,
            rollNumber: profileForm.rollNumber || null,
            aadhaarLinkedMobile: profileForm.aadhaarLinkedMobile || null,
            category: profileForm.category || null,
            fatherName: profileForm.fatherName || null,
            motherName: profileForm.motherName || null,
            qualification: profileForm.qualification || null,
            address: profileForm.address || null,
            notes: profileForm.notes || null,
          }),
        }
      );
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { profile: NielitStudentDetailResponse["profile"] };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Could not save registration details.");
        return;
      }
      setDetail({ ...detail, profile: json.data.profile });
      setNotice("Registration details saved.");
      onDataChanged();
    } catch {
      setError("Network error while saving registration details.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSaveApplication(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setSavingApp(true);
    setError(null);
    setNotice(null);

    const payload = {
      applicationNumber: appForm.applicationNumber || null,
      formFillingDate: appForm.formFillingDate || null,
      submissionDate: appForm.submissionDate || null,
      examMonth: appForm.examMonth || null,
      examYear: appForm.examYear ? Number(appForm.examYear) : null,
      transactionId: appForm.transactionId || null,
      applicationFeeStatus: appForm.applicationFeeStatus,
      remarks: appForm.remarks || null,
      formStatus: appForm.formStatus,
      rollNumber: appForm.rollNumber || null,
      examinationDate: appForm.examinationDate || null,
      examCentre: appForm.examCentre || null,
      admitCardStatus: appForm.admitCardStatus,
      resultDate: appForm.resultDate || null,
      resultStatus: appForm.resultStatus,
      gradeOrMarks: appForm.gradeOrMarks || null,
      certificateStatus: appForm.certificateStatus,
    };

    try {
      const isCreate = selectedAppId === "new";
      const url = isCreate
        ? `/api/institute/nielit-students/${encodeURIComponent(detail.student.id)}/applications`
        : `/api/institute/nielit-students/applications/${encodeURIComponent(selectedAppId)}`;
      const res = await fetch(url, {
        method: isCreate ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isCreate ? { ...payload, courseType: appForm.courseType } : payload
        ),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { application: NielitApplicationRecord };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Could not save application record.");
        return;
      }

      const saved = json.data.application;
      const nextApps = isCreate
        ? [saved, ...detail.applications]
        : detail.applications.map((a) => (a.id === saved.id ? saved : a));
      setDetail({ ...detail, applications: nextApps });
      setSelectedAppId(saved.id);
      setAppForm(applicationToForm(saved, detail.student.courseType));
      setNotice(
        isCreate ? "New application record created." : "Application record updated."
      );
      onDataChanged();
    } catch {
      setError("Network error while saving application record.");
    } finally {
      setSavingApp(false);
    }
  }

  async function handleDeleteApplication() {
    if (!detail || !selectedApp) return;
    if (!window.confirm("Delete this application record? This cannot be undone.")) {
      return;
    }
    setDeletingApp(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/institute/nielit-students/applications/${encodeURIComponent(selectedApp.id)}`,
        { method: "DELETE" }
      );
      const json = (await res.json()) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setError(json.error?.message ?? "Could not delete application record.");
        return;
      }
      const nextApps = detail.applications.filter((a) => a.id !== selectedApp.id);
      setDetail({ ...detail, applications: nextApps });
      const fallback = nextApps[0] ?? null;
      setSelectedAppId(fallback ? fallback.id : "new");
      setAppForm(applicationToForm(fallback, detail.student.courseType));
      setNotice("Application record deleted.");
      onDataChanged();
    } catch {
      setError("Network error while deleting application record.");
    } finally {
      setDeletingApp(false);
    }
  }

  async function handleAttachmentUpload(kind: NielitAttachmentKind, file: File | null) {
    if (!detail || !selectedApp || !file) return;
    setUploadingKind(kind);
    setError(null);
    setNotice(null);
    try {
      const formData = new FormData();
      formData.append("applicationId", selectedApp.id);
      formData.append("kind", kind);
      formData.append("file", file);

      const res = await fetch("/api/institute/nielit-students/attachments", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { application: NielitApplicationRecord };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Could not upload attachment.");
        return;
      }
      const updatedApp = json.data.application;
      setDetail({
        ...detail,
        applications: detail.applications.map((a) =>
          a.id === updatedApp.id ? updatedApp : a
        ),
      });
      setNotice(
        kind === "formReceipt"
          ? "Form receipt uploaded securely."
          : "Admit card uploaded securely."
      );
      onDataChanged();
    } catch {
      setError("Network error while uploading attachment.");
    } finally {
      setUploadingKind(null);
    }
  }

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="NIELIT Student Details"
        className="border-border bg-background fixed inset-y-0 right-0 z-50 flex w-full max-w-2xl flex-col border-l shadow-2xl"
      >
        <div className="border-border bg-card flex items-center justify-between border-b px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-foreground truncate text-base font-bold">
              {detail?.student.fullName ?? "NIELIT Student Details"}
            </h2>
            {detail ? (
              <p className="text-muted-foreground mt-0.5 text-xs">
                {detail.student.studentCode} • {detail.student.courseType} •{" "}
                {detail.student.batchName}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="text-muted-foreground hover:bg-surface hover:text-foreground rounded-lg p-1.5 transition"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="flex items-center justify-center py-20">
              <Spinner size="md" />
            </div>
          ) : !detail ? (
            <div className="text-muted-foreground py-12 text-center text-sm">
              {error ?? "Select a student to view NIELIT details."}
            </div>
          ) : (
            <div className="space-y-5">
              {error ? (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                  {error}
                </div>
              ) : null}
              {notice ? (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
                  {notice}
                </div>
              ) : null}

              {/* Existing Personal Info & Shortcuts */}
              <section className="border-border bg-card rounded-xl border p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <User className="text-primary size-4" />
                    <h3 className="text-sm font-semibold">Student Information</h3>
                    <Badge variant="outline">{detail.student.courseType}</Badge>
                  </div>
                  <Badge
                    variant={detail.student.status === "active" ? "success" : "default"}
                  >
                    {detail.student.status}
                  </Badge>
                </div>

                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
                  <div>
                    <dt className="text-muted-foreground">Student ID</dt>
                    <dd className="font-medium">{detail.student.studentCode}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Date of Birth</dt>
                    <dd className="font-medium">{detail.student.dob || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Mobile</dt>
                    <dd className="font-medium">{detail.student.phone || "—"}</dd>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <dt className="text-muted-foreground">Email</dt>
                    <dd className="truncate font-medium">
                      {detail.student.email || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Admission Date</dt>
                    <dd className="font-medium">{detail.student.admissionDate || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Batch</dt>
                    <dd className="font-medium">{detail.student.batchName || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">APAAR / ABC ID</dt>
                    <dd className="font-mono font-medium">
                      {detail.profile?.apaarId || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Roll Number</dt>
                    <dd className="font-mono font-medium">
                      {detail.profile?.rollNumber ||
                        detail.applications[0]?.rollNumber ||
                        "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Aadhaar-Linked Mobile</dt>
                    <dd className="font-mono font-medium">
                      {detail.profile?.aadhaarLinkedMobile || "—"}
                    </dd>
                  </div>
                </dl>

                <div className="border-border mt-4 flex flex-wrap gap-2 border-t pt-3">
                  <Link
                    href={`/institute/students/${encodeURIComponent(detail.student.id)}`}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    <ExternalLink className="size-3.5" />
                    View Student Profile
                  </Link>
                  <Link
                    href={`/institute/students/${encodeURIComponent(detail.student.id)}/edit`}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    <Pencil className="size-3.5" />
                    Edit Student
                  </Link>
                  <Link
                    href={`/institute/fees/students?student=${encodeURIComponent(detail.student.id)}`}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    <IndianRupee className="size-3.5" />
                    View Fees
                  </Link>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setFollowUpOpen(true)}
                  >
                    <PhoneCall className="size-3.5" />
                    Add Follow-up
                  </Button>
                </div>
              </section>

              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
                <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
                <span>
                  Do not enter or store NIELIT portal passwords, OTPs, or full Aadhaar
                  numbers anywhere in this form.
                </span>
              </div>

              {/* Registration Details */}
              <form
                onSubmit={handleSaveProfile}
                className="border-border bg-card rounded-xl border p-4"
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Registration Details</h3>
                  {canWrite ? (
                    <Button type="submit" size="sm" disabled={savingProfile}>
                      <Save className="size-3.5" />
                      {savingProfile ? "Saving…" : "Save Registration"}
                    </Button>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <FieldLabel>NIELIT Candidate ID</FieldLabel>
                    <Input
                      value={profileForm.candidateId}
                      disabled={!canWrite}
                      onChange={(e) =>
                        setProfileForm((p) => ({ ...p, candidateId: e.target.value }))
                      }
                      placeholder="Optional"
                    />
                  </div>
                  <div>
                    <FieldLabel>Registration Number</FieldLabel>
                    <Input
                      value={profileForm.registrationNumber}
                      disabled={!canWrite}
                      onChange={(e) =>
                        setProfileForm((p) => ({
                          ...p,
                          registrationNumber: e.target.value,
                        }))
                      }
                      placeholder="Optional"
                    />
                  </div>
                  <div>
                    <FieldLabel>Registration Date</FieldLabel>
                    <Input
                      type="date"
                      value={profileForm.registrationDate}
                      disabled={!canWrite}
                      onChange={(e) =>
                        setProfileForm((p) => ({
                          ...p,
                          registrationDate: e.target.value,
                        }))
                      }
                    />
                  </div>
                  <div>
                    <FieldLabel>Registration Validity</FieldLabel>
                    <Input
                      type="date"
                      value={profileForm.registrationValidity}
                      disabled={!canWrite}
                      onChange={(e) =>
                        setProfileForm((p) => ({
                          ...p,
                          registrationValidity: e.target.value,
                        }))
                      }
                    />
                  </div>
                  <div>
                    <FieldLabel>Registered Email</FieldLabel>
                    <Input
                      type="email"
                      value={profileForm.registeredEmail}
                      disabled={!canWrite}
                      onChange={(e) =>
                        setProfileForm((p) => ({
                          ...p,
                          registeredEmail: e.target.value,
                        }))
                      }
                      placeholder="name@example.com"
                    />
                  </div>
                  <div>
                    <FieldLabel>Registered Mobile Number</FieldLabel>
                    <Input
                      value={profileForm.registeredMobile}
                      disabled={!canWrite}
                      onChange={(e) =>
                        setProfileForm((p) => ({
                          ...p,
                          registeredMobile: e.target.value,
                        }))
                      }
                      placeholder="10-digit mobile"
                    />
                  </div>
                  <div>
                    <FieldLabel>APAAR ID / ABC ID</FieldLabel>
                    <Input
                      value={profileForm.apaarId}
                      disabled={!canWrite}
                      onChange={(e) =>
                        setProfileForm((p) => ({
                          ...p,
                          apaarId: e.target.value,
                        }))
                      }
                      placeholder="e.g. 12-digit APAAR ID"
                    />
                  </div>
                  <div>
                    <FieldLabel>Roll Number</FieldLabel>
                    <Input
                      value={profileForm.rollNumber}
                      disabled={!canWrite}
                      onChange={(e) =>
                        setProfileForm((p) => ({
                          ...p,
                          rollNumber: e.target.value,
                        }))
                      }
                      placeholder="Exam / Board roll no."
                    />
                  </div>
                  <div>
                    <FieldLabel>Aadhaar-Linked Mobile Number</FieldLabel>
                    <Input
                      value={profileForm.aadhaarLinkedMobile}
                      disabled={!canWrite}
                      onChange={(e) =>
                        setProfileForm((p) => ({
                          ...p,
                          aadhaarLinkedMobile: e.target.value,
                        }))
                      }
                      placeholder="10-digit linked phone"
                    />
                  </div>
                  <div>
                    <FieldLabel>Category</FieldLabel>
                    <Select
                      value={profileForm.category}
                      disabled={!canWrite}
                      onChange={(e) =>
                        setProfileForm((p) => ({
                          ...p,
                          category: e.target.value,
                        }))
                      }
                      options={[
                        { value: "", label: "Select category" },
                        { value: "General", label: "General" },
                        { value: "OBC", label: "OBC" },
                        { value: "SC", label: "SC" },
                        { value: "ST", label: "ST" },
                        { value: "EWS", label: "EWS" },
                      ]}
                    />
                  </div>
                  <div>
                    <FieldLabel>Father&apos;s Name</FieldLabel>
                    <Input
                      value={profileForm.fatherName}
                      disabled={!canWrite}
                      onChange={(e) =>
                        setProfileForm((p) => ({
                          ...p,
                          fatherName: e.target.value,
                        }))
                      }
                      placeholder="Optional"
                    />
                  </div>
                  <div>
                    <FieldLabel>Mother&apos;s Name</FieldLabel>
                    <Input
                      value={profileForm.motherName}
                      disabled={!canWrite}
                      onChange={(e) =>
                        setProfileForm((p) => ({
                          ...p,
                          motherName: e.target.value,
                        }))
                      }
                      placeholder="Optional"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <FieldLabel>Qualification / Board &amp; Passing Year</FieldLabel>
                    <Input
                      value={profileForm.qualification}
                      disabled={!canWrite}
                      onChange={(e) =>
                        setProfileForm((p) => ({
                          ...p,
                          qualification: e.target.value,
                        }))
                      }
                      placeholder="e.g. 10th UP Board 2023 / 12th CBSE 2025"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <FieldLabel>Address / Pincode</FieldLabel>
                    <Input
                      value={profileForm.address}
                      disabled={!canWrite}
                      onChange={(e) =>
                        setProfileForm((p) => ({
                          ...p,
                          address: e.target.value,
                        }))
                      }
                      placeholder="Village/City, District, State, Pincode"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <FieldLabel>Form / Document Notes</FieldLabel>
                    <Textarea
                      value={profileForm.notes}
                      disabled={!canWrite}
                      onChange={(e) =>
                        setProfileForm((p) => ({
                          ...p,
                          notes: e.target.value,
                        }))
                      }
                      placeholder="Any other saved form details (no passwords, OTPs, or full Aadhaar number)"
                      rows={2}
                    />
                  </div>
                </div>
              </form>

              {/* Application History Switcher */}
              <section className="border-border bg-card rounded-xl border p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">
                      Application History ({detail.applications.length})
                    </h3>
                    <p className="text-muted-foreground text-[11px]">
                      Add a new record for each exam attempt so previous history is
                      preserved.
                    </p>
                  </div>
                  {canWrite ? (
                    <Button
                      type="button"
                      size="sm"
                      variant={selectedAppId === "new" ? "primary" : "outline"}
                      onClick={() => selectApplication("new")}
                    >
                      <Plus className="size-3.5" />
                      New Application
                    </Button>
                  ) : null}
                </div>

                {detail.applications.length > 0 ? (
                  <div className="mb-4 flex flex-wrap gap-2">
                    {detail.applications.map((app, index) => {
                      const active = selectedAppId === app.id;
                      const label =
                        app.applicationNumber ||
                        formatExamMonthYear(app.examMonth, app.examYear) ||
                        `Attempt ${detail.applications.length - index}`;
                      return (
                        <button
                          key={app.id}
                          type="button"
                          onClick={() => selectApplication(app.id)}
                          className={`rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${
                            active
                              ? "border-primary bg-primary/10 text-primary font-semibold"
                              : "border-border bg-background text-foreground hover:bg-surface"
                          }`}
                        >
                          <div>
                            {label} ({app.courseType})
                          </div>
                          <div className="text-muted-foreground text-[10px]">
                            {app.formStatus} • {app.resultStatus}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                {/* Application & Examination Form */}
                <form onSubmit={handleSaveApplication} className="space-y-4">
                  <div className="border-border border-t pt-3">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold tracking-wide uppercase">
                        {selectedAppId === "new"
                          ? "New Application Details"
                          : "Application Details"}
                      </h4>
                      <div className="flex items-center gap-2">
                        {canWrite && selectedApp ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={deletingApp}
                            onClick={handleDeleteApplication}
                            className="text-red-600 hover:bg-red-50 dark:text-red-400"
                          >
                            <Trash2 className="size-3.5" />
                            Delete
                          </Button>
                        ) : null}
                        {canWrite ? (
                          <Button type="submit" size="sm" disabled={savingApp}>
                            <Save className="size-3.5" />
                            {savingApp
                              ? "Saving…"
                              : selectedAppId === "new"
                                ? "Create Application"
                                : "Save Application"}
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {selectedAppId === "new" ? (
                        <div>
                          <FieldLabel>Course Type</FieldLabel>
                          <Select
                            value={appForm.courseType}
                            disabled={!canWrite}
                            onChange={(e) =>
                              setAppForm((p) => ({
                                ...p,
                                courseType: e.target.value as NielitCourseType,
                              }))
                            }
                            options={NIELIT_COURSE_TYPES.map((c) => ({
                              value: c,
                              label: c,
                            }))}
                          />
                        </div>
                      ) : null}

                      <div>
                        <FieldLabel>Application Number</FieldLabel>
                        <Input
                          value={appForm.applicationNumber}
                          disabled={!canWrite}
                          onChange={(e) =>
                            setAppForm((p) => ({
                              ...p,
                              applicationNumber: e.target.value,
                            }))
                          }
                          placeholder="Optional"
                        />
                      </div>

                      <div>
                        <FieldLabel>Form Status</FieldLabel>
                        <Select
                          value={appForm.formStatus}
                          disabled={!canWrite}
                          onChange={(e) =>
                            setAppForm((p) => ({
                              ...p,
                              formStatus: e.target.value as NielitApplicationStatus,
                            }))
                          }
                          options={NIELIT_APPLICATION_STATUSES.map((s) => ({
                            value: s,
                            label: s,
                          }))}
                        />
                      </div>

                      <div>
                        <FieldLabel>Form Filling Date</FieldLabel>
                        <Input
                          type="date"
                          value={appForm.formFillingDate}
                          disabled={!canWrite}
                          onChange={(e) =>
                            setAppForm((p) => ({
                              ...p,
                              formFillingDate: e.target.value,
                            }))
                          }
                        />
                      </div>

                      <div>
                        <FieldLabel>Submission Date</FieldLabel>
                        <Input
                          type="date"
                          value={appForm.submissionDate}
                          disabled={!canWrite}
                          onChange={(e) =>
                            setAppForm((p) => ({
                              ...p,
                              submissionDate: e.target.value,
                            }))
                          }
                        />
                      </div>

                      <div>
                        <FieldLabel>Exam Month</FieldLabel>
                        <Select
                          value={appForm.examMonth}
                          disabled={!canWrite}
                          onChange={(e) =>
                            setAppForm((p) => ({ ...p, examMonth: e.target.value }))
                          }
                          options={[
                            { value: "", label: "Select month" },
                            ...NIELIT_EXAM_MONTHS.map((m) => ({ value: m, label: m })),
                          ]}
                        />
                      </div>

                      <div>
                        <FieldLabel>Exam Year</FieldLabel>
                        <Input
                          type="number"
                          min={2000}
                          max={2100}
                          value={appForm.examYear}
                          disabled={!canWrite}
                          onChange={(e) =>
                            setAppForm((p) => ({ ...p, examYear: e.target.value }))
                          }
                          placeholder="e.g. 2026"
                        />
                      </div>

                      <div>
                        <FieldLabel>Transaction ID</FieldLabel>
                        <Input
                          value={appForm.transactionId}
                          disabled={!canWrite}
                          onChange={(e) =>
                            setAppForm((p) => ({ ...p, transactionId: e.target.value }))
                          }
                          placeholder="Optional"
                        />
                      </div>

                      <div>
                        <FieldLabel>Application Fee Status</FieldLabel>
                        <Select
                          value={appForm.applicationFeeStatus}
                          disabled={!canWrite}
                          onChange={(e) =>
                            setAppForm((p) => ({
                              ...p,
                              applicationFeeStatus: e.target
                                .value as NielitApplicationFeeStatus,
                            }))
                          }
                          options={NIELIT_APPLICATION_FEE_STATUSES.map((s) => ({
                            value: s,
                            label: s,
                          }))}
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <FieldLabel>Remarks</FieldLabel>
                        <Textarea
                          rows={2}
                          value={appForm.remarks}
                          disabled={!canWrite}
                          onChange={(e) =>
                            setAppForm((p) => ({ ...p, remarks: e.target.value }))
                          }
                          placeholder="Optional notes"
                        />
                      </div>

                      {/* Private Form Receipt Attachment */}
                      <div className="sm:col-span-2">
                        <FieldLabel>
                          Form Receipt Attachment (Private, max 5 MB)
                        </FieldLabel>
                        {!selectedApp ? (
                          <p className="text-muted-foreground text-[11px]">
                            Save the application first to upload a form receipt.
                          </p>
                        ) : (
                          <div className="border-border bg-background flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
                            <div className="flex min-w-0 items-center gap-2 text-xs">
                              <FileText className="text-muted-foreground size-4 shrink-0" />
                              <span className="truncate">
                                {selectedApp.formReceiptAttachment?.name ??
                                  "No receipt uploaded"}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              {selectedApp.formReceiptAttachment ? (
                                <a
                                  href={`/api/institute/nielit-students/attachments?applicationId=${encodeURIComponent(selectedApp.id)}&kind=formReceipt`}
                                  className={buttonVariants({
                                    variant: "outline",
                                    size: "sm",
                                  })}
                                >
                                  <Download className="size-3.5" />
                                  Download
                                </a>
                              ) : null}
                              {canWrite ? (
                                <label
                                  className={`${buttonVariants({ variant: "outline", size: "sm" })} cursor-pointer`}
                                >
                                  <Upload className="size-3.5" />
                                  {uploadingKind === "formReceipt"
                                    ? "Uploading…"
                                    : "Upload"}
                                  <input
                                    type="file"
                                    accept=".pdf,.jpg,.jpeg,.png,.webp"
                                    className="sr-only"
                                    disabled={uploadingKind === "formReceipt"}
                                    onChange={(e) => {
                                      const f = e.target.files?.[0] ?? null;
                                      e.target.value = "";
                                      void handleAttachmentUpload("formReceipt", f);
                                    }}
                                  />
                                </label>
                              ) : null}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Examination Details */}
                  <div className="border-border border-t pt-4">
                    <h4 className="mb-3 text-xs font-semibold tracking-wide uppercase">
                      Examination Details
                    </h4>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <FieldLabel>Roll Number</FieldLabel>
                        <Input
                          value={appForm.rollNumber}
                          disabled={!canWrite}
                          onChange={(e) =>
                            setAppForm((p) => ({ ...p, rollNumber: e.target.value }))
                          }
                          placeholder="Optional"
                        />
                      </div>

                      <div>
                        <FieldLabel>Examination Date</FieldLabel>
                        <Input
                          type="date"
                          value={appForm.examinationDate}
                          disabled={!canWrite}
                          onChange={(e) =>
                            setAppForm((p) => ({
                              ...p,
                              examinationDate: e.target.value,
                            }))
                          }
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <FieldLabel>Exam Centre</FieldLabel>
                        <Input
                          value={appForm.examCentre}
                          disabled={!canWrite}
                          onChange={(e) =>
                            setAppForm((p) => ({ ...p, examCentre: e.target.value }))
                          }
                          placeholder="Optional"
                        />
                      </div>

                      <div>
                        <FieldLabel>Admit Card Status</FieldLabel>
                        <Select
                          value={appForm.admitCardStatus}
                          disabled={!canWrite}
                          onChange={(e) =>
                            setAppForm((p) => ({
                              ...p,
                              admitCardStatus: e.target.value as NielitAdmitCardStatus,
                            }))
                          }
                          options={NIELIT_ADMIT_CARD_STATUSES.map((s) => ({
                            value: s,
                            label: s,
                          }))}
                        />
                      </div>

                      <div>
                        <FieldLabel>Result Date</FieldLabel>
                        <Input
                          type="date"
                          value={appForm.resultDate}
                          disabled={!canWrite}
                          onChange={(e) =>
                            setAppForm((p) => ({ ...p, resultDate: e.target.value }))
                          }
                        />
                      </div>

                      <div>
                        <FieldLabel>Result Status</FieldLabel>
                        <Select
                          value={appForm.resultStatus}
                          disabled={!canWrite}
                          onChange={(e) =>
                            setAppForm((p) => ({
                              ...p,
                              resultStatus: e.target.value as NielitResultStatus,
                            }))
                          }
                          options={NIELIT_RESULT_STATUSES.map((s) => ({
                            value: s,
                            label: s,
                          }))}
                        />
                      </div>

                      <div>
                        <FieldLabel>Grade or Marks</FieldLabel>
                        <Input
                          value={appForm.gradeOrMarks}
                          disabled={!canWrite}
                          onChange={(e) =>
                            setAppForm((p) => ({ ...p, gradeOrMarks: e.target.value }))
                          }
                          placeholder="e.g. A / 78%"
                        />
                      </div>

                      <div>
                        <FieldLabel>Certificate Status</FieldLabel>
                        <Select
                          value={appForm.certificateStatus}
                          disabled={!canWrite}
                          onChange={(e) =>
                            setAppForm((p) => ({
                              ...p,
                              certificateStatus: e.target
                                .value as NielitCertificateStatus,
                            }))
                          }
                          options={NIELIT_CERTIFICATE_STATUSES.map((s) => ({
                            value: s,
                            label: s,
                          }))}
                        />
                      </div>

                      {/* Private Admit Card Attachment */}
                      <div className="sm:col-span-2">
                        <FieldLabel>Admit Card Attachment (Private, max 5 MB)</FieldLabel>
                        {!selectedApp ? (
                          <p className="text-muted-foreground text-[11px]">
                            Save the application first to upload an admit card.
                          </p>
                        ) : (
                          <div className="border-border bg-background flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
                            <div className="flex min-w-0 items-center gap-2 text-xs">
                              <FileText className="text-muted-foreground size-4 shrink-0" />
                              <span className="truncate">
                                {selectedApp.admitCardAttachment?.name ??
                                  "No admit card uploaded"}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              {selectedApp.admitCardAttachment ? (
                                <a
                                  href={`/api/institute/nielit-students/attachments?applicationId=${encodeURIComponent(selectedApp.id)}&kind=admitCard`}
                                  className={buttonVariants({
                                    variant: "outline",
                                    size: "sm",
                                  })}
                                >
                                  <Download className="size-3.5" />
                                  Download
                                </a>
                              ) : null}
                              {canWrite ? (
                                <label
                                  className={`${buttonVariants({ variant: "outline", size: "sm" })} cursor-pointer`}
                                >
                                  <Upload className="size-3.5" />
                                  {uploadingKind === "admitCard"
                                    ? "Uploading…"
                                    : "Upload"}
                                  <input
                                    type="file"
                                    accept=".pdf,.jpg,.jpeg,.png,.webp"
                                    className="sr-only"
                                    disabled={uploadingKind === "admitCard"}
                                    onChange={(e) => {
                                      const f = e.target.files?.[0] ?? null;
                                      e.target.value = "";
                                      void handleAttachmentUpload("admitCard", f);
                                    }}
                                  />
                                </label>
                              ) : null}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </form>
              </section>
            </div>
          )}
        </div>
      </aside>

      {detail ? (
        <AddFollowUpModal
          open={followUpOpen}
          onClose={() => setFollowUpOpen(false)}
          onSaved={() => {
            setFollowUpOpen(false);
            setNotice("Follow-up saved.");
          }}
          presetStudent={{
            studentId: detail.student.id,
            studentCode: detail.student.studentCode,
            fullName: detail.student.fullName,
            courseName: detail.student.courseName,
            batchName: detail.student.batchName,
          }}
        />
      ) : null}
    </>
  );
}
