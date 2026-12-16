"use client";

import * as React from "react";
import {
  Award,
  Bell,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  GraduationCap,
  IndianRupee,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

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
    createdAt?: string | undefined;
    welcomeOnboardingCompleted?: boolean | undefined;
  };
  instituteName: string;
}

export function StudentWelcomeOnboardingModal({ student, instituteName }: Props) {
  const [open, setOpen] = React.useState(!student.welcomeOnboardingCompleted);
  const [slide, setSlide] = React.useState<0 | 1 | 2>(0);
  const [saving, setSaving] = React.useState(false);

  const handleComplete = React.useCallback(async () => {
    setSaving(true);
    try {
      await fetch("/api/student/onboarding/complete", { method: "POST" });
      setOpen(false);
    } finally {
      setSaving(false);
    }
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" && slide < 2) {
        setSlide((s) => (s < 2 ? ((s + 1) as 0 | 1 | 2) : s));
      } else if (e.key === "ArrowLeft" && slide > 0) {
        setSlide((s) => (s > 0 ? ((s - 1) as 0 | 1 | 2) : s));
      } else if (e.key === "Escape") {
        void handleComplete();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, slide, handleComplete]);

  if (!open) return null;

  const photo = student.photoDataUrl || student.photoUrl || null;
  const initials = student.fullName
    .split(" ")
    .map((p) => p[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const admissionDate = student.admissionDate ?? student.createdAt?.slice(0, 10) ?? "—";
  const startDate = student.sessionFromDate ?? admissionDate;
  const endDate = student.sessionToDate ?? "Configured by Institute";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-onboarding-title"
    >
      <div className="bg-surface border-border w-full max-w-lg rounded-2xl border p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <Badge variant="primary">Student Welcome</Badge>
          <span className="text-muted font-mono text-xs font-semibold">
            {slide + 1}/3
          </span>
        </div>

        {slide === 0 && (
          <div className="mt-5 flex flex-col items-center text-center">
            {photo ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={photo}
                alt={student.fullName}
                className="h-24 w-24 rounded-full border-2 border-blue-200 object-cover shadow-sm"
              />
            ) : (
              <div className="bg-primary/10 text-primary flex h-24 w-24 items-center justify-center rounded-full text-2xl font-bold">
                {initials || "ST"}
              </div>
            )}
            <div className="bg-primary/10 text-primary mt-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {instituteName}
            </div>
            <h2
              id="student-onboarding-title"
              className="text-foreground mt-3 text-xl font-bold sm:text-2xl"
            >
              Welcome to CertiDesk, {student.fullName}!
            </h2>
            <p className="text-muted mt-2 text-sm leading-relaxed">
              Congratulations on joining <strong>{instituteName}</strong>. Your student
              portal ({student.studentCode}) is active and ready to guide your learning
              journey.
            </p>
          </div>
        )}

        {slide === 1 && (
          <div className="mt-5 space-y-4">
            <div className="flex items-center gap-3">
              <div className="bg-primary/10 text-primary flex h-11 w-11 items-center justify-center rounded-xl">
                <GraduationCap className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="student-onboarding-title"
                  className="text-foreground text-lg font-bold"
                >
                  Your Course &amp; Academic Journey
                </h2>
                <p className="text-muted text-xs">
                  Track your course milestones from admission to certification.
                </p>
              </div>
            </div>

            <div className="bg-background border-border grid grid-cols-1 gap-3 rounded-xl border p-4 text-sm sm:grid-cols-2">
              <div>
                <p className="text-muted text-xs">Enrolled Course</p>
                <p className="font-semibold">{student.courseName}</p>
              </div>
              <div>
                <p className="text-muted text-xs">Batch &amp; Timing</p>
                <p className="font-semibold">{student.batchName}</p>
              </div>
              <div>
                <p className="text-muted text-xs">Admission Date</p>
                <p className="font-mono text-xs font-semibold">{admissionDate}</p>
              </div>
              <div>
                <p className="text-muted text-xs">Course Duration</p>
                <p className="font-mono text-xs font-semibold">
                  {startDate} → {endDate}
                </p>
              </div>
            </div>
          </div>
        )}

        {slide === 2 && (
          <div className="mt-5 space-y-4">
            <div>
              <h2
                id="student-onboarding-title"
                className="text-foreground text-lg font-bold"
              >
                Explore Your Student Portal
              </h2>
              <p className="text-muted text-xs">
                Everything you need for your course is available in one place:
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
              <div className="border-border bg-background flex items-start gap-2.5 rounded-xl border p-3">
                <IndianRupee className="text-primary mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">Fee Details &amp; Pay Now</p>
                  <p className="text-muted">
                    View dues, pay via UPI &amp; download receipts.
                  </p>
                </div>
              </div>
              <div className="border-border bg-background flex items-start gap-2.5 rounded-xl border p-3">
                <BookOpen className="text-primary mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">Study Materials</p>
                  <p className="text-muted">
                    Access notes, videos &amp; course resources.
                  </p>
                </div>
              </div>
              <div className="border-border bg-background flex items-start gap-2.5 rounded-xl border p-3">
                <CalendarCheck className="text-primary mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">Attendance</p>
                  <p className="text-muted">
                    Monitor your daily &amp; monthly attendance.
                  </p>
                </div>
              </div>
              <div className="border-border bg-background flex items-start gap-2.5 rounded-xl border p-3">
                <FileSpreadsheet className="text-primary mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">Examinations &amp; Results</p>
                  <p className="text-muted">
                    Attempt online exams &amp; view marksheets.
                  </p>
                </div>
              </div>
              <div className="border-border bg-background flex items-start gap-2.5 rounded-xl border p-3">
                <Bell className="text-primary mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">Notifications</p>
                  <p className="text-muted">Instant fee reminders &amp; exam alerts.</p>
                </div>
              </div>
              <div className="border-border bg-background flex items-start gap-2.5 rounded-xl border p-3">
                <Award className="text-primary mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">Certificate Progress</p>
                  <p className="text-muted">
                    Live countdown &amp; verified certificate download.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="mt-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {[0, 1, 2].map((idx) => (
              <span
                key={idx}
                className={`h-2 rounded-full transition-all ${
                  slide === idx ? "bg-primary w-6" : "bg-border w-2"
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            {slide > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<ChevronLeft className="h-4 w-4" />}
                onClick={() => setSlide((s) => (s > 0 ? ((s - 1) as 0 | 1 | 2) : s))}
              >
                Back
              </Button>
            )}
            {slide < 2 ? (
              <Button
                type="button"
                size="sm"
                rightIcon={<ChevronRight className="h-4 w-4" />}
                onClick={() => setSlide((s) => (s < 2 ? ((s + 1) as 0 | 1 | 2) : s))}
              >
                Next
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                loading={saving}
                leftIcon={<CheckCircle2 className="h-4 w-4" />}
                onClick={handleComplete}
              >
                Get Started
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
