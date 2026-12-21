"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Download,
  ExternalLink,
  Printer,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Awards } from "@/components/ui/award";
import { useActionFeedback } from "@/components/ui/action-feedback-provider";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { computeCourseCountdown } from "@/lib/utils/course-countdown";
import type { CertificateRecord } from "@/types/academic";
import { ROYAL_ACADEMIC_KEY, ROYAL_ACADEMIC_NAME } from "@/lib/pdf/royal-academic";
import type { StudentRecord } from "@/types/domain";
import { CertificatePrintExport } from "./certificate-print-export";

export function CertificatesClient({
  students,
  initialCertificates,
  certificateFeePaise,
  earlyCertificateChargeEnabled = true,
  earlyCertificateChargePaise = 100000,
  earlyCertificateDisabledPolicy = "free",
  canIssue,
  defaultStudentId,
  activeTemplate,
  canExportPress,
}: {
  students: StudentRecord[];
  initialCertificates: CertificateRecord[];
  certificateFeePaise: number;
  earlyCertificateChargeEnabled?: boolean;
  earlyCertificateChargePaise?: number;
  earlyCertificateDisabledPolicy?: "block" | "free";
  canIssue: boolean;
  defaultStudentId?: string | undefined;
  activeTemplate: { name: string; version: number };
  canExportPress: boolean;
}) {
  const { confirm, runWithBanner } = useActionFeedback();
  const [certificates, setCertificates] = React.useState(initialCertificates);
  const [studentId, setStudentId] = React.useState(
    defaultStudentId || students[0]?.id || ""
  );
  const [grade, setGrade] = React.useState("A+");
  const [loading, setLoading] = React.useState(false);
  const [selectedCertIds, setSelectedCertIds] = React.useState<string[]>([]);
  const [exportIds, setExportIds] = React.useState<string[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [nowMs, setNowMs] = React.useState(() => Date.now());
  const [earlyWarningStudent, setEarlyWarningStudent] =
    React.useState<StudentRecord | null>(null);

  React.useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const issuedByStudentId = React.useMemo(() => {
    const map = new Map<string, CertificateRecord>();
    for (const c of certificates) {
      if (c.status === "issued" && !map.has(c.studentId)) {
        map.set(c.studentId, c);
      }
    }
    return map;
  }, [certificates]);

  const executeIssue = async (targetStudentId: string, confirmEarlyCharge: boolean) => {
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/institute/certificates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "issue",
          studentId: targetStudentId,
          grade,
          confirmEarlyCharge,
          idempotencyKey: `cert_${targetStudentId}_${Date.now()}`,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { certificate: CertificateRecord };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Failed to issue certificate.");
        return;
      }
      setEarlyWarningStudent(null);
      setCertificates((prev) => [json.data!.certificate, ...prev]);
      setMessage(
        `Certificate ${json.data.certificate.certificateNumber} issued (Verification ID: ${json.data.certificate.verificationId}).`
      );
    } finally {
      setLoading(false);
    }
  };

  const triggerIssueForStudent = (targetStudentId: string) => {
    const target = students.find((s) => s.id === targetStudentId);
    if (!target) return;
    const existing = issuedByStudentId.get(target.id);
    if (existing) {
      setError(
        `Certificate ${existing.certificateNumber} is already issued for ${target.fullName}.`
      );
      return;
    }
    const cd = computeCourseCountdown(target, nowMs);
    const isEarly = cd.hasValidEndDate && !cd.isCompleted;
    if (isEarly) {
      if (!earlyCertificateChargeEnabled && earlyCertificateDisabledPolicy === "block") {
        setError(`Early issuance is blocked until course completion (${cd.endDate}).`);
        return;
      }
      setStudentId(target.id);
      setEarlyWarningStudent(target);
      return;
    }
    void executeIssue(target.id, false);
  };

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    triggerIssueForStudent(studentId);
  };

  const handleRevoke = async (certificateId: string) => {
    const resConfirm = await confirm({
      title: "Revoke Certificate?",
      description:
        "This certificate will be marked revoked on the public verification portal.",
      confirmLabel: "Revoke Certificate",
      tone: "destructive",
      requireReason: true,
      reasonLabel: "Revocation Reason",
      reasonPlaceholder: "Revoked by institute administrator",
    });
    if (!resConfirm.confirmed) return;

    setLoading(true);
    setError(null);
    try {
      await runWithBanner({
        title: "Revoking certificate",
        successTitle: "Certificate revoked",
        tone: "warning",
        task: async () => {
          const res = await fetch("/api/institute/certificates", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "revoke",
              certificateId,
              reason: resConfirm.reason,
            }),
          });
          const json = (await res.json()) as {
            ok: boolean;
            data?: { certificate: CertificateRecord };
            error?: { message?: string };
          };
          if (!res.ok || !json.ok || !json.data) {
            throw new Error(json.error?.message ?? "Failed to revoke certificate.");
          }
          setCertificates((prev) =>
            prev.map((c) => (c.id === certificateId ? json.data!.certificate : c))
          );
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to revoke certificate.");
    } finally {
      setLoading(false);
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

      <Card>
        <CardHeader>
          <CardTitle>
            Student Course Completion &amp; Certificate Eligibility ({students.length})
          </CardTitle>
          <p className="text-muted text-xs">
            Live countdown calculated from saved course session dates. Early issuance
            before completion incurs{" "}
            {earlyCertificateChargeEnabled
              ? `₹${(earlyCertificateChargePaise / 100).toFixed(2)}`
              : earlyCertificateDisabledPolicy === "block"
                ? "blocked by Super Admin policy"
                : "₹0 (free)"}
            .
          </p>
        </CardHeader>
        <CardContent>
          {students.length === 0 ? (
            <p className="text-muted py-4 text-center text-sm">
              No students admitted yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead className="border-border bg-surface text-muted border-b uppercase">
                  <tr>
                    <th className="px-3 py-2.5">Student</th>
                    <th className="px-3 py-2.5">Course &amp; Batch</th>
                    <th className="px-3 py-2.5">Session Dates</th>
                    <th className="px-3 py-2.5">Remaining Countdown</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-border divide-y">
                  {students.map((stu) => {
                    const issuedCert = issuedByStudentId.get(stu.id);
                    const cd = computeCourseCountdown(stu, nowMs);
                    const photo =
                      (stu as { photoUrl?: string | null; photoDataUrl?: string | null })
                        .photoUrl ??
                      (stu as { photoDataUrl?: string | null }).photoDataUrl;
                    return (
                      <tr key={stu.id} className="hover:bg-surface/60">
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2.5">
                            {photo ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={photo}
                                alt={stu.fullName}
                                className="h-9 w-9 rounded-full border object-cover"
                              />
                            ) : (
                              <div className="bg-surface text-muted flex h-9 w-9 items-center justify-center rounded-full border text-[11px] font-bold">
                                {stu.fullName.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <div>
                              <p className="text-foreground font-semibold">
                                {stu.fullName}
                              </p>
                              <p className="text-muted font-mono text-[11px]">
                                {stu.studentCode}
                              </p>
                              {!photo && !issuedCert && (
                                <p className="text-xs text-amber-700 dark:text-amber-300">
                                  No profile photo
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="text-foreground font-medium">{stu.courseName}</p>
                          <p className="text-muted text-[11px]">{stu.batchName}</p>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px]">
                          <div>
                            Adm: {stu.admissionDate ?? stu.createdAt.slice(0, 10)}
                          </div>
                          <div>
                            {cd.startDate ?? "—"} &rarr; {cd.endDate ?? "—"}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono font-semibold tabular-nums">
                          {cd.isCompleted ? (
                            <span className="text-emerald-600">0d 0h 0m 0s (Ready)</span>
                          ) : (
                            <span className="text-amber-600">
                              {cd.days}d {cd.hours}h {cd.minutes}m {cd.seconds}s
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          {issuedCert ? (
                            <Badge variant="success">Issued</Badge>
                          ) : cd.isCompleted ? (
                            <Badge variant="outline">Eligible</Badge>
                          ) : (
                            <Badge variant="warning">In Progress</Badge>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {issuedCert ? (
                            <a
                              href={`/api/institute/certificates/${issuedCert.id}/pdf`}
                              download
                              className={buttonVariants({
                                variant: "outline",
                                size: "sm",
                              })}
                            >
                              <Download className="mr-1 h-3.5 w-3.5" />
                              Download PDF
                            </a>
                          ) : (
                            canIssue && (
                              <Button
                                type="button"
                                size="sm"
                                variant={cd.isCompleted ? "primary" : "outline"}
                                disabled={loading}
                                onClick={() => triggerIssueForStudent(stu.id)}
                              >
                                <Award className="mr-1 h-3.5 w-3.5" />
                                Issue Certificate
                              </Button>
                            )
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {earlyWarningStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="border-border bg-card w-full max-w-md space-y-4 rounded-xl border p-6 shadow-xl">
            {(() => {
              const cd = computeCourseCountdown(earlyWarningStudent, nowMs);
              const chargePaise = earlyCertificateChargeEnabled
                ? earlyCertificateChargePaise
                : 0;
              const photo =
                (
                  earlyWarningStudent as {
                    photoUrl?: string | null;
                    photoDataUrl?: string | null;
                  }
                ).photoUrl ??
                (earlyWarningStudent as { photoDataUrl?: string | null }).photoDataUrl;
              return (
                <>
                  <div className="flex items-center justify-between border-b pb-3">
                    <div>
                      <h3 className="text-base font-bold text-amber-700">
                        Early Certificate Generation Warning
                      </h3>
                      <p className="text-muted text-xs">
                        Course duration has not completed yet.
                      </p>
                    </div>
                    {photo && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={photo}
                        alt={earlyWarningStudent.fullName}
                        className="h-12 w-12 rounded-lg border object-cover"
                      />
                    )}
                  </div>
                  <div className="bg-surface border-border space-y-1.5 rounded-lg border p-3 text-xs">
                    <div className="flex justify-between">
                      <span className="text-muted">Student</span>
                      <strong>{earlyWarningStudent.fullName}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Course</span>
                      <strong>{earlyWarningStudent.courseName}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Normal Eligibility Date</span>
                      <strong className="font-mono">{cd.endDate ?? "—"}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Remaining Time</span>
                      <strong className="font-mono text-amber-700">
                        {cd.days}d {cd.hours}h {cd.minutes}m {cd.seconds}s
                      </strong>
                    </div>
                    <div className="border-border flex justify-between border-t pt-1.5 text-sm font-bold">
                      <span>Early Issuance Wallet Charge</span>
                      <span className="text-rose-700 tabular-nums">
                        ₹{(chargePaise / 100).toFixed(2)}
                      </span>
                    </div>
                  </div>
                  <p className="text-muted text-xs">
                    {chargePaise > 0
                      ? `Generating before ${cd.endDate} will immediately deduct ₹${(chargePaise / 100).toFixed(2)} from your institute wallet.`
                      : "Early issuance is allowed free under current Super Admin policy."}
                  </p>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={loading}
                      onClick={() => setEarlyWarningStudent(null)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      loading={loading}
                      onClick={() => void executeIssue(earlyWarningStudent.id, true)}
                    >
                      Generate Anyway
                    </Button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {canIssue && (
          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle>Generate Certificate</CardTitle>
              <p className="text-muted text-xs">
                Pricing Policy:{" "}
                {certificateFeePaise === 0
                  ? "Included (₹0)"
                  : `₹${(certificateFeePaise / 100).toFixed(2)} per certificate`}
              </p>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleIssue} className="space-y-4">
                <Select
                  label="Select Student"
                  value={studentId}
                  onChange={(e) => setStudentId(e.target.value)}
                  options={
                    students.length > 0
                      ? students.map((s) => ({
                          label: `${s.fullName} (${s.courseName})${s.photoUrl?.trim() || s.photoDataUrl?.trim() ? "" : " · No profile photo"}`,
                          value: s.id,
                        }))
                      : [{ label: "Admit a student first", value: "" }]
                  }
                  required
                />
                <div className="rounded-lg border p-3 text-sm">
                  <p className="text-muted text-xs">Global active template</p>
                  <p className="font-medium">
                    {activeTemplate.name} · v{activeTemplate.version}
                  </p>
                </div>
                <Input
                  label="Fallback grade / distinction"
                  value={grade}
                  onChange={(e) => setGrade(e.target.value)}
                  required
                />
                <Button
                  type="submit"
                  fullWidth
                  loading={loading}
                  disabled={students.length === 0}
                >
                  <Award className="h-4 w-4" aria-hidden="true" />
                  Issue Certificate
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        <Card className={canIssue ? "lg:col-span-7" : "lg:col-span-12"}>
          <CardHeader className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>Certificate Registry ({certificates.length})</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              {exportIds.length > 0 && (
                <CertificatePrintExport
                  ids={exportIds}
                  onClose={() => setExportIds([])}
                />
              )}
              {canExportPress && selectedCertIds.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setExportIds(selectedCertIds)}
                >
                  Print export ({selectedCertIds.length})
                </Button>
              )}
              {selectedCertIds.length > 0 ? (
                <a
                  href={`/api/institute/certificates/${selectedCertIds[0]}/pdf?bulkIds=${encodeURIComponent(
                    selectedCertIds.join(",")
                  )}`}
                  className={buttonVariants({ variant: "primary", size: "sm" })}
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Bulk PDF ({selectedCertIds.length})
                </a>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Printer className="h-4 w-4" aria-hidden="true" />}
                onClick={() => window.print()}
              >
                Print Registry
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {certificates.length === 0 ? (
              <p className="text-muted text-sm">No certificates issued yet.</p>
            ) : (
              <div className="space-y-3">
                {certificates.map((cert) => (
                  <div
                    key={cert.id}
                    className="border-border flex flex-col justify-between gap-3 rounded-xl border p-4 sm:flex-row sm:items-center"
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${cert.certificateNumber}`}
                        checked={selectedCertIds.includes(cert.id)}
                        onChange={(e) =>
                          setSelectedCertIds((prev) =>
                            e.target.checked
                              ? [...prev, cert.id]
                              : prev.filter((id) => id !== cert.id)
                          )
                        }
                        className="mt-1"
                      />
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-foreground font-mono text-xs font-semibold">
                            {cert.certificateNumber}
                          </span>
                          <Badge
                            variant={cert.status === "issued" ? "success" : "danger"}
                          >
                            {cert.status}
                          </Badge>
                        </div>
                        <p className="text-foreground mt-1 text-sm font-medium">
                          {cert.studentName} &bull; {cert.courseName}
                          {cert.grade ? ` (${cert.grade})` : ""}
                        </p>
                        <p className="text-muted font-mono text-xs">
                          Verification ID: {cert.verificationId} &bull; Template:{" "}
                          {cert.templateVersion
                            ? `${cert.templateVersion.name || cert.templateVersion.templateId} · v${cert.templateVersion.version}`
                            : cert.templateId === ROYAL_ACADEMIC_KEY
                              ? ROYAL_ACADEMIC_NAME
                              : cert.templateId}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {cert.status === "issued" && (
                        <div className="hidden sm:block">
                          <Awards
                            variant="stamp"
                            title="CERTIDESK VERIFIED"
                            subtitle={cert.instituteName}
                            recipient={cert.studentName}
                            date={cert.issuedAt.slice(0, 10)}
                            className="h-20 w-20 scale-90"
                            showIcon={false}
                          />
                        </div>
                      )}
                      <a
                        href={`/api/institute/certificates/${cert.id}/pdf?download=1`}
                        className={buttonVariants({ variant: "primary", size: "sm" })}
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Download PDF
                      </a>
                      <a
                        href={`/api/institute/certificates/${cert.id}/pdf?format=html`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                      >
                        <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                        Print
                      </a>
                      {canExportPress && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setExportIds([cert.id])}
                        >
                          Print export
                        </Button>
                      )}
                      <Link
                        prefetch={false}
                        href={`/verify/${cert.verificationId}`}
                        target="_blank"
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                      >
                        Verify
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                      {canIssue && cert.status === "issued" && (
                        <Button
                          variant="destructive"
                          size="sm"
                          loading={loading}
                          onClick={() => handleRevoke(cert.id)}
                        >
                          Revoke
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
