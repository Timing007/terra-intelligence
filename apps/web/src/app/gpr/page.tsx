"use client";

import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Radar } from "lucide-react";
import type { DataOrigin, Dataset, Project } from "@terra/types";
import {
  ColorScaleLegend,
  DepthProfile,
  EmptyState,
  HeatmapLayer,
  ProvenanceBadge,
  RadargramCanvas,
  SkeletonLoader,
  SplitPane,
  Tooltip,
} from "@terra/ui";
import { TerraShell } from "@/components/TerraShell";
import { apiFetch } from "@/lib/api";
import { useTerraStore } from "@/lib/store";

interface GPROverview {
  dataset_id: string;
  name: string;
  origin: DataOrigin;
  antenna_mhz: number;
  dielectric: number;
  lines: {
    index: number;
    line_id: string;
    y_m: number;
    trace_count: number;
    sample_count: number;
  }[];
}

interface GPRLinePayload {
  dataset_id: string;
  line_id: string;
  y_m: number;
  raw_origin: DataOrigin;
  derived_origin: DataOrigin;
  inferred_origin: DataOrigin;
  qa: { velocity_m_ns: number; trace_coverage_ratio: number; qa_pass: boolean };
  x_positions_m: number[];
  twt_ns: number[];
  depth_m: number[];
  raw_traces: number[][];
  processed_traces: number[][];
  inferred_regions: {
    region_id: string;
    origin: string;
    trace_start: number;
    trace_end: number;
    sample_start: number;
    sample_end: number;
    peak_depth_m: number;
    peak_score: number;
  }[];
}

export default function GPRLaboratoryPage() {
  const { activeProjectId } = useTerraStore();

  const [selectedLineIdx, setSelectedLineIdx] = useState(3);
  const [dielectric, setDielectric] = useState(9.0);
  const [grayscale, setGrayscale] = useState(false);
  const [selectedTrace, setSelectedTrace] = useState(96);
  const [sliceDepthM, setSliceDepthM] = useState(1.1);
  const [showHyperbola, setShowHyperbola] = useState(true);
  const [hyperbolaApex, setHyperbolaApex] = useState({ x: 31, twt: 36 });
  const [stages, setStages] = useState([
    { name: "dewow", label: "Dewow / DC Drift Removal", enabled: true },
    { name: "time_zero", label: "Time-Zero Ground Alignment", enabled: true },
    { name: "bandpass", label: "Zero-Phase Bandpass (400 MHz)", enabled: true },
    { name: "background_removal", label: "Horizontal Background Removal", enabled: true },
    { name: "sec_gain", label: "SEC Spreading & Attenuation Gain", enabled: true },
  ]);

  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: () => apiFetch<Project[]>("/projects"),
  });
  const projectId = activeProjectId ?? projectsQuery.data?.[0]?.id ?? null;

  const datasetsQuery = useQuery({
    queryKey: ["datasets", projectId],
    queryFn: () => apiFetch<Dataset[]>(`/datasets?project_id=${projectId}`),
    enabled: Boolean(projectId),
  });
  const gprDatasets = (datasetsQuery.data ?? []).filter(
    (d) => d.modality === "gpr" && d.status === "ready"
  );
  const activeDsId = gprDatasets[0]?.id ?? null;

  const overviewQuery = useQuery({
    queryKey: ["gpr-overview", activeDsId],
    queryFn: () => apiFetch<GPROverview>(`/gpr/${activeDsId}/overview`),
    enabled: Boolean(activeDsId),
  });

  const lineQuery = useQuery({
    queryKey: ["gpr-line", activeDsId, selectedLineIdx, dielectric, stages],
    queryFn: () =>
      apiFetch<GPRLinePayload>(`/gpr/${activeDsId}/line/${selectedLineIdx}`, {
        method: "POST",
        body: JSON.stringify({
          dielectric,
          stages: stages.map((s) => ({ name: s.name, enabled: s.enabled })),
        }),
      }),
    enabled: Boolean(activeDsId),
  });

  const timesliceQuery = useQuery({
    queryKey: ["gpr-timeslice", activeDsId, sliceDepthM, dielectric],
    queryFn: () =>
      apiFetch<{ grid: number[][]; origin: DataOrigin }>(
        `/gpr/${activeDsId}/timeslice?target_depth_m=${sliceDepthM}&dielectric=${dielectric}`
      ),
    enabled: Boolean(activeDsId),
  });

  const lineData = lineQuery.data;

  const hyperbolaQuery = useQuery({
    queryKey: ["gpr-hyperbola", hyperbolaApex, dielectric, lineData?.line_id],
    queryFn: () =>
      apiFetch<{ x_positions_m: number[]; twt_ns: number[]; velocity_m_ns: number }>(
        "/gpr/hyperbola",
        {
          method: "POST",
          body: JSON.stringify({
            x_positions_m: lineData?.x_positions_m ?? [],
            apex_x_m: hyperbolaApex.x,
            apex_twt_ns: hyperbolaApex.twt,
            dielectric,
          }),
        }
      ),
    enabled: Boolean(lineData && showHyperbola),
  });

  const aScanAmplitudes = useMemo(() => {
    if (!lineData) return [];
    return lineData.processed_traces[selectedTrace] ?? [];
  }, [lineData, selectedTrace]);

  if (!activeDsId) {
    return (
      <TerraShell>
        <EmptyState
          icon={<Radar className="h-8 w-8" />}
          title="No GPR Survey Available"
          description="Load the Demo Project on Intelligence Overview or upload GPR profiles in Dataset Management."
        />
      </TerraShell>
    );
  }

  const ov = overviewQuery.data;

  const inspector = lineData ? (
    <div className="p-3 space-y-3">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8EB4C2]">
          A-Scan Trace #{selectedTrace}
        </span>
        <ProvenanceBadge origin={lineData.derived_origin} compact />
      </div>
      <div className="rounded-[4px] border border-[#244A5E]/60 bg-[#0B1A24] p-2">
        <DepthProfile
          depthsM={lineData.depth_m}
          amplitudes={aScanAmplitudes}
          twtNs={lineData.twt_ns}
        />
      </div>

      <div className="space-y-2 border-t border-[#244A5E]/50 pt-2">
        <Tooltip
          term="Dielectric & Velocity Model"
          explanation="Relative permittivity εr converts two-way travel time (ns) into depth (m) via v = c / √εr."
        />
        <label className="block font-mono text-[11px] text-[#8EB4C2]">
          εr = {dielectric.toFixed(1)} · v = {lineData.qa.velocity_m_ns.toFixed(4)} m/ns
          <input
            type="range"
            min={2.5}
            max={25}
            step={0.5}
            value={dielectric}
            onChange={(e) => setDielectric(Number(e.target.value))}
            className="mt-1 w-full accent-[#5EC4D4]"
          />
        </label>
      </div>

      <div className="space-y-1.5 border-t border-[#244A5E]/50 pt-2">
        <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8EB4C2]">
          Processing Chain
        </div>
        {stages.map((st, idx) => (
          <label key={st.name} className="flex items-center gap-2 text-[11.5px] text-[#E6F2F5]">
            <input
              type="checkbox"
              checked={st.enabled}
              onChange={() =>
                setStages((prev) =>
                  prev.map((p, i) => (i === idx ? { ...p, enabled: !p.enabled } : p))
                )
              }
              className="accent-[#5EC4D4]"
            />
            <span>{st.label}</span>
          </label>
        ))}
      </div>

      <div className="space-y-1.5 border-t border-[#244A5E]/50 pt-2">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#67D4E8]">
            Inferred Regions ({lineData.inferred_regions.length})
          </span>
          <ProvenanceBadge origin={lineData.inferred_origin} compact />
        </div>
        {lineData.inferred_regions.map((r) => (
          <div
            key={r.region_id}
            className="rounded-[4px] border border-dashed border-[#67D4E8]/70 bg-[#0B1A24] px-2 py-1 font-mono text-[10.5px]"
          >
            {r.region_id} · Depth {r.peak_depth_m.toFixed(2)} m · Score {r.peak_score.toFixed(2)}
          </div>
        ))}
      </div>
    </div>
  ) : undefined;

  return (
    <TerraShell inspector={inspector}>
      {overviewQuery.isLoading || !ov ? (
        <SkeletonLoader rows={6} />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="font-serif text-xl font-semibold text-[#E6F2F5]">
                04 · Ground Penetrating Radar Laboratory
              </h1>
              <p className="text-[12.5px] text-[#8EB4C2]">
                {ov.antenna_mhz} MHz B-scan radargrams, reversible signal chain, hyperbola velocity fitting &amp; C-scan time-slices.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Select GPR Line"
                value={selectedLineIdx}
                onChange={(e) => setSelectedLineIdx(Number(e.target.value))}
                className="rounded-[4px] border border-[#244A5E] bg-[#112430] px-2.5 py-1 font-mono text-[11px] text-[#E6F2F5]"
              >
                {ov.lines.map((l) => (
                  <option key={l.line_id} value={l.index}>
                    {l.line_id} (Y = {l.y_m.toFixed(1)} m)
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setGrayscale((g) => !g)}
                className="rounded-[4px] border border-[#244A5E] bg-[#112430] px-2.5 py-1 font-mono text-[11px] text-[#5EC4D4]"
              >
                Palette: {grayscale ? "Grayscale" : "Slate–Cyan"}
              </button>
              <button
                type="button"
                onClick={() => setShowHyperbola((h) => !h)}
                className={`rounded-[4px] border px-2.5 py-1 font-mono text-[11px] ${
                  showHyperbola
                    ? "border-[#5EC4D4] bg-[#0B1A24] text-[#E6F2F5]"
                    : "border-[#244A5E] text-[#8EB4C2]"
                }`}
              >
                Hyperbola Overlay
              </button>
            </div>
          </div>

          {lineData ? (
            <SplitPane
              leftTitle={`Raw Radargram · ${lineData.line_id} (${lineData.raw_origin.toUpperCase()})`}
              rightTitle={`Processed Radargram + INFERRED Dashed Regions (${lineData.derived_origin.toUpperCase()})`}
              left={
                <RadargramCanvas
                  traces={lineData.raw_traces}
                  xPositionsM={lineData.x_positions_m}
                  twtNs={lineData.twt_ns}
                  depthsM={lineData.depth_m}
                  grayscale={grayscale}
                  selectedTrace={selectedTrace}
                  onSelectTrace={setSelectedTrace}
                />
              }
              right={
                <RadargramCanvas
                  traces={lineData.processed_traces}
                  xPositionsM={lineData.x_positions_m}
                  twtNs={lineData.twt_ns}
                  depthsM={lineData.depth_m}
                  grayscale={grayscale}
                  inferredRegions={lineData.inferred_regions}
                  hyperbolaCurve={showHyperbola ? hyperbolaQuery.data : null}
                  selectedTrace={selectedTrace}
                  onSelectTrace={setSelectedTrace}
                />
              }
            />
          ) : (
            <SkeletonLoader rows={5} />
          )}

          {/* Hyperbola Calibration + C-Scan Time Slice */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-3 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-serif text-[14px] text-[#E6F2F5]">
                  Interactive Hyperbola Velocity Curve
                </h4>
                <ProvenanceBadge origin={ov.origin} compact />
              </div>
              <label className="block font-mono text-[11px] text-[#8EB4C2]">
                Apex Position X: {hyperbolaApex.x.toFixed(1)} m
                <input
                  type="range"
                  min={2}
                  max={46}
                  step={0.5}
                  value={hyperbolaApex.x}
                  onChange={(e) =>
                    setHyperbolaApex((p) => ({ ...p, x: Number(e.target.value) }))
                  }
                  className="mt-1 w-full accent-[#5EC4D4]"
                />
              </label>
              <label className="block font-mono text-[11px] text-[#8EB4C2]">
                Apex Two-Way Travel Time t₀: {hyperbolaApex.twt.toFixed(1)} ns (Depth ~{" "}
                {((Math.max(0, hyperbolaApex.twt - 4.5) * 0.5 * 0.29979) / Math.sqrt(dielectric)).toFixed(2)} m)
                <input
                  type="range"
                  min={8}
                  max={55}
                  step={0.5}
                  value={hyperbolaApex.twt}
                  onChange={(e) =>
                    setHyperbolaApex((p) => ({ ...p, twt: Number(e.target.value) }))
                  }
                  className="mt-1 w-full accent-[#5EC4D4]"
                />
              </label>
              <ColorScaleLegend scaleId={grayscale ? "gpr_grayscale" : "gpr_amplitude"} />
            </div>

            <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-3 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-serif text-[14px] text-[#E6F2F5]">
                  C-Scan Horizontal Time-Slice (Depth {sliceDepthM.toFixed(2)} m)
                </h4>
                {timesliceQuery.data && (
                  <ProvenanceBadge origin={timesliceQuery.data.origin} compact />
                )}
              </div>
              <input
                type="range"
                min={0.3}
                max={2.6}
                step={0.05}
                value={sliceDepthM}
                aria-label="Select C-scan time-slice depth"
                onChange={(e) => setSliceDepthM(Number(e.target.value))}
                className="w-full accent-[#5EC4D4]"
              />
              {timesliceQuery.data ? (
                <div className="max-w-xs mx-auto">
                  <HeatmapLayer
                    matrix={timesliceQuery.data.grid}
                    scaleId="anomaly_probability"
                  />
                </div>
              ) : (
                <SkeletonLoader rows={3} />
              )}
            </div>
          </div>
        </div>
      )}
    </TerraShell>
  );
}
