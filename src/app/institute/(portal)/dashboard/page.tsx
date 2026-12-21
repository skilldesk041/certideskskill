import { DashboardKpi } from "@/features/institutes/components/dashboard-kpi";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  Award,
  BarChart3,
  CalendarDays,
  ChevronDown,
  ClipboardList,
  FileText,
  GraduationCap,
  IndianRupee,
  MessageCircle,
  UserPlus,
  Users,
  Wallet,
  Zap,
} from "lucide-react";
import { getInstitutePortalSessionUser } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { hasStaffPermission } from "@/lib/security/permissions";
import { getAdminFirestore } from "@/lib/firebase/admin";
import {
  dashboardDate,
  dashboardStart,
  getInstituteDashboardData,
  type DashboardDateRange,
} from "@/services/institute-dashboard.service";
import { getInstituteProfitLossReport } from "@/services/institute-finance.service";

export const metadata: Metadata = {
  title: "Institute Dashboard",
  robots: { index: false, follow: false },
};

const ranges = {
  month: "This month",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  all: "All time",
};
const currency = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
});
const count = new Intl.NumberFormat("en-IN");
const money = (paise: number) => currency.format(paise / 100);
const colors = ["#2563eb", "#8055e9", "#19a974", "#e79216", "#dc599d", "#8190a8"];
const tones = [
  "bg-blue-500/10 text-blue-700 dark:text-blue-300",
  "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  "bg-amber-500/10 text-amber-800 dark:text-amber-300",
];

function Panel({
  title,
  icon: Icon,
  href,
  children,
}: {
  title: string;
  icon: typeof Users;
  href?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="region"
      aria-label={title}
      className="bg-card border-border min-w-0 rounded-2xl border p-4 shadow-sm sm:p-5"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold sm:text-base">
          <Icon className="text-primary size-5" aria-hidden />
          {title}
        </h3>
        {href && (
          <Link
            prefetch={false}
            className="text-primary inline-flex items-center gap-1 text-xs font-semibold hover:underline"
            href={href}
          >
            View all <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        )}
      </div>
      {children}
    </div>
  );
}

function Rows({ items }: { items: [string, string][] }) {
  return (
    <dl className="space-y-2">
      {items.map(([label, value], index) => (
        <div
          key={label}
          className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm ${tones[index % tones.length]}`}
        >
          <dt className="text-foreground">{label}</dt>
          <dd className="shrink-0 font-bold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default async function InstituteDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  const user = await getInstitutePortalSessionUser();
  if (!user) redirect("/institute/login");
  const institute = await resolveAuthorizedInstitute(user);
  const raw = (await searchParams).range;
  const range = raw && Object.hasOwn(ranges, raw) ? (raw as DashboardDateRange) : "month";
  const allowed = (permission: Parameters<typeof hasStaffPermission>[1]) =>
    hasStaffPermission(user, permission);
  const students = allowed("students:read"),
    fees = allowed("fees:read"),
    exams = allowed("exams:read"),
    certs = allowed("certificates:read");
  const [data, finance, profile] = await Promise.all([
    getInstituteDashboardData(institute.id, range, {
      inquiries: students,
      marksheets: exams,
    }),
    fees
      ? getInstituteProfitLossReport(user, {
          startDate: dashboardStart(range) ?? "",
          endDate: dashboardDate(new Date()),
        })
      : null,
    getAdminFirestore().collection("users").doc(user.uid).get(),
  ]);
  const { overview: o, metrics: m } = data;
  const cards = [
    ...(students
      ? [
          {
            label: "Total students",
            value: count.format(m.totalStudents),
            detail: `${count.format(m.newAdmissionsCount)} admissions · ${ranges[range]}`,
            icon: Users,
            tone: 0,
            rows: [
              ["Active students", count.format(m.activeStudents)],
              [
                "Other student statuses",
                count.format(m.totalStudents - m.activeStudents),
              ],
              ["Admissions · " + ranges[range], count.format(m.newAdmissionsCount)],
            ],
          },
          {
            label: "Active students",
            value: count.format(m.activeStudents),
            detail: "Current enrollment",
            icon: GraduationCap,
            tone: 1,
            rows: [
              ["Active students", count.format(m.activeStudents)],
              [
                "Share of all students",
                m.totalStudents
                  ? Math.round((m.activeStudents / m.totalStudents) * 100) + "%"
                  : "—",
              ],
              ...o.activeCourses.map(([course, enrolled]) => [
                course,
                count.format(enrolled),
              ]),
            ],
          },
        ]
      : []),
    ...(fees
      ? [
          {
            label: "Fees collected",
            value: money(o.collected),
            detail: ranges[range],
            icon: IndianRupee,
            tone: 2,
            rows: [
              ["Posted payments", count.format(o.paymentCount)],
              ...o.paymentMethods.map(([method, amount]) => [
                (
                  {
                    cash: "Cash",
                    upi: "UPI",
                    bank_transfer: "Bank transfer",
                    card: "Card",
                  } as Record<string, string>
                )[method] ?? "Other method",
                money(amount),
              ]),
            ],
          },
          {
            label: "Due / overdue",
            value: money(o.due + o.overdue),
            detail: `${count.format(o.pendingStudents)} students with due fees`,
            icon: CalendarDays,
            tone: 3,
            rows: [
              ["Due this month", money(o.due)],
              ["Overdue", money(o.overdue)],
              ["Students with due or overdue fees", count.format(o.pendingStudents)],
              ["Students with overdue fees", count.format(o.defaulters)],
            ],
          },
        ]
      : []),
  ];
  const courseRows = [
    ...o.courses,
    ...(o.otherCourses ? [{ label: "Other courses", count: o.otherCourses }] : []),
  ];
  let courseEnd = 0;
  const segments = courseRows.map((course, i) => {
    const start = courseEnd;
    courseEnd += (course.count / m.totalStudents) * 100;
    return `${colors[i]} ${start}% ${courseEnd}%`;
  });
  const ceiling = Math.max(1, ...o.trend.map(({ amount }) => amount));
  const actions = [
    {
      show: allowed("students:write"),
      title: "Add inquiry",
      href: "/institute/inquiries",
      icon: UserPlus,
    },
    {
      show: allowed("students:write"),
      title: "New admission",
      href: "/institute/students/new",
      icon: GraduationCap,
    },
    {
      show: allowed("fees:write"),
      title: "Collect fee",
      href: "/institute/fees/collect",
      icon: IndianRupee,
    },
    {
      show: allowed("exams:write"),
      title: "Create exam",
      href: "/institute/examinations",
      icon: ClipboardList,
    },
    {
      show: allowed("certificates:issue"),
      title: "Issue certificate",
      href: "/institute/certificates",
      icon: Award,
    },
    {
      show: allowed("communication:send"),
      title: "Send message",
      href: "/institute/communication",
      icon: MessageCircle,
    },
    {
      show: allowed("attendance:write"),
      title: "Mark attendance",
      href: "/institute/attendance",
      icon: CalendarDays,
    },
  ].filter(({ show }) => show);
  const activity: [string, string][] = [
    ...(students
      ? ([
          ["New admissions", count.format(o.activity.admissions)],
          ["Inquiries received", count.format(o.activity.inquiries)],
        ] as [string, string][])
      : []),
    ...(fees
      ? ([["Fee collections", money(o.activity.fees)]] as [string, string][])
      : []),
    ...(certs
      ? ([["Certificates issued", count.format(o.activity.certificates)]] as [
          string,
          string,
        ][])
      : []),
    ...(exams
      ? ([["Exams completed", count.format(o.activity.exams)]] as [string, string][])
      : []),
  ];

  return (
    <div className="mx-auto w-full max-w-[1680px] space-y-5 sm:space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4 py-2 sm:py-3">
        <div>
          <h2 className="text-foreground text-2xl font-bold tracking-tight sm:text-3xl">
            Welcome,{" "}
            {profile.get("displayName") ||
              (user.role === "institute_admin"
                ? institute.ownerName
                : user.email?.split("@")[0]) ||
              institute.name}
          </h2>
          <p className="text-muted mt-1 text-sm">
            {institute.name} · {institute.code}
          </p>
        </div>
        <details className="relative z-10">
          <summary className="bg-card border-border flex cursor-pointer list-none items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold">
            <CalendarDays className="text-primary size-4" aria-hidden />
            {ranges[range]} <ChevronDown className="size-4" aria-hidden />
          </summary>
          <nav
            aria-label="Dashboard date range"
            className="bg-card border-border absolute left-0 mt-2 w-44 rounded-xl border p-1 shadow-lg sm:right-0 sm:left-auto"
          >
            {Object.entries(ranges).map(([key, label]) => (
              <Link
                prefetch={false}
                key={key}
                aria-current={key === range ? "true" : undefined}
                className={`hover:bg-surface block rounded-lg px-3 py-2 text-sm ${key === range ? "text-primary font-semibold" : ""}`}
                href={`?range=${key}`}
              >
                {label}
              </Link>
            ))}
          </nav>
        </details>
      </header>
      {cards.length > 0 && (
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {cards.map(({ label, value, icon: Icon, detail, tone, rows }) => (
            <DashboardKpi
              key={label}
              label={label}
              value={value}
              detail={detail}
              className={tones[tone]!}
              icon={<Icon className="size-5" aria-hidden />}
              href={tone < 2 ? "/institute/students" : "/institute/fees"}
            >
              <Rows items={rows as [string, string][]} />
            </DashboardKpi>
          ))}
        </div>
      )}
      <div className="grid gap-4 sm:gap-5 lg:grid-cols-2 2xl:grid-cols-[1.45fr_1.1fr_1fr]">
        {fees && (
          <Panel title="Fee collection trend" icon={BarChart3} href="/institute/fees">
            <p className="text-muted mb-2 text-xs">
              Posted payments · Last 6 calendar months
            </p>
            {o.trend.every(({ amount }) => amount === 0) ? (
              <p className="text-muted py-12 text-center text-sm">
                No posted fee payments in this period.
              </p>
            ) : (
              <dl className="grid grid-cols-6 gap-1.5 sm:gap-3">
                {o.trend.map(({ key, label, amount }) => (
                  <div key={key} className="flex min-w-0 flex-col items-center">
                    <dd
                      className="text-muted mb-1 truncate text-xs tabular-nums"
                      title={money(amount)}
                    >
                      {new Intl.NumberFormat("en-IN", {
                        notation: "compact",
                        maximumFractionDigits: 1,
                      }).format(amount / 100)}
                    </dd>
                    <div className="bg-primary/5 flex h-28 w-full items-end rounded-md">
                      <span
                        className="bg-primary block w-full rounded-md"
                        style={{ height: `${(amount / ceiling) * 100}%` }}
                      />
                    </div>
                    <dt className="text-muted mt-2 text-xs" title={key}>
                      {label}
                      <span className="sr-only"> {money(amount)}</span>
                    </dt>
                  </div>
                ))}
              </dl>
            )}
          </Panel>
        )}
        {students && (
          <Panel title="Students by course" icon={GraduationCap}>
            {courseRows.length ? (
              <div className="flex flex-wrap items-center gap-3">
                <div
                  aria-hidden
                  className="relative mx-auto grid size-28 shrink-0 place-items-center rounded-full"
                  style={{ background: `conic-gradient(${segments.join(",")})` }}
                >
                  <span className="bg-card grid size-20 place-content-center rounded-full text-center text-lg font-bold">
                    {count.format(m.totalStudents)}
                    <small className="text-muted text-xs font-normal">Students</small>
                  </span>
                </div>
                <ul className="min-w-0 flex-1 space-y-2 text-xs">
                  {courseRows.map(({ label, count: n }, i) => (
                    <li key={label} className="flex items-center gap-2">
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: colors[i] }}
                      />
                      <span className="flex-1 break-words">{label}</span>
                      <span className="shrink-0 font-semibold">
                        {count.format(n)} ({Math.round((n / m.totalStudents) * 100)}%)
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-muted text-sm">No students enrolled yet.</p>
            )}
          </Panel>
        )}
        {activity.length > 0 && (
          <Panel title="Today’s activity" icon={Zap}>
            <Rows items={activity} />
          </Panel>
        )}
      </div>
      <div className="grid gap-4 sm:gap-5 lg:grid-cols-2 2xl:grid-cols-[1.45fr_1.1fr_1fr]">
        {students && (
          <Panel title="Recent students" icon={Users} href="/institute/students">
            <div className="divide-border divide-y">
              {data.recentAdmissions.length ? (
                data.recentAdmissions.map((student) => (
                  <Link
                    prefetch={false}
                    className="hover:bg-surface flex min-w-0 flex-wrap items-center gap-2 rounded-md px-1 py-2 text-xs"
                    key={student.id}
                    href={`/institute/students/${student.id}`}
                  >
                    <span
                      className="bg-primary/10 text-primary grid size-8 shrink-0 place-content-center rounded-full font-bold"
                      aria-hidden
                    >
                      {student.fullName
                        .trim()
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((word) => word[0])
                        .join("")
                        .toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold break-words">
                        {student.fullName}
                      </span>
                      <span className="text-muted break-words">
                        {student.courseName || student.studentCode}
                      </span>
                    </span>
                    <span className="text-muted capitalize">{student.status}</span>
                    {fees && (
                      <span
                        className={`rounded-full px-2 py-0.5 font-medium ${student.feeStatus === "Paid" ? tones[1] : student.feeStatus === "Overdue" ? "bg-red-500/10 text-red-700 dark:text-red-300" : tones[3]}`}
                      >
                        {student.feeStatus}
                      </span>
                    )}
                  </Link>
                ))
              ) : (
                <p className="text-muted text-sm">No admissions recorded yet.</p>
              )}
            </div>
          </Panel>
        )}
        {fees && (
          <Panel title="Due fees & defaulters" icon={Wallet} href="/institute/fees">
            <Rows
              items={[
                ["Due this month", money(o.due)],
                ["Overdue", money(o.overdue)],
                ["Students with overdue fees", count.format(o.defaulters)],
              ]}
            />
          </Panel>
        )}
        {actions.length > 0 && (
          <Panel title="Quick actions" icon={Zap}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {actions.map(({ title, href, icon: Icon }, i) => (
                <Link
                  prefetch={false}
                  key={title}
                  href={href}
                  className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl p-2 text-center text-xs font-semibold hover:brightness-90 ${tones[i % tones.length]}`}
                >
                  <Icon className="size-5" aria-hidden />
                  {title}
                </Link>
              ))}
            </div>
          </Panel>
        )}
      </div>
      <div className="grid gap-4 sm:gap-5 lg:grid-cols-2 2xl:grid-cols-3">
        {exams && (
          <Panel title="Exam summary" icon={ClipboardList} href="/institute/examinations">
            <Rows
              items={[
                ["Total exams", count.format(o.exams.total)],
                ["Completed / published", count.format(o.exams.completed)],
                ["Scheduled today", count.format(o.exams.scheduledToday)],
                ["Upcoming", count.format(o.exams.upcoming)],
              ]}
            />
          </Panel>
        )}
        {(certs || exams) && (
          <Panel title="Certificates & marksheets" icon={FileText}>
            <Rows
              items={[
                ...(certs
                  ? ([["Certificates issued", count.format(o.certificates)]] as [
                      string,
                      string,
                    ][])
                  : []),
                ...(exams
                  ? ([["Marksheets generated", count.format(o.marksheets)]] as [
                      string,
                      string,
                    ][])
                  : []),
              ]}
            />
          </Panel>
        )}
        {finance && (
          <Panel
            title="Income & expenses"
            icon={Wallet}
            href="/institute/accounts/profit-loss"
          >
            <p className="text-muted mb-2 text-xs">{ranges[range]}</p>
            <Rows
              items={[
                [
                  "Net income",
                  money(finance.netFeeCollectionsPaise + finance.otherIncomePaise),
                ],
                ["Operating expenses", money(finance.totalExpensesPaise)],
              ]}
            />
          </Panel>
        )}
      </div>
    </div>
  );
}
