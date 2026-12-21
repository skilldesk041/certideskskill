"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function StudentProfileNoteForm({
  action,
}: {
  action: (
    state: { error: string; success: boolean },
    form: FormData
  ) => Promise<{ error: string; success: boolean }>;
}) {
  const [state, submit, pending] = useActionState(action, { error: "", success: false });
  return (
    <form action={submit} className="space-y-3">
      <label className="block text-sm font-medium">
        Note
        <textarea
          name="text"
          required
          maxLength={1000}
          rows={3}
          className="border-border bg-background mt-1 block w-full rounded-lg border p-2 text-sm"
        />
      </label>
      <Input type="date" name="followUpDate" label="Follow-up date (optional)" />
      <Button type="submit" loading={pending} size="sm">
        Save note
      </Button>
      {state.error && (
        <p role="alert" className="text-danger text-sm">
          {state.error}
        </p>
      )}
      {state.success && (
        <p role="status" className="text-success text-sm">
          Note saved.
        </p>
      )}
    </form>
  );
}
