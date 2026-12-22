"use client";

import * as React from "react";
import { ExternalLink, MessageCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { buildWhatsAppLink } from "@/lib/finance/fee-followups";

export function WhatsAppPreviewModal({
  open,
  onClose,
  recipientLabel,
  phone,
  initialMessage,
}: {
  open: boolean;
  onClose: () => void;
  recipientLabel: string;
  phone: string | null | undefined;
  initialMessage: string;
}) {
  const [message, setMessage] = React.useState(initialMessage);
  const [prevOpen, setPrevOpen] = React.useState(open);
  const [prevInitialMessage, setPrevInitialMessage] = React.useState(initialMessage);

  if (open !== prevOpen || initialMessage !== prevInitialMessage) {
    setPrevOpen(open);
    setPrevInitialMessage(initialMessage);
    if (open) {
      setMessage(initialMessage);
    }
  }

  if (!open) return null;

  const waUrl = buildWhatsAppLink(phone, message);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Preview WhatsApp Reminder"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="border-border bg-background w-full max-w-lg rounded-2xl border p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-foreground flex items-center gap-2 text-base font-bold">
            <MessageCircle className="h-4 w-4 text-emerald-600" />
            WhatsApp Preview — {recipientLabel}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-muted hover:bg-surface rounded-lg p-1"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-muted mb-3 text-xs">
          Phone: <span className="text-foreground font-mono">{phone || "Missing"}</span>.
          Opening WhatsApp does <strong>not</strong> automatically mark this message as
          delivered.
        </p>

        <Textarea
          label="Editable Message"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={5}
        />

        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          {waUrl ? (
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onClose}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Open WhatsApp
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : (
            <Button type="button" size="sm" disabled>
              Invalid Phone Number
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
