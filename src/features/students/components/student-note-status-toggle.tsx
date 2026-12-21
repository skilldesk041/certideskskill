"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Clock } from "lucide-react";

export function StudentNoteStatusToggle({
  studentId,
  noteId,
  status,
}: {
  studentId: string;
  noteId: string;
  status: "pending" | "completed";
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const nextStatus = status === "completed" ? "pending" : "completed";

  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const res = await fetch(
            `/api/institute/students/${encodeURIComponent(studentId)}/lifecycle`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "update_note_status",
                noteId,
                status: nextStatus,
              }),
            }
          );
          if (res.ok) router.refresh();
        } finally {
          setBusy(false);
        }
      }}
      className={
        "inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors " +
        (status === "completed"
          ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
          : "border-border bg-surface text-muted hover:text-foreground")
      }
    >
      {status === "completed" ? (
        <CheckCircle2 className="size-3" aria-hidden />
      ) : (
        <Clock className="size-3" aria-hidden />
      )}
      {status === "completed" ? "Completed" : "Mark done"}
    </button>
  );
}
