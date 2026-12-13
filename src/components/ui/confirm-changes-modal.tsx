"use client";

import * as React from "react";
import { AlertTriangle, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ResponsiveFormModal } from "@/components/ui/responsive-form-modal";

export interface ChangedFieldItem {
  label: string;
  previousValue: string;
  newValue: string;
}

export interface ConfirmChangesModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  title?: string;
  recordLabel: string;
  changes: ChangedFieldItem[];
  confirmLabel?: string;
  loading?: boolean;
}

export function ConfirmChangesModal({
  open,
  onClose,
  onConfirm,
  title = "Confirm Changes",
  recordLabel,
  changes,
  confirmLabel = "Confirm Changes",
  loading = false,
}: ConfirmChangesModalProps) {
  return (
    <ResponsiveFormModal
      open={open}
      onClose={onClose}
      title={title}
      description={`Review changes to ${recordLabel} before saving.`}
      maxWidthClassName="max-w-lg"
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            You are about to update <strong>{recordLabel}</strong>. Please verify the
            modified fields below.
          </span>
        </div>

        <div className="max-h-64 space-y-2 overflow-y-auto rounded-lg border border-border bg-surface-muted/40 p-3">
          {changes.map((item) => (
            <div
              key={item.label}
              className="rounded-md border border-border bg-surface p-2.5 text-xs"
            >
              <p className="font-semibold text-foreground">{item.label}</p>
              <div className="mt-1 grid grid-cols-1 gap-1 sm:grid-cols-2">
                <div className="text-muted">
                  <span className="font-medium">Previous:</span>{" "}
                  <span className="line-through">{item.previousValue || "—"}</span>
                </div>
                <div className="text-emerald-700">
                  <span className="font-medium">New:</span>{" "}
                  <span className="font-semibold">{item.newValue || "—"}</span>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => void onConfirm()}
            disabled={loading}
          >
            <Check className="mr-1.5 h-4 w-4" />
            {loading ? "Saving..." : confirmLabel}
          </Button>
        </div>
      </div>
    </ResponsiveFormModal>
  );
}
