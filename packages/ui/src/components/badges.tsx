"use client";

import React from "react";
import type { DataOrigin, ValidationStatus } from "@terra/types";

const ORIGIN_META: Record<
  DataOrigin,
  { label: string; title: string; bg: string; fg: string; border: string; pattern: string }
> = {
  measured: {
    label: "MEASURED",
    title: "Directly acquired from uploaded sensor instrumentation",
    bg: "bg-[#112430]",
    fg: "text-[#8EB4C2]",
    border: "border-[#8EB4C2]/60",
    pattern: "●",
  },
  derived: {
    label: "DERIVED",
    title: "Deterministic signal/radiometric processing of measured data",
    bg: "bg-[#112430]",
    fg: "text-[#5EC4D4]",
    border: "border-[#5EC4D4]/60",
    pattern: "◆",
  },
  inferred: {
    label: "INFERRED",
    title: "Probabilistic model output or interpretation requiring field validation",
    bg: "bg-[#173140]",
    fg: "text-[#67D4E8]",
    border: "border-dashed border-[#67D4E8]/80",
    pattern: "◈",
  },
  synthetic: {
    label: "SYNTHETIC",
    title: "Seeded demonstration data — never field-measured; exports watermarked",
    bg: "bg-[#1A6E82]",
    fg: "text-[#E6F2F5]",
    border: "border-[#5EC4D4]",
    pattern: "△",
  },
};

export function ProvenanceBadge({
  origin,
  compact = false,
}: {
  origin: DataOrigin;
  compact?: boolean;
}) {
  const m = ORIGIN_META[origin] ?? ORIGIN_META.inferred;
  return (
    <span
      title={m.title}
      aria-label={`Data origin: ${m.label}. ${m.title}`}
      className={`inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 font-mono text-[10px] font-medium tracking-[0.08em] uppercase ${m.bg} ${m.fg} ${m.border}`}
    >
      <span aria-hidden="true">{m.pattern}</span>
      {!compact ? m.label : m.label.slice(0, 5)}
    </span>
  );
}

export function ModeBadge({ isDemo, seed }: { isDemo: boolean; seed?: number | null }) {
  if (isDemo) {
    return (
      <span
        role="status"
        aria-label="Demonstration mode active with seeded synthetic data"
        className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#5EC4D4] bg-[#1A6E82] px-2 py-0.5 font-mono text-[11px] font-semibold tracking-[0.08em] text-[#E6F2F5]"
      >
        <span aria-hidden="true">△</span>
        DEMO MODE{seed !== null && seed !== undefined ? ` · SEED ${seed}` : ""}
      </span>
    );
  }
  return (
    <span
      role="status"
      aria-label="Live sensor data mode"
      className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#8EB4C2]/60 bg-[#112430] px-2 py-0.5 font-mono text-[11px] font-medium tracking-[0.08em] text-[#8EB4C2]"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-[#8EB4C2]" aria-hidden="true" />
      LIVE DATA
    </span>
  );
}

const STATUS_META: Record<
  ValidationStatus,
  { label: string; cls: string; glyph: string }
> = {
  unreviewed: {
    label: "UNREVIEWED",
    cls: "border-[#244A5E] bg-[#112430] text-[#5EC4D4]",
    glyph: "○",
  },
  confirmed: {
    label: "FIELD CONFIRMED",
    cls: "border-[#8EB4C2] bg-[#0B1A24] text-[#8EB4C2]",
    glyph: "✓",
  },
  false_positive: {
    label: "FALSE POSITIVE",
    cls: "border-[#244A5E] bg-[#112430] text-[#8EB4C2]/80",
    glyph: "×",
  },
  needs_field_check: {
    label: "FIELD CHECK REQ.",
    cls: "border-[#67D4E8] bg-[#1A6E82]/80 text-[#E6F2F5]",
    glyph: "!",
  },
};

export function ValidationStatusPill({ status }: { status: ValidationStatus }) {
  const m = STATUS_META[status] ?? STATUS_META.unreviewed;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-[4px] border px-2 py-0.5 font-mono text-[10px] tracking-[0.06em] ${m.cls}`}
    >
      <span aria-hidden="true">{m.glyph}</span>
      {m.label}
    </span>
  );
}

export function ConfidenceMeter({ value, label = "Confidence" }: { value: number; label?: string }) {
  const clamped = Math.max(0, Math.min(1, value));
  const pct = Math.round(clamped * 100);
  return (
    <div className="flex flex-col gap-1" aria-label={`${label}: ${pct}%`}>
      <div className="flex items-center justify-between font-mono text-[11px] text-[#8EB4C2]">
        <span>{label}</span>
        <span className="tabular-nums text-[#E6F2F5]">{clamped.toFixed(2)}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-[4px] bg-[#0B1A24] border border-[#244A5E]/60">
        <div
          className="h-full transition-all duration-150"
          style={{
            width: `${pct}%`,
            backgroundColor: clamped >= 0.7 ? "#67D4E8" : clamped >= 0.45 ? "#5EC4D4" : "#8EB4C2",
          }}
        />
      </div>
    </div>
  );
}

export function UncertaintyBar({ value, label = "Uncertainty (±σ)" }: { value: number; label?: string }) {
  const clamped = Math.max(0, Math.min(1, value));
  const pct = Math.round(clamped * 100);
  return (
    <div className="flex flex-col gap-1" aria-label={`${label}: ${clamped.toFixed(2)}`}>
      <div className="flex items-center justify-between font-mono text-[11px] text-[#8EB4C2]">
        <span>{label}</span>
        <span className="tabular-nums text-[#5EC4D4]">±{clamped.toFixed(2)}</span>
      </div>
      <div className="relative h-1.5 w-full overflow-hidden rounded-[4px] bg-[#0B1A24] border border-[#244A5E]/60">
        <div
          className="h-full opacity-85"
          style={{
            width: `${pct}%`,
            backgroundImage:
              "repeating-linear-gradient(45deg, #8EB4C2, #8EB4C2 3px, #112430 3px, #112430 6px)",
          }}
        />
      </div>
    </div>
  );
}

export function ModalityAgreementGlyph({
  agreement,
  hsiShare,
  gprShare,
}: {
  agreement: number;
  hsiShare?: number;
  gprShare?: number;
}) {
  const status =
    agreement >= 0.55
      ? { label: "Concordant", color: "text-[#8EB4C2]", icon: "⇄" }
      : agreement >= 0.1
        ? { label: "Partial", color: "text-[#5EC4D4]", icon: "⇌" }
        : { label: "Divergent", color: "text-[#67D4E8]", icon: "≠" };
  return (
    <div className="inline-flex items-center gap-2 font-mono text-[11px]">
      <span className={`font-semibold ${status.color}`} title={`Agreement score: ${agreement.toFixed(2)}`}>
        {status.icon} {status.label} ({agreement.toFixed(2)})
      </span>
      {hsiShare !== undefined && gprShare !== undefined && (
        <span className="text-[#8EB4C2] tabular-nums">
          HSI {Math.round(hsiShare * 100)}% / GPR {Math.round(gprShare * 100)}%
        </span>
      )}
    </div>
  );
}
