"use client";

import * as React from "react";
import { CheckCircle2, AlertCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { DefaultCourseTemplate } from "@/services/default-courses.service";

export function DefaultCoursesClient({
  initialCourses,
}: {
  initialCourses: DefaultCourseTemplate[];
}) {
  const [courses, setCourses] = React.useState(initialCourses);
  const [prices, setPrices] = React.useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const c of initialCourses) {
      init[c.key] = String(Math.round(c.admissionFeePaise / 100));
    }
    return init;
  });
  const [savingKey, setSavingKey] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const handleSave = async (key: string) => {
    setMessage(null);
    const val = Number(prices[key]);
    if (!Number.isFinite(val) || val < 0) {
      setMessage({ type: "error", text: "Enter a valid non-negative price in ₹." });
      return;
    }
    setSavingKey(key);
    try {
      const res = await fetch("/api/su/default-courses", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, admissionFeeRupees: val }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { course: DefaultCourseTemplate };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setMessage({
          type: "error",
          text: json.error?.message ?? "Failed to update admission price.",
        });
        return;
      }
      setCourses((prev) =>
        prev.map((c) => (c.key === key ? json.data!.course : c))
      );
      setMessage({
        type: "success",
        text: `Updated admission price for ${json.data.course.name} to ₹${val}.`,
      });
    } catch {
      setMessage({ type: "error", text: "Network error while updating price." });
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-foreground text-2xl font-bold tracking-tight">
          Default Courses &amp; Admission Pricing
        </h1>
        <p className="text-muted mt-1 text-sm">
          Control the admission price of all default courses. Updates apply to new
          institutes and sync to existing institutes using these default courses.
        </p>
      </div>

      {message ? (
        <div
          className={`flex items-center gap-2 rounded-lg border p-3 text-sm ${
            message.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
              : "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
          }`}
        >
          {message.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{message.text}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4">
        {courses.map((course) => (
          <Card key={course.key}>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">{course.name}</CardTitle>
                  <p className="text-muted mt-1 text-xs">
                    {course.category} • {course.durationLabel} • Code: {course.code}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={course.marksheetEnabled ? "success" : "outline"}>
                    Marksheet: {course.marksheetEnabled ? "Yes" : "No"}
                  </Badge>
                  <Badge variant="primary">
                    Current: ₹{(course.admissionFeePaise / 100).toFixed(0)}
                  </Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {course.subjects.map((sub) => (
                  <span
                    key={sub}
                    className="border-border bg-surface text-muted rounded-md border px-2 py-0.5 text-xs"
                  >
                    {sub}
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-48">
                  <Input
                    label="Admission Price (₹)"
                    type="number"
                    min={0}
                    value={prices[course.key] ?? ""}
                    onChange={(e) =>
                      setPrices((prev) => ({
                        ...prev,
                        [course.key]: e.target.value,
                      }))
                    }
                  />
                </div>
                <Button
                  size="md"
                  loading={savingKey === course.key}
                  onClick={() => handleSave(course.key)}
                >
                  Save Price
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
