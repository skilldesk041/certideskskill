import Link from "next/link";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { PageContainer } from "@/components/layout";
import { Container } from "@/components/ui/container";
import { Section } from "@/components/ui/section";
import { Badge } from "@/components/ui/badge";
import { Awards } from "@/components/ui/award";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import type { PublicVerificationResult } from "@/services/verification.service";

export function PublicVerificationView({
  verificationId,
  expectedType,
  record,
}: {
  verificationId: string;
  expectedType: "certificate" | "marksheet" | "any";
  record: PublicVerificationResult | null;
}) {
  const isValid = Boolean(record && record.status === "issued");
  const heading =
    record?.documentType === "marksheet" || expectedType === "marksheet"
      ? "Marksheet Verification"
      : "Certificate Verification";

  return (
    <PageContainer>
      <Section spacing="lg" background="surface">
        <Container size="sm">
          <Card elevated>
            <CardHeader className="items-center text-center">
              {record?.instituteLogoUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={record.instituteLogoUrl}
                  alt={record.instituteName}
                  className="mb-2 h-12 w-auto object-contain"
                />
              )}
              <div
                className={`mb-3 flex h-12 w-12 items-center justify-center rounded-full ${
                  isValid ? "bg-success-soft text-success" : "bg-danger-soft text-danger"
                }`}
              >
                {isValid ? (
                  <ShieldCheck className="h-6 w-6" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="h-6 w-6" aria-hidden="true" />
                )}
              </div>
              <Badge
                variant={
                  isValid
                    ? "success"
                    : record?.status === "revoked"
                      ? "danger"
                      : "outline"
                }
              >
                {record
                  ? record.status === "issued"
                    ? "Verified Authentic"
                    : record.documentType === "marksheet"
                      ? "Marksheet Revoked / Invalidated"
                      : "Certificate Revoked"
                  : "Not Found"}
              </Badge>
              <CardTitle className="mt-2 text-2xl">{heading}</CardTitle>
            </CardHeader>

            <CardContent className="space-y-4">
              {!record ? (
                <p className="text-muted text-center text-sm">
                  No {expectedType === "any" ? "document" : expectedType} matched
                  verification ID{" "}
                  <span className="text-foreground font-mono font-semibold">
                    {verificationId}
                  </span>
                  .
                </p>
              ) : (
                <div className="border-border bg-surface space-y-3 rounded-xl border p-4 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-muted text-xs">
                        {record.documentType === "certificate"
                          ? "Certificate No"
                          : "Verification ID"}
                      </p>
                      <p className="font-mono text-xs font-semibold">
                        {record.documentType === "certificate"
                          ? record.certificateNumber
                          : record.verificationId}
                      </p>
                    </div>
                    {record.studentPhotoUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={record.studentPhotoUrl}
                        alt={record.studentName}
                        className="h-14 w-14 rounded-lg border object-cover"
                      />
                    )}
                  </div>

                  <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                    <span className="text-muted">Student Name</span>
                    <span className="text-foreground font-semibold break-words">
                      {record.studentName}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                    <span className="text-muted">Enrollment / Student ID</span>
                    <span className="font-mono text-xs font-medium break-all">
                      {record.studentCode}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                    <span className="text-muted">Course</span>
                    <span className="text-foreground font-medium break-words">
                      {record.courseName}
                    </span>
                  </div>
                  {record.sessionLabel && (
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-muted">Session</span>
                      <span className="text-foreground text-xs font-medium">
                        {record.sessionLabel}
                      </span>
                    </div>
                  )}
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                    <span className="text-muted">Issuing Institute</span>
                    <span className="text-foreground font-medium break-words">
                      {record.instituteName}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                    <span className="text-muted">Issue Date</span>
                    <span className="font-mono text-xs">
                      {record.issuedAt.slice(0, 10)}
                    </span>
                  </div>
                  {record.grade && (
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-muted">Grade</span>
                      <span className="text-foreground font-semibold">
                        {record.grade}
                      </span>
                    </div>
                  )}

                  {record.documentType === "marksheet" && (
                    <>
                      <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                        <span className="text-muted">Examination</span>
                        <span className="text-foreground font-medium break-words">
                          {record.examTitle}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                        <span className="text-muted">Total &amp; Percentage</span>
                        <span className="text-foreground font-semibold tabular-nums">
                          {record.totalObtained} / {record.totalMax} ({record.percentage}
                          %) &bull; {record.result}
                        </span>
                      </div>
                      {/* Mobile stacked cards */}
                      <div className="space-y-2 sm:hidden">
                        {record.marks.map((m, idx) => (
                          <div
                            key={`mob-${m.subjectName}-${idx}`}
                            className="border-border rounded-lg border bg-white p-2.5 text-xs"
                          >
                            <p className="font-semibold text-slate-800">
                              {m.subjectName}
                            </p>
                            <div className="mt-1 flex justify-between text-slate-600">
                              <span>Max: {m.maxMarks}</span>
                              <span className="font-bold text-slate-900">
                                Obtained: {m.obtainedMarks}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                      {/* Desktop table */}
                      <div className="border-border hidden overflow-x-auto rounded-lg border bg-white sm:block">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 text-[10px] text-slate-500 uppercase">
                            <tr>
                              <th className="px-3 py-2">Subject</th>
                              <th className="px-3 py-2 text-right">Max</th>
                              <th className="px-3 py-2 text-right">Obtained</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {record.marks.map((m, idx) => (
                              <tr key={`${m.subjectName}-${idx}`}>
                                <td className="px-3 py-1.5 font-medium text-slate-800">
                                  {m.subjectName}
                                </td>
                                <td className="px-3 py-1.5 text-right tabular-nums">
                                  {m.maxMarks}
                                </td>
                                <td className="px-3 py-1.5 text-right font-semibold tabular-nums">
                                  {m.obtainedMarks}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}

                  {record.status === "revoked" && record.revokeReason && (
                    <div className="border-border text-danger border-t pt-2 text-xs">
                      Revocation Reason: {record.revokeReason}
                    </div>
                  )}

                  <div className="pt-3">
                    <Awards
                      variant="stamp"
                      title={
                        record.status === "issued" ? "CERTIDESK VERIFIED" : "REVOKED"
                      }
                      subtitle={record.instituteName}
                      recipient={record.studentName}
                      date={record.issuedAt.slice(0, 10)}
                    />
                  </div>
                </div>
              )}

              <div className="pt-2 text-center">
                <Link
                  prefetch={false}
                  href="/"
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  Back to CertiDesk Home
                </Link>
              </div>
            </CardContent>
          </Card>
        </Container>
      </Section>
    </PageContainer>
  );
}
