"use client";

import React, { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import type { DataOrigin } from "@terra/types";
import { sampleScaleRgb, type ScientificScaleId } from "../scales";
import { ProvenanceBadge } from "./badges";

export function ChartFrame({
  title,
  units,
  origin,
  onExportCsv,
  children,
}: {
  title: string;
  units?: string;
  origin: DataOrigin;
  onExportCsv?: () => void;
  children: React.ReactNode;
}) {
  const frameRef = useRef<HTMLDivElement | null>(null);

  const handleExportSvg = () => {
    const svg = frameRef.current?.querySelector("svg");
    if (!svg) return;
    const blob = new Blob([svg.outerHTML], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.toLowerCase().replace(/\s+/g, "_")}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      ref={frameRef}
      className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-3"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h4 className="truncate font-serif text-[13.5px] font-medium text-[#E6F2F5]">
            {title}
          </h4>
          {units && (
            <span className="font-mono text-[10px] text-[#8EB4C2]">({units})</span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <ProvenanceBadge origin={origin} compact />
          <button
            type="button"
            onClick={handleExportSvg}
            title="Export SVG"
            className="terra-focus-ring rounded-[4px] border border-[#244A5E]/70 px-1.5 py-0.5 font-mono text-[9.5px] text-[#8EB4C2] hover:text-[#E6F2F5]"
          >
            <Download className="inline h-2.5 w-2.5 mr-0.5" />
            SVG
          </button>
          {onExportCsv && (
            <button
              type="button"
              onClick={onExportCsv}
              title="Export CSV"
              className="terra-focus-ring rounded-[4px] border border-[#244A5E]/70 px-1.5 py-0.5 font-mono text-[9.5px] text-[#8EB4C2] hover:text-[#E6F2F5]"
            >
              CSV
            </button>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}

export function SpectralPlot({
  wavelengthsNm,
  reflectance,
  referenceSeries,
  badBands = [],
  height = 220,
}: {
  wavelengthsNm: number[];
  reflectance: number[];
  referenceSeries?: { label: string; values: number[]; color?: string }[];
  badBands?: number[];
  height?: number;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const w = 520;
  const h = height;
  const pad = { l: 42, r: 16, t: 14, b: 28 };
  const plotW = w - pad.l - pad.r;
  const plotH = h - pad.t - pad.b;

  const minWl = wavelengthsNm[0] ?? 400;
  const maxWl = wavelengthsNm[wavelengthsNm.length - 1] ?? 2500;
  const allVals = [
    ...reflectance,
    ...(referenceSeries?.flatMap((s) => s.values) ?? []),
  ];
  const maxY = Math.max(0.55, ...(allVals.length ? allVals : [0.55]));

  const xOf = (wl: number) =>
    pad.l + ((wl - minWl) / Math.max(maxWl - minWl, 1)) * plotW;
  const yOf = (val: number) =>
    pad.t + plotH - (Math.max(0, val) / maxY) * plotH;

  const buildPath = (vals: number[]) =>
    vals
      .map((v, i) => `${i === 0 ? "M" : "L"}${xOf(wavelengthsNm[i] ?? minWl).toFixed(1)},${yOf(v).toFixed(1)}`)
      .join(" ");

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-auto select-none"
        role="img"
        aria-label="Hyperspectral reflectance curve"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * w;
          const frac = (relX - pad.l) / plotW;
          const idx = Math.round(frac * (wavelengthsNm.length - 1));
          if (idx >= 0 && idx < wavelengthsNm.length) setHoverIdx(idx);
        }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Grid lines */}
        {[0.1, 0.2, 0.3, 0.4, 0.5].map((tick) => (
          <g key={tick}>
            <line
              x1={pad.l}
              x2={w - pad.r}
              y1={yOf(tick)}
              y2={yOf(tick)}
              stroke="#8EB4C2"
              strokeOpacity={0.18}
              strokeDasharray="2 3"
            />
            <text
              x={pad.l - 6}
              y={yOf(tick) + 3}
              textAnchor="end"
              fill="#8EB4C2"
              fontSize="9"
              fontFamily="monospace"
            >
              {tick.toFixed(1)}
            </text>
          </g>
        ))}

        {/* Bad band shading */}
        {badBands.map((bi) => {
          const wl = wavelengthsNm[bi];
          if (wl === undefined) return null;
          return (
            <rect
              key={bi}
              x={xOf(wl) - 2}
              y={pad.t}
              width={4}
              height={plotH}
              fill="#244A5E"
              fillOpacity={0.35}
            />
          );
        })}

        {/* Reference library overlays */}
        {referenceSeries?.map((ref, idx) => (
          <path
            key={ref.label}
            d={buildPath(ref.values)}
            fill="none"
            stroke={ref.color ?? (idx === 0 ? "#8EB4C2" : "#1E6073")}
            strokeWidth={1.3}
            strokeDasharray="4 3"
          />
        ))}

        {/* Measured / selected spectrum */}
        {reflectance.length > 0 && (
          <path d={buildPath(reflectance)} fill="none" stroke="#5EC4D4" strokeWidth={2.2} />
        )}

        {/* X axis labels */}
        {[400, 800, 1200, 1600, 2000, 2400].map((wl) => (
          <text
            key={wl}
            x={xOf(wl)}
            y={h - 8}
            textAnchor="middle"
            fill="#8EB4C2"
            fontSize="9"
            fontFamily="monospace"
          >
            {wl} nm
          </text>
        ))}

        {hoverIdx !== null && wavelengthsNm[hoverIdx] !== undefined && (
          <g>
            <line
              x1={xOf(wavelengthsNm[hoverIdx]!)}
              x2={xOf(wavelengthsNm[hoverIdx]!)}
              y1={pad.t}
              y2={pad.t + plotH}
              stroke="#67D4E8"
              strokeWidth={1}
            />
            <circle
              cx={xOf(wavelengthsNm[hoverIdx]!)}
              cy={yOf(reflectance[hoverIdx] ?? 0)}
              r={3.5}
              fill="#E6F2F5"
              stroke="#67D4E8"
            />
          </g>
        )}
      </svg>
      {hoverIdx !== null && wavelengthsNm[hoverIdx] !== undefined && (
        <div className="mt-1 font-mono text-[10.5px] text-[#5EC4D4] tabular-nums">
          λ = {wavelengthsNm[hoverIdx]?.toFixed(1)} nm · Reflectance ={" "}
          {(reflectance[hoverIdx] ?? 0).toFixed(4)}
        </div>
      )}
    </div>
  );
}

export function ScatterPCA({
  explainedVariance,
}: {
  explainedVariance: number[];
}) {
  const w = 360;
  const h = 150;
  const maxVal = Math.max(0.05, ...explainedVariance);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto" role="img" aria-label="PCA variance scree plot">
      {explainedVariance.map((v, i) => {
        const barW = 40;
        const gap = 20;
        const x = 36 + i * (barW + gap);
        const barH = (v / maxVal) * 95;
        const y = 115 - barH;
        return (
          <g key={i}>
            <rect x={x} y={y} width={barW} height={barH} fill="#5EC4D4" rx={1} />
            <text
              x={x + barW / 2}
              y={y - 5}
              textAnchor="middle"
              fill="#E6F2F5"
              fontSize="9"
              fontFamily="monospace"
            >
              {(v * 100).toFixed(1)}%
            </text>
            <text
              x={x + barW / 2}
              y={132}
              textAnchor="middle"
              fill="#8EB4C2"
              fontSize="9.5"
              fontFamily="monospace"
            >
              PC{i + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function DepthProfile({
  depthsM,
  amplitudes,
  twtNs,
}: {
  depthsM: number[];
  amplitudes: number[];
  twtNs: number[];
}) {
  const w = 260;
  const h = 240;
  const maxAbs = Math.max(0.1, ...amplitudes.map((a) => Math.abs(a)));
  const maxDepth = Math.max(0.5, depthsM[depthsM.length - 1] ?? 3);

  const pts = amplitudes
    .map((a, i) => {
      const x = 135 + (a / maxAbs) * 95;
      const y = 14 + ((depthsM[i] ?? 0) / maxDepth) * 208;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto" role="img" aria-label="GPR A-scan depth profile">
      <line x1={135} x2={135} y1={14} y2={222} stroke="#8EB4C2" strokeOpacity={0.35} />
      {[0, 0.25, 0.5, 0.75, 1].map((f) => {
        const y = 14 + f * 208;
        const d = (f * maxDepth).toFixed(2);
        const t = (f * (twtNs[twtNs.length - 1] ?? 60)).toFixed(1);
        return (
          <g key={f}>
            <line x1={38} x2={245} y1={y} y2={y} stroke="#244A5E" strokeOpacity={0.35} strokeDasharray="2 2" />
            <text x={34} y={y + 3} textAnchor="end" fill="#8EB4C2" fontSize="8.5" fontFamily="monospace">
              {d}m
            </text>
            <text x={247} y={y + 3} textAnchor="start" fill="#8EB4C2" fontSize="8" fontFamily="monospace">
              {t}ns
            </text>
          </g>
        );
      })}
      {amplitudes.length > 0 && (
        <path d={pts} fill="none" stroke="#67D4E8" strokeWidth={1.6} />
      )}
    </svg>
  );
}

/**
 * Interactive 2D Scientific Raster / Heatmap Canvas with crosshair coordinate & value readout.
 */
export function HeatmapLayer({
  matrix,
  scaleId,
  widthM = 48,
  heightM = 48,
  onSelectCell,
  selectedCell,
  overlayMarkers,
}: {
  matrix: number[][];
  scaleId: ScientificScaleId;
  widthM?: number;
  heightM?: number;
  onSelectCell?: (row: number, col: number) => void;
  selectedCell?: { row: number; col: number } | null;
  overlayMarkers?: { xM: number; yM: number; label: string; inferred?: boolean }[];
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hover, setHover] = useState<{ row: number; col: number; val: number } | null>(null);

  const rows = matrix.length;
  const cols = matrix[0]?.length ?? 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || rows === 0 || cols === 0) return;
    canvas.width = cols;
    canvas.height = rows;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let minV = Infinity;
    let maxV = -Infinity;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v = matrix[r]?.[c] ?? 0;
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
    }
    const span = Math.max(maxV - minV, 1e-6);
    const img = ctx.createImageData(cols, rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v = matrix[rows - 1 - r]?.[c] ?? 0; // north-up display
        const norm = scaleId === "anomaly_probability" || scaleId === "uncertainty" ? v : (v - minV) / span;
        const [red, grn, blu] = sampleScaleRgb(scaleId, norm);
        const idx = (r * cols + c) * 4;
        img.data[idx] = red;
        img.data[idx + 1] = grn;
        img.data[idx + 2] = blu;
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [matrix, rows, cols, scaleId]);

  const cellFromPointer = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const c = Math.max(0, Math.min(cols - 1, Math.floor(((e.clientX - rect.left) / rect.width) * cols)));
    const rDisp = Math.max(0, Math.min(rows - 1, Math.floor(((e.clientY - rect.top) / rect.height) * rows)));
    const r = rows - 1 - rDisp;
    return { row: r, col: c, val: matrix[r]?.[c] ?? 0 };
  };

  return (
    <div className="space-y-1.5">
      <div
        className="relative aspect-square w-full cursor-crosshair overflow-hidden rounded-[4px] border border-[#244A5E]"
        onMouseMove={(e) => setHover(cellFromPointer(e))}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => {
          const cell = cellFromPointer(e);
          onSelectCell?.(cell.row, cell.col);
        }}
      >
        <canvas
          ref={canvasRef}
          className="h-full w-full"
          style={{ imageRendering: "pixelated" }}
        />
        {overlayMarkers?.map((m, i) => {
          const leftPct = (m.xM / widthM) * 100;
          const topPct = (1 - m.yM / heightM) * 100;
          return (
            <div
              key={i}
              style={{ left: `${leftPct}%`, top: `${topPct}%` }}
              className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-[4px] px-1 py-0.5 font-mono text-[9px] ${
                m.inferred
                  ? "border border-dashed border-[#E6F2F5] bg-[#0B1A24]/85 text-[#E6F2F5]"
                  : "border border-[#5EC4D4] bg-[#112430]/90 text-[#5EC4D4]"
              }`}
            >
              {m.label}
            </div>
          );
        })}
        {selectedCell && rows > 0 && cols > 0 && (
          <div
            style={{
              left: `${((selectedCell.col + 0.5) / cols) * 100}%`,
              top: `${((rows - 1 - selectedCell.row + 0.5) / rows) * 100}%`,
            }}
            className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 border border-[#E6F2F5]"
          />
        )}
      </div>
      <div className="flex items-center justify-between font-mono text-[10.5px] text-[#8EB4C2] tabular-nums">
        <span>
          {hover
            ? `Cell (${hover.col}, ${hover.row}) · X=${((hover.col + 0.5) * (widthM / Math.max(cols, 1))).toFixed(1)}m, Y=${((hover.row + 0.5) * (heightM / Math.max(rows, 1))).toFixed(1)}m`
            : "Hover raster for live coordinates"}
        </span>
        <span className="text-[#E6F2F5]">
          {hover ? `Val: ${hover.val.toFixed(4)}` : ""}
        </span>
      </div>
    </div>
  );
}

/**
 * Interactive GPR Radargram Canvas (B-Scan) with zoom/pan, diverging or grayscale colormap,
 * hyperbola overlay, and strict dashed INFERRED anomaly regions.
 */
export function RadargramCanvas({
  traces,
  xPositionsM,
  twtNs,
  depthsM,
  grayscale = false,
  inferredRegions = [],
  hyperbolaCurve,
  selectedTrace,
  onSelectTrace,
}: {
  traces: number[][]; // (T, S)
  xPositionsM: number[];
  twtNs: number[];
  depthsM: number[];
  grayscale?: boolean;
  inferredRegions?: {
    region_id: string;
    trace_start: number;
    trace_end: number;
    sample_start: number;
    sample_end: number;
    peak_depth_m: number;
    peak_score: number;
  }[];
  hyperbolaCurve?: { x_positions_m: number[]; twt_ns: number[] } | null;
  selectedTrace?: number;
  onSelectTrace?: (traceIdx: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hover, setHover] = useState<{
    trace: number;
    sample: number;
    xM: number;
    twt: number;
    depth: number;
    amp: number;
  } | null>(null);

  const nTraces = traces.length;
  const nSamples = traces[0]?.length ?? 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || nTraces === 0 || nSamples === 0) return;
    canvas.width = nTraces;
    canvas.height = nSamples;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let maxAbs = 1e-6;
    for (let t = 0; t < nTraces; t++) {
      for (let s = 0; s < nSamples; s++) {
        const a = Math.abs(traces[t]?.[s] ?? 0);
        if (a > maxAbs) maxAbs = a;
      }
    }
    // Soft clip at 85% maxAbs for crisp reflection contrast
    const normCap = maxAbs * 0.75;
    const scaleId: ScientificScaleId = grayscale ? "gpr_grayscale" : "gpr_amplitude";
    const img = ctx.createImageData(nTraces, nSamples);

    for (let s = 0; s < nSamples; s++) {
      for (let t = 0; t < nTraces; t++) {
        const v = traces[t]?.[s] ?? 0;
        const norm = 0.5 + 0.5 * Math.max(-1, Math.min(1, v / normCap));
        const [r, g, b] = sampleScaleRgb(scaleId, norm);
        const idx = (s * nTraces + t) * 4;
        img.data[idx] = r;
        img.data[idx + 1] = g;
        img.data[idx + 2] = b;
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [traces, nTraces, nSamples, grayscale]);

  const maxTwt = twtNs[twtNs.length - 1] ?? 60;
  const minX = xPositionsM[0] ?? 0;
  const maxX = xPositionsM[xPositionsM.length - 1] ?? 48;

  return (
    <div className="space-y-1.5">
      <div
        className="relative h-72 w-full cursor-crosshair overflow-hidden rounded-[4px] border border-[#244A5E]"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const t = Math.max(0, Math.min(nTraces - 1, Math.floor(((e.clientX - rect.left) / rect.width) * nTraces)));
          const s = Math.max(0, Math.min(nSamples - 1, Math.floor(((e.clientY - rect.top) / rect.height) * nSamples)));
          setHover({
            trace: t,
            sample: s,
            xM: xPositionsM[t] ?? 0,
            twt: twtNs[s] ?? 0,
            depth: depthsM[s] ?? 0,
            amp: traces[t]?.[s] ?? 0,
          });
        }}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const t = Math.max(0, Math.min(nTraces - 1, Math.floor(((e.clientX - rect.left) / rect.width) * nTraces)));
          onSelectTrace?.(t);
        }}
      >
        <canvas ref={canvasRef} className="h-full w-full" />

        {/* Dashed INFERRED anomaly highlights (Section 4.2 strict Measured vs Interpreted distinction) */}
        {inferredRegions.map((reg) => {
          const left = (reg.trace_start / Math.max(nTraces, 1)) * 100;
          const width = ((reg.trace_end - reg.trace_start + 1) / Math.max(nTraces, 1)) * 100;
          const top = (reg.sample_start / Math.max(nSamples, 1)) * 100;
          const height = ((reg.sample_end - reg.sample_start + 1) / Math.max(nSamples, 1)) * 100;
          return (
            <div
              key={reg.region_id}
              style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}
              className="pointer-events-none absolute border-2 border-dashed border-[#E6F2F5] bg-[#38B2CE]/15"
            >
              <span className="inline-block bg-[#0B1A24]/90 px-1 font-mono text-[8.5px] text-[#67D4E8]">
                INFERRED · {reg.peak_depth_m.toFixed(2)}m
              </span>
            </div>
          );
        })}

        {/* Hyperbola velocity-fitting overlay */}
        {hyperbolaCurve && hyperbolaCurve.x_positions_m.length > 0 && (
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            <polyline
              fill="none"
              stroke="#5EC4D4"
              strokeWidth={0.7}
              strokeDasharray="1.5 1"
              points={hyperbolaCurve.x_positions_m
                .map((x, idx) => {
                  const xp = ((x - minX) / Math.max(maxX - minX, 1)) * 100;
                  const yp = ((hyperbolaCurve.twt_ns[idx] ?? 0) / maxTwt) * 100;
                  return `${xp.toFixed(2)},${yp.toFixed(2)}`;
                })
                .join(" ")}
            />
          </svg>
        )}

        {/* Selected trace vertical indicator */}
        {selectedTrace !== undefined && (
          <div
            style={{ left: `${(selectedTrace / Math.max(nTraces, 1)) * 100}%` }}
            className="pointer-events-none absolute top-0 bottom-0 w-[1px] bg-[#5EC4D4]"
          />
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] text-[#8EB4C2] tabular-nums">
        <span>
          {hover
            ? `Trace #${hover.trace} (${hover.xM.toFixed(2)} m) · Sample #${hover.sample} · TWT ${hover.twt.toFixed(1)} ns · Depth ${hover.depth.toFixed(2)} m`
            : "Click radargram to inspect A-scan depth trace"}
        </span>
        <span className="text-[#E6F2F5]">
          {hover ? `Amp: ${hover.amp.toFixed(4)}` : ""}
        </span>
      </div>
    </div>
  );
}
