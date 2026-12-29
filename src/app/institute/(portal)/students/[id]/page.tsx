import type { Metadata } from "next";
import Image from "next/image";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  Award,
  CalendarCheck2,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  Edit3,
  GraduationCap,
  IndianRupee,
  MessageCircle,
  PhoneCall,
  QrCode,
  TriangleAlert,
  UserRound,
  Wallet,
} from "lucide-react";
import { AuthError, getInstitutePortalSessionUser } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { hasStaffPermission } from "@/lib/security/permissions";
import {
  listStudentStatusHistory,
  listStudentProfileNotes,
  getInstituteStudentInsights,
} from "@/services/student.service";
import {
  checkStudentCertificateEligibilitySummary,
  listStudentDocuments,
  listStudentEnrollmentHistory,
} from "@/services/student-lifecycle.service";
import { listBatches, listCourses } from "@/services/academic.service";
import { Badge, StatusChip } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { StudentDetailClient } from "@/features/students/components/student-detail-client";
import { PrintStudentProfile } from "@/features/students/components/print-student-profile";
import { StudentProfileNoteForm } from "@/features/students/components/student-profile-note-form";
import { StudentLifecycleActions } from "@/features/students/components/student-lifecycle-actions";
import { StudentDocumentsPanel } from "@/features/students/components/student-documents-panel";
import { StudentNoteStatusToggle } from "@/features/students/components/student-note-status-toggle";
import { StudentHeaderQr } from "@/features/students/components/student-header-qr";
import { DownloadStudentPhotoButton } from "@/features/students/components/download-student-photo-button";
import { StudentFollowUpsTab } from "@/features/finance/components/student-follow-ups-tab";
import { saveProfileNote } from "./note-action";
import { computeCourseCountdown } from "@/lib/utils/course-countdown";
import {
  computeAcademicProgress,
  formatBatchLabel,
  isFollowUpOverdue,
  STUDENT_STATUS_META,
} from "@/lib/students/lifecycle";

export const metadata: Metadata = {
  title: "Student Profile",
  robots: { index: false, follow: false },
};
const amount = (paise: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(paise / 100);
const date = (value?: string | null) =>
  value && Number.isFinite(Date.parse(value))
    ? new Intl.DateTimeFormat("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata",
      }).format(new Date(value))
    : "—";

function Panel({
  title,
  icon: Icon,
  children,
  action,
}: {
  title: string;
  icon: typeof UserRound;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="border-border bg-card min-w-0 rounded-2xl border p-4 shadow-sm sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold sm:text-base">
          <Icon className="text-primary size-5 shrink-0" aria-hidden />
          {title}
        </h3>
        {action}
      </div>
      {children}
    </div>
  );
}

export default async function InstituteStudentProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const user = await getInstitutePortalSessionUser();
  if (!user) redirect("/institute/login");
  if (!hasStaffPermission(user, "students:read")) redirect("/institute/dashboard");
  const allowed = (permission: Parameters<typeof hasStaffPermission>[1]) =>
    hasStaffPermission(user, permission);
  const canEdit = allowed("students:write"),
    canCollect = allowed("fees:write"),
    canFees = allowed("fees:read"),
    canExams = allowed("exams:read"),
    canCertificates = allowed("certificates:read"),
    canAttendance = allowed("attendance:read");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const [insights, institute] = await Promise.all([
    getInstituteStudentInsights(user, id).catch((error) => {
      if (error instanceof AuthError && error.status === 404) notFound();
      throw error;
    }),
    resolveAuthorizedInstitute(user),
  ]);
  const {
    student,
    feePlan,
    feeBreakdown,
    recentPayments,
    attendanceSummary,
    recentAttendance,
    marksheets,
    certificates,
  } = insights;
  const base = "/institute/students/" + encodeURIComponent(student.id);
  const studentParam = "?studentId=" + encodeURIComponent(student.id);
  const collectUrl = "/institute/fees/collect" + studentParam;
  const tabs = [
    { key: "overview", title: "Overview", icon: UserRound },
    ...(canFees ? [{ key: "fees", title: "Fees", icon: Wallet }] : []),
    ...(canFees || allowed("fee_followups:view")
      ? [{ key: "follow_ups", title: "Follow-ups", icon: PhoneCall }]
      : []),
    ...(canAttendance
      ? [{ key: "attendance", title: "Attendance", icon: CalendarCheck2 }]
      : []),
    ...(canExams
      ? [{ key: "marksheets", title: "Marksheets", icon: ClipboardList }]
      : []),
    ...(canCertificates
      ? [{ key: "certificates", title: "Certificates", icon: Award }]
      : []),
    { key: "activity", title: "Activity", icon: Activity },
    { key: "notes", title: "Notes & follow-up", icon: ClipboardList },
    ...(canEdit ? [{ key: "manage", title: "Manage & login", icon: QrCode }] : []),
  ];
  const tab = tabs.find((entry) => entry.key === query.tab)?.key ?? "overview";
  const [
    courses,
    batches,
    statusHistory,
    notes,
    enrollmentHistory,
    documents,
    eligibility,
  ] = await Promise.all([
    tab === "manage" && allowed("courses:read") ? listCourses(user) : Promise.resolve([]),
    allowed("batches:read") && student.batchId ? listBatches(user) : Promise.resolve([]),
    tab === "activity" ? listStudentStatusHistory(user, student.id) : Promise.resolve([]),
    tab === "notes" || tab === "overview"
      ? listStudentProfileNotes(user, student)
      : Promise.resolve([]),
    tab === "activity"
      ? listStudentEnrollmentHistory(user, student.id)
      : Promise.resolve([]),
    tab === "manage" ? listStudentDocuments(user, student.id) : Promise.resolve([]),
    tab === "certificates"
      ? checkStudentCertificateEligibilitySummary(user, student.id)
      : Promise.resolve(null),
  ]);
  const batch = batches.find((item) => item.id === student.batchId);
  const batchDisplay = formatBatchLabel(student.batchName, batch?.timing);
  const academicProgress = computeAcademicProgress(
    student.status,
    marksheets,
    certificates
  );
  const countdown = computeCourseCountdown(student);
  const duration =
    countdown.startDate && countdown.endDate
      ? Date.parse(countdown.endDate + "T23:59:59Z") -
        Date.parse(countdown.startDate + "T00:00:00Z")
      : 0;
  const progress =
    countdown.hasValidEndDate && Number.isFinite(duration) && duration > 0
      ? Math.max(
          0,
          Math.min(100, Math.round(100 * (1 - countdown.remainingMs / duration)))
        )
      : null;
  const latest = marksheets[0];
  const picture = [student.photoUrl, student.photoDataUrl].find(
    (value) =>
      value &&
      /^(https:\/\/|data:image\/(png|jpeg|webp);base64,|\/(?!\/|\\))/i.test(value)
  );
  const digits = student.phone.replace(/\D/g, "");
  const whatsapp =
    digits.length >= 10 && digits.length <= 15
      ? "https://wa.me/" + (digits.length === 10 ? "91" : "") + digits
      : null;
  const activity = [
    ...statusHistory.map((entry, index) => ({
      id: "status-" + index,
      label:
        "Status changed to " +
        String(entry.newStatus ?? "updated").replace(/_/g, " ") +
        (entry.reason ? " · " + String(entry.reason) : ""),
      at: String(entry.changedAt ?? ""),
    })),
    ...enrollmentHistory.map((entry) => ({
      id: "enroll-" + entry.id,
      label:
        entry.type.replace(/_/g, " ") +
        (entry.newCourseName ? " · " + entry.newCourseName : "") +
        (entry.newBatchName ? " (" + entry.newBatchName + ")" : "") +
        (entry.reason ? " · " + entry.reason : ""),
      at: entry.createdAt,
    })),
    {
      id: "admission",
      label: "Student admitted",
      at: student.admissionDate || student.createdAt,
    },
    ...recentPayments.map((item) => ({
      id: "fee-" + item.id,
      label: "Fee received · " + amount(item.amountPaise),
      at: item.paidAt || item.createdAt,
    })),
    ...marksheets.map((item) => ({
      id: "marks-" + item.id,
      label: "Marksheet published · " + item.examTitle,
      at: item.createdAt,
    })),
    ...certificates.map((item) => ({
      id: "cert-" + item.id,
      label: "Certificate issued · " + item.certificateNumber,
      at: item.issuedAt,
    })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const personal = [
    ["Guardian", student.guardianName],
    ["Mother’s name", student.motherName],
    ["Date of birth", date(student.dob)],
    ["Gender", student.gender],
    ["Mobile", student.phone],
    ["Guardian mobile", student.guardianPhone],
    ["Email", student.email],
    ["Address", student.address],
  ];
  const activityList = (limit: number) => (
    <ul className="divide-border divide-y">
      {activity.slice(0, limit).map((item) => (
        <li
          className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 text-sm"
          key={item.id}
        >
          <span>{item.label}</span>
          <span className="text-muted shrink-0 text-xs">{date(item.at)}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="mx-auto max-w-[1680px] space-y-4 sm:space-y-5">
      <Link
        prefetch={false}
        href="/institute/students"
        className="text-muted hover:text-foreground inline-flex items-center gap-2 text-sm"
      >
        <ArrowLeft className="size-4" aria-hidden /> Students
      </Link>
      <header className="border-border bg-card flex flex-col gap-5 rounded-2xl border p-4 shadow-sm sm:p-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 flex-wrap items-start gap-4 sm:flex-nowrap">
          <div className="shrink-0">
            <div className="bg-primary/10 text-primary relative grid size-20 place-items-center overflow-hidden rounded-2xl sm:size-28">
              {picture ? (
                <Image
                  src={picture}
                  alt=""
                  fill
                  unoptimized
                  sizes="112px"
                  className="object-cover"
                />
              ) : (
                <UserRound className="size-10" aria-hidden />
              )}
            </div>
            {picture && (
              <DownloadStudentPhotoButton
                src={picture}
                studentCode={student.studentCode}
                fullName={student.fullName}
              />
            )}
          </div>
          <div className="min-w-0 space-y-2">
            <h2 className="text-2xl font-bold tracking-tight break-words sm:text-3xl">
              {student.fullName}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{student.studentCode}</Badge>
              <StatusChip
                status={student.status}
                label={STUDENT_STATUS_META[student.status]?.label ?? student.status}
              />
              <Badge variant="primary" className="capitalize">
                {student.studentType ?? "regular"}
              </Badge>
              {student.feeFrozen && <Badge variant="warning">Fees Frozen</Badge>}
              {(student.tags ?? []).map((tag) => (
                <Badge key={tag} variant="default">
                  {tag}
                </Badge>
              ))}
            </div>
            <div className="text-muted flex flex-wrap gap-x-4 gap-y-2 text-sm">
              <span className="inline-flex items-center gap-1.5">
                <GraduationCap className="size-4" aria-hidden />
                {student.courseName || "Course unassigned"}
              </span>
              {batchDisplay && <span>{batchDisplay}</span>}
            </div>
            <div className="text-muted flex flex-wrap gap-x-4 gap-y-2 text-xs">
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="size-4" aria-hidden /> Admitted{" "}
                {date(student.admissionDate || student.createdAt)}
              </span>
              {feePlan?.startDate && <span>Fee start {date(feePlan.startDate)}</span>}
              {countdown.hasValidEndDate && (
                <span>Course end {date(countdown.endDate)}</span>
              )}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-col gap-3 sm:flex-row sm:items-start lg:justify-end">
          {canEdit && (
            <StudentHeaderQr studentId={student.id} studentCode={student.studentCode} />
          )}
          <div className="flex shrink-0 flex-wrap gap-2 lg:max-w-60 lg:justify-end print:hidden">
            {canCollect && (
              <Link
                prefetch={false}
                href={collectUrl}
                className={buttonVariants({ size: "sm" })}
              >
                <Wallet className="size-4" aria-hidden /> Collect fee
              </Link>
            )}
            {allowed("communication:send") && whatsapp && (
              <a
                href={whatsapp}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({ size: "sm", variant: "outline" })}
              >
                <MessageCircle className="size-4" aria-hidden /> WhatsApp
              </a>
            )}
            {canEdit && (
              <Link
                prefetch={false}
                href={base + "?tab=manage"}
                className={buttonVariants({ size: "sm", variant: "outline" })}
              >
                <QrCode className="size-4" aria-hidden /> Login & QR
              </Link>
            )}
            <StudentLifecycleActions
              mode="header"
              student={student}
              instituteName={institute.name}
              pendingFeePaise={feePlan?.pendingPaise ?? 0}
              collectUrl={collectUrl}
              whatsappUrl={whatsapp}
              canEdit={canEdit}
              canCollectFee={canCollect}
              canFeesRead={canFees}
              canCommunicate={allowed("communication:send")}
              canIssueCert={allowed("certificates:issue")}
            />
            <PrintStudentProfile />
          </div>
        </div>
      </header>
      {canFees && (
        <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
          {[
            {
              label: "Total course fee",
              value: feePlan?.totalFeePaise,
              icon: Wallet,
              tone: "bg-blue-500/10 text-blue-700 dark:text-blue-300",
            },
            {
              label: "Total paid",
              value: feePlan?.paidPaise,
              icon: CheckCircle2,
              tone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
            },
            {
              label: "Remaining fee",
              value: feePlan?.pendingPaise,
              icon: Clock,
              tone: "bg-amber-500/10 text-amber-800 dark:text-amber-300",
            },
            {
              label: "Overdue fee",
              value: feeBreakdown?.overduePaise,
              icon: TriangleAlert,
              tone: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
            },
          ].map(({ label, value, icon: Icon, tone }) => (
            <Link
              prefetch={false}
              href={base + "?tab=fees"}
              key={label}
              className={
                "border-border min-w-0 rounded-2xl border p-3 hover:shadow-md sm:p-4 " +
                tone
              }
            >
              <span className="flex items-center gap-2 text-xs font-semibold">
                <Icon className="size-4 shrink-0" aria-hidden />
                {label}
              </span>
              <span className="text-foreground mt-2 block text-lg font-bold break-words tabular-nums sm:text-2xl">
                {value === undefined ? "—" : amount(value)}
              </span>
            </Link>
          ))}
        </div>
      )}
      <nav
        aria-label="Student profile sections"
        className="border-border bg-card flex gap-1 overflow-x-auto rounded-2xl border p-1.5 print:hidden"
      >
        {tabs.map(({ key, title, icon: Icon }) => (
          <Link
            prefetch={false}
            key={key}
            aria-current={key === tab ? "page" : undefined}
            href={base + (key === "overview" ? "" : "?tab=" + key)}
            className={
              "inline-flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold sm:text-sm " +
              (key === tab ? "bg-primary/10 text-primary" : "text-muted hover:bg-surface")
            }
          >
            <Icon className="size-4" aria-hidden />
            {title}
          </Link>
        ))}
      </nav>
      {tab === "overview" && (
        <div className="grid items-start gap-4 lg:grid-cols-2 2xl:grid-cols-[1.15fr_1fr_.9fr]">
          <Panel
            title="Personal information"
            icon={UserRound}
            action={
              canEdit && (
                <Link
                  prefetch={false}
                  href={base + "?tab=manage"}
                  className={buttonVariants({ size: "sm", variant: "outline" })}
                >
                  <Edit3 className="size-3.5" aria-hidden /> Edit
                </Link>
              )
            }
          >
            <dl className="divide-border divide-y text-sm">
              {personal.map(([label, value]) => (
                <div
                  key={label}
                  className="grid grid-cols-[minmax(6rem,1fr)_minmax(0,1.5fr)] gap-2 py-2.5"
                >
                  <dt className="text-muted">{label}</dt>
                  <dd className="font-medium break-words">{value || "—"}</dd>
                </div>
              ))}
            </dl>
          </Panel>
          <div className="space-y-4">
            <Panel title="Course progress" icon={GraduationCap}>
              <div className="space-y-4">
                <div>
                  {progress === null ? (
                    <p className="text-muted text-sm">
                      Course start or end date is unavailable.
                    </p>
                  ) : (
                    <>
                      <div className="mb-1.5 flex justify-between gap-2 text-sm">
                        <span>Elapsed course duration</span>
                        <strong className="text-primary">{progress}%</strong>
                      </div>
                      <progress
                        aria-label="Elapsed course duration"
                        value={progress}
                        max={100}
                        className="accent-primary h-2.5 w-full"
                      />
                      <p className="text-muted mt-1.5 text-xs">
                        {countdown.isCompleted
                          ? "Scheduled course end passed"
                          : countdown.days > 0
                            ? countdown.days + " days remaining"
                            : "Less than a day remaining"}{" "}
                        · {date(countdown.endDate)}
                      </p>
                    </>
                  )}
                </div>
                <div className="border-border border-t pt-3">
                  <div className="mb-1.5 flex justify-between gap-2 text-sm">
                    <span>Academic progress</span>
                    <strong className="text-success">
                      {academicProgress.percentage !== null
                        ? academicProgress.percentage + "%"
                        : "—"}
                    </strong>
                  </div>
                  {academicProgress.percentage !== null ? (
                    <progress
                      aria-label="Academic progress"
                      value={academicProgress.percentage}
                      max={100}
                      className="h-2.5 w-full accent-emerald-600"
                    />
                  ) : null}
                  <p className="text-muted mt-1.5 text-xs">
                    <span className="text-foreground font-medium">
                      {academicProgress.label}
                    </span>{" "}
                    · {academicProgress.detail}
                  </p>
                </div>
              </div>
            </Panel>
            {canAttendance && (
              <Panel
                title="Attendance"
                icon={CalendarCheck2}
                action={
                  <Link
                    prefetch={false}
                    href={base + "?tab=attendance"}
                    className="text-primary text-xs font-semibold"
                  >
                    View records
                  </Link>
                }
              >
                {attendanceSummary.totalDays ? (
                  <>
                    <p className="mb-2 text-xs sm:text-sm">
                      Classes: <strong>{attendanceSummary.totalDays}</strong> · Present{" "}
                      <strong>{attendanceSummary.presentDays}</strong> · Absent{" "}
                      <strong>{attendanceSummary.absentDays}</strong> · Leave{" "}
                      <strong>{attendanceSummary.leaveDays}</strong> ·{" "}
                      <strong className="text-success">
                        {attendanceSummary.percentage}%
                      </strong>
                    </p>
                    <progress
                      aria-label="Attendance"
                      max={100}
                      value={attendanceSummary.percentage}
                      className="h-3 w-full accent-emerald-600"
                    />
                  </>
                ) : (
                  <p className="text-muted text-sm">No attendance records yet.</p>
                )}
              </Panel>
            )}
          </div>
          <div className="space-y-4">
            <Panel title="Student status" icon={Activity}>
              <StatusChip status={student.status} />
              {canEdit && (
                <Link
                  prefetch={false}
                  href={base + "?tab=manage#account-access"}
                  className="text-primary ml-3 text-xs font-semibold"
                >
                  Manage status
                </Link>
              )}
            </Panel>
            <Panel title="Quick actions" icon={ClipboardList}>
              <StudentLifecycleActions
                mode="panel"
                student={student}
                instituteName={institute.name}
                pendingFeePaise={feePlan?.pendingPaise ?? 0}
                collectUrl={collectUrl}
                whatsappUrl={whatsapp}
                canEdit={canEdit}
                canCollectFee={canCollect}
                canFeesRead={canFees}
                canCommunicate={allowed("communication:send")}
                canIssueCert={allowed("certificates:issue")}
              />
            </Panel>
          </div>
          {canExams && (
            <Panel
              title="Academic summary"
              icon={GraduationCap}
              action={
                <Link
                  prefetch={false}
                  href={base + "?tab=marksheets"}
                  className="text-primary text-xs font-semibold"
                >
                  View marksheets
                </Link>
              }
            >
              {latest ? (
                <>
                  <p className="mb-2 text-sm font-medium">{latest.examTitle}</p>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-surface text-muted">
                        <tr>
                          <th className="p-2">Subject</th>
                          <th className="p-2">Maximum</th>
                          <th className="p-2">Obtained</th>
                          <th className="p-2">Score</th>
                        </tr>
                      </thead>
                      <tbody className="divide-border divide-y">
                        {(latest.marks ?? []).map((mark) => (
                          <tr key={mark.subjectId}>
                            <td className="p-2">{mark.subjectName}</td>
                            <td className="p-2">{mark.maxMarks}</td>
                            <td className="p-2">{mark.obtainedMarks}</td>
                            <td className="p-2">
                              {mark.maxMarks > 0
                                ? Math.round((mark.obtainedMarks / mark.maxMarks) * 100) +
                                  "%"
                                : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <p className="text-muted text-sm">No published marksheet yet.</p>
              )}
            </Panel>
          )}
          <Panel
            title="Recent activity"
            icon={Activity}
            action={
              <Link
                prefetch={false}
                href={base + "?tab=activity"}
                className="text-primary text-xs font-semibold"
              >
                View activity
              </Link>
            }
          >
            {activityList(5)}
          </Panel>
          <Panel
            title="Notes & follow-up"
            icon={ClipboardList}
            action={
              <Link
                prefetch={false}
                href={base + "?tab=notes"}
                className="text-primary text-xs font-semibold"
              >
                {canEdit ? "Add or view notes" : "View notes"}
              </Link>
            }
          >
            {notes[0] ? (
              <>
                <p className="text-sm break-words whitespace-pre-wrap">{notes[0].text}</p>
                {notes[0].followUpDate && (
                  <p className="text-muted mt-2 text-xs">
                    Follow-up {date(notes[0].followUpDate)}
                  </p>
                )}
              </>
            ) : (
              <p className="text-muted text-sm">No notes recorded yet.</p>
            )}
          </Panel>
        </div>
      )}
      {tab === "fees" && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <IndianRupee className="text-primary h-4 w-4" aria-hidden="true" />
              Fee Details &amp; Monthly Schedule
            </CardTitle>
            {feeBreakdown ? <StatusChip status={feeBreakdown.overallStatus} /> : null}
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            {!feePlan ? (
              <div className="text-muted py-6 text-center">
                No fee plan assigned yet.{" "}
                {canCollect && (
                  <Link
                    prefetch={false}
                    href={collectUrl}
                    className="text-primary font-semibold hover:underline"
                  >
                    Collect Fee →
                  </Link>
                )}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <div className="border-border bg-surface rounded-xl border p-3">
                    <p className="text-muted text-[10px]">Total Fee</p>
                    <p className="text-foreground mt-0.5 text-sm font-bold tabular-nums">
                      ₹{(feePlan.totalFeePaise / 100).toFixed(2)}
                    </p>
                  </div>
                  <div className="border-border bg-surface rounded-xl border p-3">
                    <p className="text-muted text-[10px]">Paid</p>
                    <p className="text-success mt-0.5 text-sm font-bold tabular-nums">
                      ₹{(feePlan.paidPaise / 100).toFixed(2)}
                    </p>
                  </div>
                  <div className="border-border bg-surface rounded-xl border p-3">
                    <p className="text-muted text-[10px]">Pending Due</p>
                    <p className="text-danger mt-0.5 text-sm font-bold tabular-nums">
                      ₹{(feePlan.pendingPaise / 100).toFixed(2)}
                    </p>
                  </div>
                </div>

                {feeBreakdown && feeBreakdown.installments.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-border bg-surface text-muted border-b">
                        <tr>
                          <th className="px-2.5 py-2 font-semibold">Installment</th>
                          <th className="px-2.5 py-2 font-semibold">Due Date</th>
                          <th className="px-2.5 py-2 font-semibold">Amount</th>
                          <th className="px-2.5 py-2 font-semibold">Pending</th>
                          <th className="px-2.5 py-2 font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-border divide-y">
                        {feeBreakdown.installments.map((inst) => (
                          <tr key={`${inst.index}_${inst.label}`}>
                            <td className="px-2.5 py-2 font-medium">{inst.label}</td>
                            <td className="text-muted px-2.5 py-2">{inst.dueDate}</td>
                            <td className="px-2.5 py-2 tabular-nums">
                              ₹{(inst.amountPaise / 100).toFixed(0)}
                            </td>
                            <td className="px-2.5 py-2 font-semibold tabular-nums">
                              ₹{(inst.pendingPaise / 100).toFixed(0)}
                            </td>
                            <td className="px-2.5 py-2">
                              <StatusChip status={inst.status} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}

                {recentPayments.length > 0 ? (
                  <div className="border-border border-t pt-3">
                    <p className="text-foreground mb-2 font-semibold">
                      Recent Payments ({recentPayments.length})
                    </p>
                    <div className="divide-border divide-y">
                      {recentPayments.slice(0, 5).map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between py-1.5"
                        >
                          <div>
                            <span className="font-mono font-semibold">{p.receiptNo}</span>{" "}
                            <span className="text-muted">
                              · {p.paymentMode.toUpperCase()}
                            </span>
                          </div>
                          <div className="text-right">
                            <span className="text-success font-semibold tabular-nums">
                              +₹{(p.amountPaise / 100).toFixed(2)}
                            </span>
                            <span className="text-muted ml-2 text-[10px]">
                              {new Date(p.paidAt || p.createdAt).toLocaleDateString()}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </CardContent>
        </Card>
      )}
      {tab === "follow_ups" && <StudentFollowUpsTab studentId={student.id} />}
      {tab === "attendance" && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarCheck2 className="text-primary h-4 w-4" aria-hidden="true" />
              Attendance Details
            </CardTitle>
            <Badge
              variant={
                attendanceSummary.percentage >= 75
                  ? "success"
                  : attendanceSummary.totalDays === 0
                    ? "outline"
                    : "warning"
              }
            >
              {attendanceSummary.totalDays
                ? attendanceSummary.percentage + "%"
                : "No records"}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-5">
              <div className="border-border bg-surface rounded-xl border p-2.5">
                <p className="text-muted text-[10px]">Total Classes</p>
                <p className="text-foreground mt-0.5 text-base font-bold tabular-nums">
                  {attendanceSummary.totalDays}
                </p>
              </div>
              <div className="border-border bg-surface rounded-xl border p-2.5">
                <p className="text-muted text-[10px]">Present</p>
                <p className="text-success mt-0.5 text-base font-bold tabular-nums">
                  {attendanceSummary.presentDays}
                </p>
              </div>
              <div className="border-border bg-surface rounded-xl border p-2.5">
                <p className="text-muted text-[10px]">Absent</p>
                <p className="text-danger mt-0.5 text-base font-bold tabular-nums">
                  {attendanceSummary.absentDays}
                </p>
              </div>
              <div className="border-border bg-surface rounded-xl border p-2.5">
                <p className="text-muted text-[10px]">Leave</p>
                <p className="text-foreground mt-0.5 text-base font-bold tabular-nums">
                  {attendanceSummary.leaveDays}
                </p>
              </div>
              <div className="border-border bg-surface col-span-2 rounded-xl border p-2.5 sm:col-span-1">
                <p className="text-muted text-[10px]">Percentage</p>
                <p className="text-primary mt-0.5 text-base font-bold tabular-nums">
                  {attendanceSummary.totalDays ? attendanceSummary.percentage + "%" : "—"}
                </p>
              </div>
            </div>

            {recentAttendance.length === 0 ? (
              <p className="text-muted py-6 text-center">
                No attendance records marked yet.
              </p>
            ) : (
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-border bg-surface text-muted border-b">
                    <tr>
                      <th className="px-2.5 py-2 font-semibold">Date</th>
                      <th className="px-2.5 py-2 font-semibold">Status</th>
                      <th className="px-2.5 py-2 font-semibold">Batch</th>
                    </tr>
                  </thead>
                  <tbody className="divide-border divide-y">
                    {recentAttendance.map((att) => (
                      <tr key={att.id}>
                        <td className="px-2.5 py-2 font-medium">{att.date}</td>
                        <td className="px-2.5 py-2">
                          <StatusChip status={att.status} />
                        </td>
                        <td className="text-muted px-2.5 py-2">{att.batchName || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
      {tab === "marksheets" && (
        <Panel
          title="Published marksheets"
          icon={ClipboardList}
          action={
            <Link
              prefetch={false}
              href={"/institute/marksheets" + studentParam}
              className="text-primary text-xs font-semibold"
            >
              Open marksheets
            </Link>
          }
        >
          {marksheets.length ? (
            <ul className="divide-border divide-y">
              {marksheets.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                >
                  <div>
                    <p className="font-semibold">{item.examTitle}</p>
                    <p className="text-muted text-xs">
                      {item.totalObtained} / {item.totalMax} · {item.grade} ·{" "}
                      {date(item.createdAt)}
                    </p>
                  </div>
                  <Link
                    prefetch={false}
                    target="_blank"
                    href={
                      "/api/institute/marksheets/" + encodeURIComponent(item.id) + "/pdf"
                    }
                    className="text-primary text-xs font-semibold"
                  >
                    View PDF
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted text-sm">No published marksheets yet.</p>
          )}
        </Panel>
      )}
      {tab === "certificates" && (
        <div className="space-y-4">
          {eligibility && (
            <Panel title="Certificate Eligibility Check" icon={CheckCircle2}>
              <div className="space-y-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={eligibility.eligible ? "success" : "warning"}>
                    {eligibility.eligible
                      ? "Eligible (Requires Authorization)"
                      : "Pending Requirements"}
                  </Badge>
                  <span className="text-muted">
                    Certificates are never auto-issued without admin authorization.
                  </span>
                </div>
                {eligibility.checks.length > 0 && (
                  <ul className="divide-border divide-y pt-1">
                    {eligibility.checks.map((chk) => (
                      <li
                        key={chk.key}
                        className="flex flex-wrap items-center justify-between gap-2 py-2"
                      >
                        <span className="font-medium">{chk.label}</span>
                        <span className={chk.passed ? "text-success" : "text-warning"}>
                          {chk.detail}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Panel>
          )}
          <Panel
            title="Issued certificates"
            icon={Award}
            action={
              <Link
                prefetch={false}
                href={"/institute/certificates" + studentParam}
                className="text-primary text-xs font-semibold"
              >
                Open registry
              </Link>
            }
          >
            {certificates.length ? (
              <ul className="divide-border divide-y">
                {certificates.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                  >
                    <div>
                      <p className="font-semibold">{item.certificateNumber}</p>
                      <p className="text-muted text-xs">
                        {item.courseName} · {date(item.issuedAt)}
                      </p>
                    </div>
                    <Link
                      prefetch={false}
                      target="_blank"
                      href={
                        "/api/institute/certificates/" +
                        encodeURIComponent(item.id) +
                        "/pdf"
                      }
                      className="text-primary text-xs font-semibold"
                    >
                      View PDF
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted text-sm">No issued certificate yet.</p>
            )}
          </Panel>
        </div>
      )}
      {tab === "activity" && (
        <div className="space-y-4">
          <Panel title="Student activity" icon={Activity}>
            {activityList(30)}
          </Panel>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Panel title="Status history" icon={Clock}>
              {statusHistory.length ? (
                <ul className="divide-border divide-y text-xs">
                  {statusHistory.map((entry, idx) => (
                    <li key={String(entry.id ?? idx)} className="space-y-0.5 py-2.5">
                      <p className="font-semibold capitalize">
                        {String(entry.previousStatus ?? "—").replace(/_/g, " ")} →{" "}
                        {String(entry.newStatus ?? "—").replace(/_/g, " ")}
                      </p>
                      <p className="text-muted">
                        Effective {date(String(entry.effectiveDate ?? ""))} ·{" "}
                        {String(entry.reason ?? "No reason")}
                      </p>
                      <p className="text-muted text-[11px]">
                        By {String(entry.changedByName ?? "Admin")} ·{" "}
                        {date(String(entry.changedAt ?? ""))}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted text-xs">No status changes recorded yet.</p>
              )}
            </Panel>
            <Panel title="Enrollment history" icon={GraduationCap}>
              {enrollmentHistory.length ? (
                <ul className="divide-border divide-y text-xs">
                  {enrollmentHistory.map((entry) => (
                    <li key={entry.id} className="space-y-0.5 py-2.5">
                      <p className="font-semibold capitalize">
                        {entry.type.replace(/_/g, " ")}
                      </p>
                      <p className="text-muted">
                        {entry.previousCourseName || "—"} → {entry.newCourseName || "—"}
                        {entry.newBatchName ? ` (${entry.newBatchName})` : ""}
                      </p>
                      <p className="text-muted text-[11px]">
                        Effective {date(entry.effectiveDate)} · {entry.reason}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted text-xs">
                  No batch/course transfers or re-enrollments recorded yet.
                </p>
              )}
            </Panel>
          </div>
        </div>
      )}
      {tab === "notes" && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {canEdit && (
            <Panel title="Add note / schedule follow-up" icon={Edit3}>
              <StudentProfileNoteForm action={saveProfileNote.bind(null, student.id)} />
            </Panel>
          )}
          <Panel title="Recent notes & follow-ups" icon={ClipboardList}>
            {notes.length ? (
              <ul className="divide-border divide-y">
                {notes.map((note) => {
                  const overdue = isFollowUpOverdue(note.followUpDate, note.status);
                  return (
                    <li key={note.id} className="space-y-1.5 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant={
                              note.priority === "urgent"
                                ? "danger"
                                : note.priority === "high"
                                  ? "warning"
                                  : "outline"
                            }
                            className="capitalize"
                          >
                            {note.priority}
                          </Badge>
                          {overdue && <Badge variant="danger">Overdue</Badge>}
                        </div>
                        {canEdit && (
                          <StudentNoteStatusToggle
                            studentId={student.id}
                            noteId={note.id}
                            status={note.status}
                          />
                        )}
                      </div>
                      <p className="text-sm break-words whitespace-pre-wrap">
                        {note.text}
                      </p>
                      <p className="text-muted text-xs">
                        Added {date(note.createdAt)}
                        {note.followUpDate
                          ? " · Follow-up " + date(note.followUpDate)
                          : ""}
                        {note.assignedStaffName
                          ? " · Assigned to " + note.assignedStaffName
                          : ""}
                      </p>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-muted text-sm">No notes recorded yet.</p>
            )}
          </Panel>
        </div>
      )}
      {tab === "manage" && (
        <div className="space-y-4">
          <StudentDetailClient
            initialStudent={student}
            initialFeeStartMonth={
              student.feeStartMonth ||
              feePlan?.feeStartMonth ||
              feePlan?.startDate ||
              feePlan?.createdAt ||
              ""
            }
            profileUpdateFeePaise={institute.pricing.profileUpdateFeePaise}
            chargeForStudentEditing={
              institute.pricing.chargeForStudentEditing ??
              institute.pricing.profileUpdateFeePaise > 0
            }
            courses={courses}
            batches={batches}
            instituteName={institute.name}
            pendingFeePaise={feePlan?.pendingPaise ?? 0}
            whatsappNumber={institute.phone}
          />
          <StudentDocumentsPanel
            studentId={student.id}
            initialDocuments={documents}
            canEdit={canEdit}
          />
        </div>
      )}
    </div>
  );
}
