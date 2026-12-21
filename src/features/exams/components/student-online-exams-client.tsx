"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  Play,
  Printer,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  ExamAttemptRecord,
  ExamQuestionAnalysisItem,
  ExamResultRecord,
  OnlineExamRecord,
} from "@/types/online-exam";

interface StudentOnlineExamsClientProps {
  exams: OnlineExamRecord[];
  attempts: ExamAttemptRecord[];
  declaredResults: ExamResultRecord[];
}

interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  totalMs: number;
}

function getCountdown(targetIso: string, nowMs: number): CountdownParts {
  const targetMs = Date.parse(targetIso);
  const diff = Math.max(0, targetMs - nowMs);
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return { days, hours, minutes, seconds, totalMs: diff };
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

export function StudentOnlineExamsClient({
  exams,
  attempts,
  declaredResults,
}: StudentOnlineExamsClientProps) {
  const router = useRouter();
  const [nowMs, setNowMs] = React.useState<number | null>(null);
  const [startingExamId, setStartingExamId] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  // Future exam countdown modal state
  const [upcomingExam, setUpcomingExam] = React.useState<OnlineExamRecord | null>(null);

  // Report / Analysis modal state
  const [reportExam, setReportExam] = React.useState<OnlineExamRecord | null>(null);
  const [reportResult, setReportResult] = React.useState<ExamResultRecord | null>(null);
  const [reportLoading, setReportLoading] = React.useState(false);
  const [reportError, setReportError] = React.useState<string | null>(null);
  const [reportAnalysis, setReportAnalysis] = React.useState<
    ExamQuestionAnalysisItem[] | null
  >(null);

  // Tick every second when upcoming modal is open, or every 30s otherwise
  React.useEffect(() => {
    const initTimer = window.setTimeout(() => setNowMs(Date.now()), 0);
    const intervalMs = upcomingExam ? 1000 : 30000;
    const timer = window.setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(timer);
    };
  }, [upcomingExam]);

  async function handleStartExam(exam: OnlineExamRecord) {
    const startMs = Date.parse(exam.windowStartAt);
    if (nowMs !== null && nowMs < startMs) {
      setUpcomingExam(exam);
      return;
    }

    setErrorMsg(null);
    setStartingExamId(exam.id);
    try {
      const res = await fetch("/api/student/exams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ examId: exam.id }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { attempt?: ExamAttemptRecord };
        error?: { message?: string };
      };
      if (!res.ok || !json.data?.attempt) {
        setErrorMsg(json.error?.message ?? "Unable to start examination.");
        return;
      }
      setUpcomingExam(null);
      router.push(`/student/exams/${exam.id}/attempt/${json.data.attempt.id}`);
    } catch {
      setErrorMsg("Network error while starting examination.");
    } finally {
      setStartingExamId(null);
    }
  }

  async function handleOpenReport(exam: OnlineExamRecord, result: ExamResultRecord) {
    setReportExam(exam);
    setReportResult(result);
    setReportAnalysis(null);
    setReportError(null);
    setReportLoading(true);
    try {
      const res = await fetch(
        `/api/student/exams/${exam.id}/analysis?attemptId=${encodeURIComponent(result.attemptId)}`
      );
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { analysis?: ExamQuestionAnalysisItem[] };
        error?: { message?: string };
      };
      if (!res.ok) {
        setReportError(json.error?.message ?? "Detailed answer review is not available.");
      } else {
        setReportAnalysis(json.data?.analysis ?? []);
      }
    } catch {
      setReportError("Unable to load detailed report.");
    } finally {
      setReportLoading(false);
    }
  }

  const upcomingCountdown =
    upcomingExam && nowMs !== null
      ? getCountdown(upcomingExam.windowStartAt, nowMs)
      : null;

  return (
    <div className="space-y-6">
      {errorMsg ? (
        <div className="border-danger/30 bg-danger/10 text-danger rounded-lg border px-4 py-3 text-xs font-medium">
          {errorMsg}
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Assigned Online Examinations ({exams.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="divide-border divide-y text-xs">
            {exams.length === 0 ? (
              <p className="text-muted py-6 text-center">
                No online examinations assigned to your batch yet.
              </p>
            ) : (
              exams.map((exam) => {
                const examAttempts = attempts.filter((a) => a.examId === exam.id);
                const inProgress = examAttempts.find((a) => a.status === "in_progress");
                const latestAttempt = examAttempts[0];
                const result = declaredResults.find((r) => r.examId === exam.id);

                const winStartMs = Date.parse(exam.windowStartAt);
                const winEndMs = Date.parse(exam.windowEndAt);
                const isUpcoming = nowMs !== null && nowMs < winStartMs;
                const isClosed = nowMs !== null && nowMs > winEndMs;
                const canTake =
                  !inProgress &&
                  !result &&
                  examAttempts.length < exam.allowedAttempts &&
                  !isClosed &&
                  (exam.status === "published" || exam.status === "in_progress");

                return (
                  <div
                    key={exam.id}
                    onClick={() => {
                      if (isUpcoming && !inProgress && !result) {
                        setUpcomingExam(exam);
                      }
                    }}
                    className={`flex flex-wrap items-center justify-between gap-3 py-3.5 ${
                      isUpcoming && !inProgress && !result
                        ? "hover:bg-surface/60 cursor-pointer rounded-md px-2 transition-colors"
                        : ""
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-foreground text-sm font-semibold">
                          {exam.title} ({exam.code})
                        </p>
                        {isUpcoming ? (
                          <Badge variant="warning">Upcoming</Badge>
                        ) : isClosed ? (
                          <Badge variant="outline">Closed</Badge>
                        ) : (
                          <Badge variant="success">Live</Badge>
                        )}
                      </div>
                      <p className="text-muted">
                        Duration: {exam.durationMinutes} min · Max {exam.maxMarks} marks ·
                        Pass {exam.passingMarks} · Window:{" "}
                        {formatDateTime(exam.windowStartAt)} →{" "}
                        {formatDateTime(exam.windowEndAt)}
                      </p>
                    </div>

                    <div
                      className="flex items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {result ? (
                        <>
                          <Badge variant={result.passed ? "success" : "danger"}>
                            {result.obtainedMarks}/{result.maxMarks} ({result.grade})
                          </Badge>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleOpenReport(exam, result)}
                          >
                            <FileText className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                            View Report
                          </Button>
                        </>
                      ) : inProgress ? (
                        <Link
                          prefetch={false}
                          href={`/student/exams/${exam.id}/attempt/${inProgress.id}`}
                          className="bg-primary text-primary-foreground inline-flex items-center rounded-md px-3 py-1.5 text-xs font-semibold hover:opacity-90"
                        >
                          <Play className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                          Resume Exam
                        </Link>
                      ) : canTake ? (
                        <Button
                          size="sm"
                          onClick={() => void handleStartExam(exam)}
                          disabled={startingExamId === exam.id}
                        >
                          {isUpcoming ? (
                            <>
                              <Clock className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                              View Schedule
                            </>
                          ) : startingExamId === exam.id ? (
                            "Starting..."
                          ) : (
                            <>
                              <Play className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                              Take Exam
                            </>
                          )}
                        </Button>
                      ) : latestAttempt ? (
                        <Badge variant="default">Submitted (Awaiting Result)</Badge>
                      ) : (
                        <Badge variant="outline">Window Closed</Badge>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </CardContent>
      </Card>

      {/* Upcoming Exam Countdown Modal */}
      <Modal
        open={Boolean(upcomingExam)}
        onClose={() => setUpcomingExam(null)}
        title={
          upcomingExam ? `${upcomingExam.title} (${upcomingExam.code})` : "Exam Schedule"
        }
      >
        {upcomingExam && upcomingCountdown ? (
          <div className="space-y-4 text-xs">
            <div className="border-border bg-surface/60 space-y-2 rounded-lg border p-3.5">
              <div className="text-foreground flex items-center gap-2 font-semibold">
                <Calendar className="text-primary h-4 w-4" aria-hidden="true" />
                <span>Exam Start Date &amp; Time</span>
              </div>
              <p className="text-foreground text-sm font-bold">
                {formatDateTime(upcomingExam.windowStartAt)}
              </p>
              <p className="text-muted">
                Closes: {formatDateTime(upcomingExam.windowEndAt)} · Duration:{" "}
                {upcomingExam.durationMinutes} min · Max Marks: {upcomingExam.maxMarks}
              </p>
            </div>

            {upcomingCountdown.totalMs > 0 ? (
              <div className="space-y-2 text-center">
                <p className="text-muted font-medium tracking-wide uppercase">
                  Starts In
                </p>
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { label: "Days", value: upcomingCountdown.days },
                    { label: "Hours", value: upcomingCountdown.hours },
                    { label: "Mins", value: upcomingCountdown.minutes },
                    { label: "Secs", value: upcomingCountdown.seconds },
                  ].map((unit) => (
                    <div
                      key={unit.label}
                      className="border-border bg-surface rounded-lg border py-2.5"
                    >
                      <p className="text-foreground text-xl font-bold tabular-nums">
                        {String(unit.value).padStart(2, "0")}
                      </p>
                      <p className="text-muted text-[11px]">{unit.label}</p>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="border-success/30 bg-success/10 text-success rounded-lg border p-3 text-center font-semibold">
                The examination window is now open! You can start your exam.
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setUpcomingExam(null)}>
                Close
              </Button>
              {upcomingCountdown.totalMs === 0 ? (
                <Button
                  size="sm"
                  onClick={() => void handleStartExam(upcomingExam)}
                  disabled={startingExamId === upcomingExam.id}
                >
                  {startingExamId === upcomingExam.id ? "Starting..." : "Start Exam Now"}
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Exam Report & Answer Analysis Modal */}
      <Modal
        open={Boolean(reportExam && reportResult)}
        onClose={() => {
          setReportExam(null);
          setReportResult(null);
          setReportAnalysis(null);
        }}
        title={reportExam ? `Exam Report: ${reportExam.title}` : "Exam Report"}
      >
        {reportExam && reportResult ? (
          <div className="space-y-4 text-xs">
            <div className="border-border bg-surface/60 grid grid-cols-2 gap-3 rounded-lg border p-3.5 sm:grid-cols-4">
              <div>
                <p className="text-muted">Score</p>
                <p className="text-foreground text-sm font-bold">
                  {reportResult.obtainedMarks} / {reportResult.maxMarks}
                </p>
              </div>
              <div>
                <p className="text-muted">Percentage</p>
                <p className="text-foreground text-sm font-bold">
                  {reportResult.percentage.toFixed(1)}%
                </p>
              </div>
              <div>
                <p className="text-muted">Grade</p>
                <p className="text-foreground text-sm font-bold">{reportResult.grade}</p>
              </div>
              <div>
                <p className="text-muted">Status</p>
                <Badge variant={reportResult.passed ? "success" : "danger"}>
                  {reportResult.passed ? "PASSED" : "FAILED"}
                </Badge>
              </div>
            </div>

            {reportLoading ? (
              <p className="text-muted py-6 text-center">
                Loading detailed question analysis...
              </p>
            ) : reportError ? (
              <p className="text-muted py-4 text-center">{reportError}</p>
            ) : reportAnalysis && reportAnalysis.length > 0 ? (
              <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
                {reportAnalysis.map((item, idx) => (
                  <div
                    key={item.questionId}
                    className="border-border space-y-1 rounded-lg border p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-foreground font-semibold">
                        Q{idx + 1}. {item.questionText}
                      </p>
                      {item.isCorrect ? (
                        <CheckCircle2
                          className="text-success h-4 w-4 shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <XCircle
                          className="text-danger h-4 w-4 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <p className="text-muted">
                      Marks: {item.marksAwarded} / {item.maxMarks}
                    </p>
                    {item.explanation ? (
                      <p className="text-muted italic">Note: {item.explanation}</p>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => window.print()}>
                <Printer className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Print Report
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setReportExam(null);
                  setReportResult(null);
                }}
              >
                Close
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="border-border bg-card w-full max-w-lg rounded-xl border p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-foreground text-base font-bold">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-muted hover:text-foreground rounded px-2 py-1 text-xs font-semibold"
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
