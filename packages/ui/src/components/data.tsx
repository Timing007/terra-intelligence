"use client";

import React, { useMemo, useState } from "react";
import { ArrowDownUp, CheckCircle2, Eye, EyeOff, ShieldAlert, Upload } from "lucide-react";
import type {
  AnomalyRecord,
  FileValidationReport as FileValidationReportType,
  LayerConfig,
  ValidationStatus,
} from "@terra/types";
import { SCIENTIFIC_SCALES, scaleCssGradient, type ScientificScaleId } from "../scales";
import {
  ConfidenceMeter,
  ModalityAgreementGlyph,
  ProvenanceBadge,
  UncertaintyBar,
  ValidationStatusPill,
} from "./badges";

export function ColorScaleLegend({ scaleId }: { scaleId: ScientificScaleId }) {
  const def = SCIENTIFIC_SCALES[scaleId];
  return (
    <div className="rounded-[4px] border border-[#244A5E]/60 bg-[#0B1A24]/90 p-2">
      <div className="flex items-center justify-between font-mono text-[10px] text-[#E6F2F5]">
        <span>{def.label}</span>
        <span className="text-[#8EB4C2]">{def.units}</span>
      </div>
      <div
        className="mt-1.5 h-2.5 w-full rounded-[2px] border border-[#244A5E]/80"
        style={{ background: scaleCssGradient(scaleId) }}
        aria-label={`${def.label} color scale from ${def.ticks[0]} to ${def.ticks[def.ticks.length - 1]}`}
      />
      <div className="mt-1 flex justify-between font-mono text-[9.5px] text-[#8EB4C2] tabular-nums">
        {def.ticks.map((t, i) => (
          <span key={i}>{t}</span>
        ))}
      </div>
      {def.patternHint && (
        <div className="mt-1 font-mono text-[9px] text-[#8EB4C2]/80">{def.patternHint}</div>
      )}
    </div>
  );
}

export function LayerPanel({
  layers,
  onChange,
}: {
  layers: LayerConfig[];
  onChange: (next: LayerConfig[]) => void;
}) {
  const updateLayer = (id: string, patch: Partial<LayerConfig>) => {
    onChange(layers.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  return (
    <div className="space-y-2">
      {layers.map((layer) => (
        <div
          key={layer.id}
          className="rounded-[4px] border border-[#244A5E]/60 bg-[#0B1A24] p-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => updateLayer(layer.id, { visible: !layer.visible })}
              aria-pressed={layer.visible}
              className="terra-focus-ring flex items-center gap-2 text-left text-[12px] font-medium text-[#E6F2F5]"
            >
              {layer.visible ? (
                <Eye className="h-3.5 w-3.5 text-[#5EC4D4]" />
              ) : (
                <EyeOff className="h-3.5 w-3.5 text-[#8EB4C2]/60" />
              )}
              <span className={layer.visible ? "text-[#E6F2F5]" : "text-[#8EB4C2]"}>
                {layer.label}
              </span>
            </button>
            <ProvenanceBadge origin={layer.origin} compact />
          </div>
          {layer.visible && (
            <div className="mt-2 space-y-2">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10px] text-[#8EB4C2]">Opacity</span>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={layer.opacity}
                  aria-label={`${layer.label} opacity`}
                  onChange={(e) => updateLayer(layer.id, { opacity: Number(e.target.value) })}
                  className="h-1 flex-1 accent-[#5EC4D4]"
                />
                <span className="w-8 text-right font-mono text-[10px] tabular-nums text-[#5EC4D4]">
                  {Math.round(layer.opacity * 100)}%
                </span>
              </div>
              {layer.scaleId && <ColorScaleLegend scaleId={layer.scaleId} />}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export interface DataColumn<T> {
  key: string;
  label: string;
  sortValue?: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
  align?: "left" | "right";
}

export function DataTable<T extends { id: string }>({
  rows,
  columns,
  selectedIds,
  onToggleSelect,
  onRowClick,
  emptyLabel = "No records match the current filter.",
}: {
  rows: T[];
  columns: DataColumn<T>[];
  selectedIds?: Set<string>;
  onToggleSelect?: (id: string) => void;
  onRowClick?: (row: T) => void;
  emptyLabel?: string;
}) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortAsc, setSortAsc] = useState(false);

  const sorted = useMemo(() => {
    if (!sortKey) return rows;
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) return rows;
    const fn = col.sortValue;
    return [...rows].sort((a, b) => {
      const va = fn(a);
      const vb = fn(b);
      if (va < vb) return sortAsc ? -1 : 1;
      if (va > vb) return sortAsc ? 1 : -1;
      return 0;
    });
  }, [rows, columns, sortKey, sortAsc]);

  if (rows.length === 0) {
    return (
      <div className="rounded-[4px] border border-[#244A5E]/60 bg-[#112430] p-6 text-center text-[12.5px] text-[#8EB4C2]">
        {emptyLabel}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-[4px] border border-[#244A5E]/60 bg-[#112430]">
      <table className="w-full border-collapse text-left text-[12px]">
        <thead className="border-b border-[#244A5E]/70 bg-[#0B1A24]">
          <tr>
            {onToggleSelect && <th className="w-8 px-2.5 py-2" aria-label="Select" />}
            {columns.map((col) => (
              <th
                key={col.key}
                className={`px-3 py-2 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-[#8EB4C2] ${
                  col.align === "right" ? "text-right" : "text-left"
                }`}
              >
                {col.sortValue ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (sortKey === col.key) setSortAsc((s) => !s);
                      else {
                        setSortKey(col.key);
                        setSortAsc(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 hover:text-[#E6F2F5]"
                  >
                    {col.label}
                    <ArrowDownUp className="h-3 w-3" />
                  </button>
                ) : (
                  col.label
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#244A5E]/40">
          {sorted.map((row) => (
            <tr
              key={row.id}
              onClick={() => onRowClick?.(row)}
              className={`${onRowClick ? "cursor-pointer hover:bg-[#173140]" : ""} transition-colors`}
            >
              {onToggleSelect && (
                <td className="px-2.5 py-2" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    checked={selectedIds?.has(row.id) ?? false}
                    onChange={() => onToggleSelect(row.id)}
                    aria-label={`Select row ${row.id}`}
                    className="accent-[#5EC4D4]"
                  />
                </td>
              )}
              {columns.map((col) => (
                <td
                  key={col.key}
                  className={`px-3 py-2 text-[#E6F2F5] ${
                    col.align === "right" ? "text-right" : "text-left"
                  }`}
                >
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Selected Anomaly Card rendered in warm Ivory (#E6F2F5) per Section 2.5 & 4.2.
 */
export function AnomalyCard({
  anomaly,
  onUpdateStatus,
}: {
  anomaly: AnomalyRecord;
  onUpdateStatus?: (id: string, status: ValidationStatus, notes?: string) => void;
}) {
  const [notes, setNotes] = useState(anomaly.analyst_notes || "");
  const topWaves = (anomaly.explainability?.top_wavelengths_nm as
    | { wavelength_nm: number; weight: number }[]
    | undefined) ?? [];

  return (
    <div className="rounded-[4px] border border-[#244A5E] bg-[#E6F2F5] p-4 text-[#0B1A24]">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#244A5E]/30 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-bold tracking-wide text-[#0B1A24]">
              {anomaly.anomaly_code}
            </span>
            <ProvenanceBadge origin={anomaly.origin} />
          </div>
          <p className="mt-1 font-serif text-[15px] font-semibold text-[#0B1A24]">
            {anomaly.classification_hypothesis}
          </p>
        </div>
        <ValidationStatusPill status={anomaly.validation_status} />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 font-mono text-[11px] sm:grid-cols-4">
        <div>
          <div className="text-[9.5px] uppercase text-[#244A5E]">Coordinates (WGS84)</div>
          <div className="font-semibold tabular-nums">
            {anomaly.centroid_lat.toFixed(6)}, {anomaly.centroid_lon.toFixed(6)}
          </div>
        </div>
        <div>
          <div className="text-[9.5px] uppercase text-[#244A5E]">Depth Interval</div>
          <div className="font-semibold tabular-nums">
            {anomaly.depth_min_m.toFixed(2)} – {anomaly.depth_max_m.toFixed(2)} m
          </div>
        </div>
        <div>
          <div className="text-[9.5px] uppercase text-[#244A5E]">Footprint Area</div>
          <div className="font-semibold tabular-nums">{anomaly.area_m2.toFixed(1)} m²</div>
        </div>
        <div>
          <div className="text-[9.5px] uppercase text-[#244A5E]">Confidence / Unc.</div>
          <div className="font-semibold tabular-nums">
            {anomaly.fusion_confidence.toFixed(2)} (±{anomaly.uncertainty.toFixed(2)})
          </div>
        </div>
      </div>

      <div className="mt-3 rounded-[4px] border border-[#244A5E]/30 bg-[#0B1A24] p-2.5 text-[#E6F2F5]">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#5EC4D4]">
            Explainability & Modality Evidence
          </span>
          <ModalityAgreementGlyph
            agreement={anomaly.modality_agreement}
            hsiShare={anomaly.hsi_contribution}
            gprShare={anomaly.gpr_contribution}
          />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <ConfidenceMeter value={anomaly.fusion_confidence} label="Fusion Probability" />
          <UncertaintyBar value={anomaly.uncertainty} label="Combined Uncertainty" />
        </div>
        {topWaves.length > 0 && (
          <div className="mt-2 font-mono text-[10.5px] text-[#8EB4C2]">
            Key HSI bands:{" "}
            {topWaves.map((w) => `${w.wavelength_nm} nm (${Math.round(w.weight * 100)}%)`).join(" · ")}
          </div>
        )}
      </div>

      {onUpdateStatus && (
        <div className="mt-3 space-y-2 border-t border-[#244A5E]/30 pt-3">
          <label className="block font-mono text-[10px] uppercase tracking-[0.08em] text-[#244A5E]">
            Analyst Field Notes
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="mt-1 w-full rounded-[4px] border border-[#244A5E]/50 bg-white/80 p-2 font-sans text-[12px] text-[#0B1A24]"
              placeholder="Record field validation observations or follow-up geophysical survey notes…"
            />
          </label>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["needs_field_check", "Flag Field Check"],
                ["confirmed", "Confirm"],
                ["false_positive", "False Positive"],
                ["unreviewed", "Reset"],
              ] as [ValidationStatus, string][]
            ).map(([st, lbl]) => (
              <button
                key={st}
                type="button"
                onClick={() => onUpdateStatus(anomaly.id, st, notes)}
                className="rounded-[4px] border border-[#244A5E] bg-[#112430] px-2.5 py-1 font-mono text-[10.5px] text-[#E6F2F5] hover:bg-[#0B1A24]"
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function UploadDropzone({
  onSelectFile,
  accept = ".npz,.npy,.tif,.tiff,.dzt,.hdr,.json,.geojson",
  busy = false,
}: {
  onSelectFile: (file: File) => void;
  accept?: string;
  busy?: boolean;
}) {
  const [dragOver, setDragOver] = useState(false);

  return (
    <label
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f) onSelectFile(f);
      }}
      className={`flex cursor-pointer flex-col items-center justify-center rounded-[4px] border border-dashed p-6 text-center transition-colors ${
        dragOver ? "border-[#5EC4D4] bg-[#173140]" : "border-[#244A5E] bg-[#0B1A24]/70"
      }`}
    >
      <Upload className="h-6 w-6 text-[#5EC4D4]" />
      <span className="mt-2 font-serif text-[14px] text-[#E6F2F5]">
        {busy ? "Validating & Ingesting Sensor Payload…" : "Drop HSI / GPR Sensor File or Click to Browse"}
      </span>
      <span className="mt-1 font-mono text-[10.5px] text-[#8EB4C2]">
        Supported: NPZ, NPY (allow_pickle=False), GeoTIFF, ENVI HDR, GSSI DZT, GeoJSON
      </span>
      <input
        type="file"
        accept={accept}
        disabled={busy}
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onSelectFile(f);
        }}
      />
    </label>
  );
}

export function FileValidationReport({ report }: { report: FileValidationReportType }) {
  return (
    <div
      className={`rounded-[4px] border p-3 ${
        report.valid ? "border-[#8EB4C2] bg-[#0B1A24]" : "border-[#67D4E8] bg-[#112430]"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {report.valid ? (
            <CheckCircle2 className="h-4 w-4 text-[#8EB4C2]" />
          ) : (
            <ShieldAlert className="h-4 w-4 text-[#67D4E8]" />
          )}
          <span className="font-mono text-[12px] font-semibold text-[#E6F2F5]">
            {report.filename}
          </span>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#5EC4D4]">
          {report.quarantined ? "QUARANTINED" : `VALID · ${report.modality_hint.toUpperCase()}`}
        </span>
      </div>
      <div className="mt-1.5 font-mono text-[10.5px] text-[#8EB4C2] tabular-nums">
        Format: {report.detected_format} · Size: {(report.size_bytes / 1024).toFixed(1)} KB ·
        SHA256: {report.checksum_sha256.slice(0, 14)}…
      </div>
      {report.errors.length > 0 && (
        <ul className="mt-2 list-disc pl-4 text-[11.5px] text-[#67D4E8]">
          {report.errors.map((err, i) => (
            <li key={i}>{err}</li>
          ))}
        </ul>
      )}
      {report.warnings.length > 0 && (
        <ul className="mt-1.5 list-disc pl-4 text-[11.5px] text-[#5EC4D4]">
          {report.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}
      {report.suggestions.length > 0 && (
        <ul className="mt-1.5 list-disc pl-4 text-[11px] text-[#8EB4C2]">
          {report.suggestions.map((s, i) => (
            <li key={i}>Suggestion: {s}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
