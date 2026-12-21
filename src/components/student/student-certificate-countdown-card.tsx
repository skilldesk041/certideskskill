"use client";

import * as React from "react";
import Link from "next/link";
import {
  Award,
  CheckCircle2,
  Clock,
  ExternalLink,
  IndianRupee,
  Lock,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { computeCourseCountdown } from "@/lib/utils/course-countdown";
import type { CertificateRecord } from "@/types/academic";

interface Props {
  student: {
    id: string;
    studentCode: string;
    fullName: string;
    courseName: string;
    batchName: string;
    photoDataUrl?: string | undefined;
    photoUrl?: string | null | undefined;
    admissionDate?: string | undefined;
    sessionFromDate?: string | undefined;
    sessionToDate?: string | undefined;
    createdAt: string;
  };
  instituteName: string;
  pendingFeePaise: number;
  certificates: CertificateRecord[];
}

export function StudentCertificateCountdownCard({
  student,
  instituteName,
  pendingFeePaise,
  certificates,
}: Props) {
  const [nowMs, setNowMs] = React.useState(() => Date.now());

  React.useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const countdown = React.useMemo(
    () =>
      computeCourseCountdown(
        {
          sessionFromDate: student.sessionFromDate,
          sessionToDate: student.sessionToDate,
          admissionDate: student.admissionDate,
        },
        nowMs
      ),
    [student.sessionFromDate, student.sessionToDate, student.admissionDate, nowMs]
  );

  const issuedCert = certificates.find((c) => c.status === "issued") ?? null;
  const isFeePaid = pendingFeePaise <= 0;
  const isEligible = countdown.isCompleted && isFeePaid;
  const photo = student.photoDataUrl || student.photoUrl || null;
  const initials = student.fullName
    .split(" ")
    .map((p) => p[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const admissionDate = student.admissionDate ?? student.createdAt.slice(0, 10);
  const startDate = student.sessionFromDate ?? admissionDate;
  const endDate = countdown.endDate ?? student.sessionToDate ?? "Not Configured";

  return (
    <Card>
      <CardHeader className="border-border flex flex-row flex-wrap items-center justify-between gap-3 border-b pb-3">
        <div className="flex items-center gap-3">
          {photo ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={photo}
              alt={student.fullName}
              className="h-11 w-11 rounded-full border border-slate-200 object-cover"
            />
          ) : (
            <div className="bg-primary/10 text-primary flex h-11 w-11 items-center justify-center rounded-full text-sm font-bold">
              {initials || "ST"}
            </div>
          )}
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Award className="text-primary h-4 w-4" aria-hidden="true" />
              Course Completion &amp; Certificate Status
            </CardTitle>
            <p className="text-muted text-xs">
              {student.fullName} ({student.studentCode}) &bull; {instituteName}
            </p>
          </div>
        </div>
        {issuedCert ? (
          <Badge variant="success">Certificate Issued</Badge>
        ) : isEligible ? (
          <Badge variant="primary">Certificate Available</Badge>
        ) : countdown.isCompleted && !isFeePaid ? (
          <Badge variant="warning">Fee Pending</Badge>
        ) : (
          <Badge variant="navy">Course In Progress</Badge>
        )}
      </CardHeader>

      <CardContent className="space-y-4 pt-4">
        <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
          <div>
            <p className="text-muted">Enrolled Course</p>
            <p className="text-foreground font-semibold">{student.courseName}</p>
          </div>
          <div>
            <p className="text-muted">Batch</p>
            <p className="text-foreground font-semibold">{student.batchName}</p>
          </div>
          <div>
            <p className="text-muted">Admission Date</p>
            <p className="text-foreground font-mono font-semibold">{admissionDate}</p>
          </div>
          <div>
            <p className="text-muted">Start Date</p>
            <p className="text-foreground font-mono font-semibold">{startDate}</p>
          </div>
          <div>
            <p className="text-muted">Completion Date</p>
            <p className="text-foreground font-mono font-semibold">{endDate}</p>
          </div>
        </div>

        {/* Live Countdown */}
        <div className="bg-background border-border flex flex-col justify-between gap-3 rounded-xl border p-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <Clock className="text-primary h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="text-foreground text-xs font-semibold">
                {countdown.isCompleted
                  ? "Course Duration Completed"
                  : countdown.hasValidEndDate
                    ? "Time Remaining Until Course Completion"
                    : "Course Completion Date Not Set"}
              </p>
              <p className="text-muted text-[11px]">
                {countdown.hasValidEndDate
                  ? `Target completion: ${countdown.endDate}`
                  : "Contact your institute to configure session dates."}
              </p>
            </div>
          </div>
          <div className="font-mono text-base font-bold tracking-tight sm:text-lg">
            {countdown.isCompleted ? (
              <span className="text-success">0d 00h 00m 00s</span>
            ) : (
              <span className="text-primary">
                {`${countdown.days}d ${String(countdown.hours).padStart(2, "0")}h ${String(countdown.minutes).padStart(2, "0")}m ${String(countdown.seconds).padStart(2, "0")}s`}
              </span>
            )}
          </div>
        </div>

        {/* Status Banners & Actions */}
        {issuedCert ? (
          <div className="bg-success-soft flex flex-col justify-between gap-3 rounded-xl border border-emerald-200 p-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-2.5">
              <CheckCircle2
                className="text-success mt-0.5 h-5 w-5 shrink-0"
                aria-hidden="true"
              />
              <div>
                <p className="text-success text-sm font-bold">
                  Congratulations! Your Certificate Has Been Successfully Issued.
                </p>
                <p className="text-foreground mt-0.5 text-xs">
                  Certificate No:{" "}
                  <span className="font-mono font-semibold">
                    {issuedCert.certificateNumber}
                  </span>{" "}
                  &bull; Grade: {issuedCert.grade} &bull; Issued:{" "}
                  {issuedCert.issuedAt.slice(0, 10)}
                </p>
              </div>
            </div>
            <Link
              prefetch={false}
              href={`/verify/${issuedCert.verificationId}`}
              target="_blank"
              className={buttonVariants({ variant: "primary", size: "sm" })}
            >
              View / Download Certificate
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        ) : !isFeePaid ? (
          <div className="bg-warning-soft flex flex-col justify-between gap-3 rounded-xl border border-amber-200 p-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-2.5">
              <Lock className="text-warning mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div>
                <p className="text-warning text-sm font-bold">
                  Pay Your Total Fee to Generate Certificate
                </p>
                <p className="text-foreground mt-0.5 text-xs">
                  Remaining Course Fee:{" "}
                  <span className="font-semibold">
                    ₹{(pendingFeePaise / 100).toFixed(2)}
                  </span>
                  {countdown.isCompleted
                    ? " • Your course duration is complete. Clear your dues to unlock your certificate."
                    : " • Clear your pending fee dues and complete your course duration to unlock your certificate."}
                </p>
              </div>
            </div>
            <Link
              prefetch={false}
              href="/student/fees?pay=1"
              className={buttonVariants({ variant: "primary", size: "sm" })}
            >
              <IndianRupee className="h-3.5 w-3.5" aria-hidden="true" />
              Pay Now
            </Link>
          </div>
        ) : countdown.isCompleted ? (
          <div className="bg-primary-soft/60 flex flex-col justify-between gap-3 rounded-xl border border-blue-200 p-4 sm:flex-row sm:items-center">
            <div>
              <p className="text-primary text-sm font-bold">
                Certificate Available — All Requirements Met
              </p>
              <p className="text-foreground mt-0.5 text-xs">
                Your course duration is complete and your total fee is paid. Your
                institute can now issue your official certificate.
              </p>
            </div>
            <Link
              prefetch={false}
              href="/student/certificates"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              View Certificates
            </Link>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
