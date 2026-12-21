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
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input type="date" name="followUpDate" label="Follow-up date (optional)" />
        <label className="block text-sm font-medium">
          Priority
          <select
            name="priority"
            defaultValue="normal"
            className="border-border bg-background mt-1 block w-full rounded-lg border px-3 py-2 text-sm"
          >
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </select>
        </label>
      </div>
      <Input
        name="assignedStaffName"
        label="Assigned staff (optional)"
        placeholder="e.g. Counselor name"
      />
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
