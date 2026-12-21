"use client";

import { useId, useRef, type ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight, X } from "lucide-react";

export function DashboardKpi({
  label,
  value,
  detail,
  className,
  icon,
  children,
  href,
}: {
  label: string;
  value: string;
  detail: string;
  className: string;
  icon: ReactNode;
  children: ReactNode;
  href: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
        className={`border-border min-w-0 cursor-pointer rounded-2xl border px-3 py-4 text-left transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 sm:px-5 sm:py-5 ${className}`}
      >
        <span className="flex items-center gap-2">
          <span className="rounded-xl bg-current/10 p-2">{icon}</span>
          <span className="text-foreground flex-1 text-xs font-semibold sm:text-sm">
            {label}
          </span>
          <ArrowUpRight className="size-4 shrink-0" aria-hidden />
        </span>
        <strong className="text-foreground mt-2 block text-xl tracking-tight break-words tabular-nums sm:text-2xl">
          {value}
        </strong>
        <span className="mt-1.5 block text-xs leading-relaxed">{detail}</span>
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="bg-card text-foreground border-border fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-md overflow-auto rounded-2xl border p-5 shadow-xl backdrop:bg-slate-950/60 sm:p-6"
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h3 id={titleId} className="text-lg font-bold">
              {label} breakdown
            </h3>
            <p className="text-muted mt-1 text-sm">{detail}</p>
          </div>
          <button
            type="button"
            aria-label="Close breakdown"
            className="hover:bg-surface rounded-lg p-2"
            onClick={() => dialog.current?.close()}
          >
            <X className="size-5" aria-hidden />
          </button>
        </div>
        {children}
        <Link
          prefetch={false}
          href={href}
          className="text-primary mt-4 inline-flex items-center gap-1 text-sm font-semibold hover:underline"
        >
          Open {href.endsWith("/fees") ? "fee ledger" : "student directory"}{" "}
          <ArrowUpRight className="size-4" aria-hidden />
        </Link>
      </dialog>
    </>
  );
}
