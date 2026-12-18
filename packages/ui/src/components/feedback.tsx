"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, Search, X } from "lucide-react";
import type { JobRecord } from "@terra/types";

export function EmptyState({
  title,
  description,
  icon,
  actions,
}: {
  title: string;
  description: string;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[4px] border border-[#244A5E]/60 bg-[#112430]/90 px-6 py-10 text-center">
      {icon && <div className="mb-3 text-[#5EC4D4]">{icon}</div>}
      <h3 className="font-serif text-lg font-medium text-[#E6F2F5]">{title}</h3>
      <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-[#8EB4C2]">{description}</p>
      {actions && <div className="mt-5 flex flex-wrap items-center justify-center gap-3">{actions}</div>}
    </div>
  );
}

export function ErrorState({
  title = "Operation Failed",
  detail,
  correlationId,
  howToFix,
  onRetry,
}: {
  title?: string;
  detail: string;
  correlationId?: string;
  howToFix?: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-[4px] border border-[#67D4E8]/70 bg-[#112430] p-4 text-left"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#67D4E8]" />
        <div className="min-w-0 flex-1">
          <h4 className="font-serif text-[15px] font-medium text-[#E6F2F5]">{title}</h4>
          <p className="mt-1 text-[13px] text-[#8EB4C2]">{detail}</p>
          {howToFix && (
            <p className="mt-1.5 font-mono text-[11px] text-[#5EC4D4]">Remedy: {howToFix}</p>
          )}
          {correlationId && (
            <p className="mt-1 font-mono text-[10px] text-[#8EB4C2]/80">
              Correlation ID: {correlationId}
            </p>
          )}
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="terra-focus-ring mt-3 rounded-[4px] border border-[#5EC4D4] bg-[#0B1A24] px-3 py-1 font-mono text-[11px] text-[#E6F2F5] hover:bg-[#244A5E]/40"
            >
              Retry Operation
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function SkeletonLoader({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2.5 animate-pulse" aria-busy="true" aria-label="Loading data">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-8 rounded-[4px] border border-[#244A5E]/30 bg-[#112430]/80"
          style={{ width: `${100 - (i % 3) * 12}%` }}
        />
      ))}
    </div>
  );
}

export function Tooltip({
  term,
  explanation,
}: {
  term: string;
  explanation: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex items-center gap-1">
      <span>{term}</span>
      <button
        type="button"
        aria-label={`Scientific definition of ${term}`}
        onClick={() => setOpen((o) => !o)}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        className="terra-focus-ring rounded-[4px] text-[#8EB4C2] hover:text-[#5EC4D4]"
      >
        <Info className="h-3.5 w-3.5" />
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute bottom-full left-0 z-40 mb-1.5 w-64 rounded-[4px] border border-[#244A5E] bg-[#E6F2F5] p-2.5 text-[11.5px] leading-snug text-[#0B1A24]"
        >
          {explanation}
        </span>
      )}
    </span>
  );
}

export function Dialog({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#08131A]/80 p-4"
    >
      <div className="w-full max-w-lg rounded-[4px] border border-[#244A5E] bg-[#112430] p-4">
        <div className="flex items-center justify-between border-b border-[#244A5E]/60 pb-2.5">
          <h3 className="font-serif text-base font-medium text-[#E6F2F5]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="terra-focus-ring rounded-[4px] p-1 text-[#8EB4C2] hover:text-[#E6F2F5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-3">{children}</div>
      </div>
    </div>
  );
}

export function Toast({
  message,
  tone = "info",
  onDismiss,
}: {
  message: string;
  tone?: "info" | "success" | "warning";
  onDismiss: () => void;
}) {
  const border =
    tone === "warning"
      ? "border-[#67D4E8]"
      : tone === "success"
        ? "border-[#8EB4C2]"
        : "border-[#5EC4D4]";
  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-[4px] border ${border} bg-[#112430] px-3.5 py-2.5 text-[12.5px] text-[#E6F2F5]`}
    >
      {tone === "success" ? (
        <CheckCircle2 className="h-4 w-4 text-[#8EB4C2]" />
      ) : (
        <Info className="h-4 w-4 text-[#5EC4D4]" />
      )}
      <span>{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="text-[#8EB4C2] hover:text-[#E6F2F5]"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export function CommandPalette({
  open,
  onClose,
  commands,
}: {
  open: boolean;
  onClose: () => void;
  commands: { id: string; label: string; category: string; onSelect: () => void }[];
}) {
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  if (!open) return null;
  const filtered = commands.filter((c) =>
    `${c.category} ${c.label}`.toLowerCase().includes(query.toLowerCase())
  );
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#08131A]/80 pt-20 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-[4px] border border-[#244A5E] bg-[#112430] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-[#244A5E]/60 px-3 py-2.5">
          <Search className="h-4 w-4 text-[#8EB4C2]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to module, coordinate search, or action…"
            className="w-full bg-transparent text-[13px] text-[#E6F2F5] placeholder:text-[#8EB4C2]/70 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="font-mono text-[10px] text-[#8EB4C2] hover:text-[#E6F2F5]"
          >
            ESC
          </button>
        </div>
        <div className="max-h-72 overflow-y-auto py-1">
          {filtered.map((cmd) => (
            <button
              key={cmd.id}
              type="button"
              onClick={() => {
                cmd.onSelect();
                onClose();
              }}
              className="flex w-full items-center justify-between px-3 py-2 text-left text-[12.5px] text-[#E6F2F5] hover:bg-[#0B1A24]"
            >
              <span>{cmd.label}</span>
              <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8EB4C2]">
                {cmd.category}
              </span>
            </button>
          ))}
          {filtered.length === 0 && (
            <div className="px-3 py-4 text-center text-[12px] text-[#8EB4C2]">
              No matching commands.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function JobProgress({
  job,
  onCancel,
}: {
  job: JobRecord;
  onCancel?: (jobId: string) => void;
}) {
  const active = job.status === "queued" || job.status === "running";
  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-[4px] border border-[#244A5E]/70 bg-[#0B1A24] p-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {active && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#5EC4D4]" />}
          <span className="truncate font-mono text-[11px] text-[#E6F2F5]">
            {job.job_type.toUpperCase()} · {job.stage_name}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-[11px] tabular-nums text-[#5EC4D4]">
            {job.progress}%
          </span>
          {active && onCancel && (
            <button
              type="button"
              onClick={() => onCancel(job.id)}
              className="rounded-[4px] border border-[#244A5E] px-1.5 py-0.5 font-mono text-[10px] text-[#8EB4C2] hover:text-[#E6F2F5]"
            >
              Cancel
            </button>
          )}
        </div>
      </div>
      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-[4px] bg-[#112430]">
        <div
          className="h-full transition-all duration-150"
          style={{
            width: `${job.progress}%`,
            backgroundColor:
              job.status === "failed"
                ? "#67D4E8"
                : job.status === "succeeded"
                  ? "#8EB4C2"
                  : "#5EC4D4",
          }}
        />
      </div>
      {job.error_message && (
        <div className="mt-1 font-mono text-[10px] text-[#67D4E8]">{job.error_message}</div>
      )}
    </div>
  );
}

export function Timeline({
  events,
}: {
  events: { id: string; timestamp: string; title: string; detail?: string }[];
}) {
  return (
    <ol className="space-y-2 border-l border-[#244A5E]/70 pl-3">
      {events.map((ev) => (
        <li key={ev.id} className="relative">
          <span
            className="absolute -left-[16.5px] top-1.5 h-2 w-2 rounded-full border border-[#5EC4D4] bg-[#0B1A24]"
            aria-hidden="true"
          />
          <div className="font-mono text-[10px] text-[#8EB4C2] tabular-nums">{ev.timestamp}</div>
          <div className="text-[12px] font-medium text-[#E6F2F5]">{ev.title}</div>
          {ev.detail && <div className="text-[11px] text-[#8EB4C2]">{ev.detail}</div>}
        </li>
      ))}
    </ol>
  );
}
