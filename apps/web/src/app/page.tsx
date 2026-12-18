"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Compass, Database, Sparkles, Upload } from "lucide-react";
import type { AnomalyRecord, JobRecord, Project } from "@terra/types";
import {
  AnomalyCard,
  ChartFrame,
  ColorScaleLegend,
  EmptyState,
  ErrorState,
  JobProgress,
  ProvenanceBadge,
  SkeletonLoader,
  StatTile,
} from "@terra/ui";
import { GeoMap } from "@/components/GeoMap";
import { TerraShell } from "@/components/TerraShell";
import { apiFetch } from "@/lib/api";
import { useTerraStore } from "@/lib/store";

interface OverviewResponse {
  project: Project;
  stats: {
    total_datasets: number;
    hsi_datasets: number;
    gpr_datasets: number;
    area_analysed_m2: number;
    total_anomalies: number;
    anomalies_by_status: Record<string, number>;
    analysis_runs_count: number;
  };
  confidence_histogram: { bin: string; count: number }[];
  dataset_health: {
    dataset_id: string;
    name: string;
    modality: string;
    origin: "measured" | "derived" | "inferred" | "synthetic";
    status: string;
    qa: Record<string, unknown>;
  }[];
  recent_runs: {
    id: string;
    mode: string;
    model_id: string;
    origin: "measured" | "derived" | "inferred" | "synthetic";
    summary: Record<string, unknown>;
    created_at: string;
  }[];
  jobs: JobRecord[];
  anomalies_geojson: {
    type: "FeatureCollection";
    features: {
      type: "Feature";
      id?: string;
      geometry: Record<string, unknown>;
      properties: Record<string, unknown>;
    }[];
  };
}

export default function IntelligenceOverviewPage() {
  const router = useRouter();
  const {
    activeProjectId,
    setActiveProjectId,
    setActiveJobId,
    basemapMode,
    pushToast,
  } = useTerraStore();

  const [selectedAnomalyId, setSelectedAnomalyId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: () => apiFetch<Project[]>("/projects"),
  });

  const projectId = activeProjectId ?? projectsQuery.data?.[0]?.id ?? null;

  const overviewQuery = useQuery({
    queryKey: ["overview", projectId],
    queryFn: () => apiFetch<OverviewResponse>(`/projects/${projectId}/overview`),
    enabled: Boolean(projectId),
  });

  const anomaliesQuery = useQuery({
    queryKey: ["anomalies", projectId],
    queryFn: () => apiFetch<AnomalyRecord[]>(`/anomalies?project_id=${projectId}`),
    enabled: Boolean(projectId),
  });

  const selectedAnomaly =
    anomaliesQuery.data?.find((a) => a.id === selectedAnomalyId) ?? null;

  const handleLoadDemo = async () => {
    try {
      setSeeding(true);
      const res = await apiFetch<{ project: Project; job_id: string }>("/projects/demo", {
        method: "POST",
        body: JSON.stringify({ project_name: "Synthetic Benchmark Site Alpha", seed: 42 }),
      });
      setActiveProjectId(res.project.id);
      setActiveJobId(res.job_id);
      pushToast("Demo survey synthesis queued (Seed 42)", "info");
    } catch (err) {
      pushToast((err as Error).message, "warning");
    } finally {
      setSeeding(false);
    }
  };

  if (projectsQuery.isLoading) {
    return (
      <TerraShell>
        <SkeletonLoader rows={6} />
      </TerraShell>
    );
  }

  if (projectsQuery.isError) {
    return (
      <TerraShell>
        <ErrorState
          title="Unable to connect to Terra Intelligence API"
          detail={(projectsQuery.error as Error).message}
          howToFix="Verify FastAPI backend is running on port 8000."
          onRetry={() => projectsQuery.refetch()}
        />
      </TerraShell>
    );
  }

  if (!projectId) {
    return (
      <TerraShell>
        <div className="mx-auto max-w-2xl py-12">
          <EmptyState
            icon={<Compass className="h-10 w-10" />}
            title="No Survey Projects Initialised"
            description="Load a reproducible physically-motivated Demo Mode project (seeded 48 m × 48 m HSI + 400 MHz GPR subsurface survey) or create a project and upload measured sensor files."
            actions={
              <>
                <button
                  type="button"
                  disabled={seeding}
                  onClick={handleLoadDemo}
                  className="terra-focus-ring inline-flex items-center gap-2 rounded-[4px] border border-[#5EC4D4] bg-[#1A6E82] px-4 py-2 font-mono text-[12px] font-medium text-[#E6F2F5] hover:bg-[#38B2CE]"
                >
                  <Sparkles className="h-4 w-4" />
                  {seeding ? "Launching Demo Seed…" : "Load Demo Project (Seed 42)"}
                </button>
                <button
                  type="button"
                  onClick={() => router.push("/datasets")}
                  className="terra-focus-ring inline-flex items-center gap-2 rounded-[4px] border border-[#244A5E] bg-[#112430] px-4 py-2 font-mono text-[12px] text-[#E6F2F5] hover:border-[#5EC4D4]"
                >
                  <Upload className="h-4 w-4" />
                  Upload Sensor Dataset
                </button>
              </>
            }
          />
        </div>
      </TerraShell>
    );
  }

  const ov = overviewQuery.data;
  const maxHistCount = Math.max(
    1,
    ...(ov?.confidence_histogram.map((b) => b.count) ?? [1])
  );

  const inspector = selectedAnomaly ? (
    <div className="p-3 space-y-3">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8EB4C2]">
          Selected Indicator
        </span>
        <button
          type="button"
          onClick={() => setSelectedAnomalyId(null)}
          className="font-mono text-[10px] text-[#5EC4D4] hover:underline"
        >
          Clear
        </button>
      </div>
      <AnomalyCard anomaly={selectedAnomaly} />
    </div>
  ) : (
    <div className="p-3 space-y-3">
      <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8EB4C2]">
        Scientific Operating Notice
      </div>
      <p className="text-[12px] leading-relaxed text-[#8EB4C2]">
        All anomaly detections are probabilistic indicators derived from hyperspectral
        surface signals and GPR subsurface reflections. Field validation is mandatory
        prior to excavation or remediation.
      </p>
      <ColorScaleLegend scaleId="anomaly_probability" />
      <div className="pt-2 border-t border-[#244A5E]/50">
        <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8EB4C2] mb-2">
          Quick Actions
        </div>
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={handleLoadDemo}
            disabled={seeding}
            className="rounded-[4px] border border-[#244A5E] bg-[#0B1A24] px-3 py-1.5 text-left font-mono text-[11px] text-[#5EC4D4] hover:border-[#5EC4D4]"
          >
            + Generate New Demo Site (Seed 42)
          </button>
          <button
            type="button"
            onClick={() => router.push("/fusion")}
            className="rounded-[4px] border border-[#244A5E] bg-[#0B1A24] px-3 py-1.5 text-left font-mono text-[11px] text-[#E6F2F5] hover:border-[#5EC4D4]"
          >
            → Launch Multimodal Fusion Engine
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <TerraShell inspector={inspector}>
      {overviewQuery.isLoading || !ov ? (
        <SkeletonLoader rows={6} />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="font-serif text-xl font-semibold text-[#E6F2F5]">
                01 · Intelligence Overview
              </h1>
              <p className="text-[12.5px] text-[#8EB4C2]">
                {ov.project.description || "Co-registered HSI + GPR subsurface anomaly situational picture."}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => router.push("/anomalies")}
                className="rounded-[4px] border border-[#244A5E] bg-[#112430] px-3 py-1.5 font-mono text-[11px] text-[#E6F2F5] hover:border-[#5EC4D4]"
              >
                Open Registry ({ov.stats.total_anomalies})
              </button>
              <button
                type="button"
                onClick={() => router.push("/reports")}
                className="rounded-[4px] border border-[#5EC4D4] bg-[#1A6E82] px-3 py-1.5 font-mono text-[11px] text-[#E6F2F5] hover:bg-[#38B2CE]"
              >
                Generate Report
              </button>
            </div>
          </div>

          {/* Stat Tiles */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <StatTile
              label="Total Datasets"
              value={ov.stats.total_datasets}
              subtext={`${ov.stats.hsi_datasets} HSI · ${ov.stats.gpr_datasets} GPR`}
            />
            <StatTile
              label="Area Analysed"
              value={ov.stats.area_analysed_m2}
              unit="m²"
              accent="sage"
              subtext={`CRS ${ov.project.crs}`}
            />
            <StatTile
              label="Anomaly Indicators"
              value={ov.stats.total_anomalies}
              accent="copper"
              subtext={`${ov.stats.anomalies_by_status.unreviewed ?? 0} unreviewed`}
            />
            <StatTile
              label="Field Check Req."
              value={ov.stats.anomalies_by_status.needs_field_check ?? 0}
              accent="sandstone"
              subtext={`${ov.stats.anomalies_by_status.confirmed ?? 0} confirmed`}
            />
            <StatTile
              label="Analysis Runs"
              value={ov.stats.analysis_runs_count}
              accent="sage"
              subtext="Provenance tracked"
            />
          </div>

          {/* Hero Map (~60% viewport height) */}
          <GeoMap
            bbox={ov.project.bbox}
            anomaliesGeojson={ov.anomalies_geojson}
            basemapMode={basemapMode}
            heightClass="h-[460px]"
            onSelectAnomaly={(id) => setSelectedAnomalyId(id)}
          />

          {/* Bottom 3-panel row: Confidence Distribution, Dataset Health, Processing Queue */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <ChartFrame
              title="Model Confidence Distribution"
              units="registry count"
              origin={ov.project.is_demo ? "synthetic" : "inferred"}
            >
              <svg viewBox="0 0 340 140" className="w-full h-auto" role="img" aria-label="Confidence histogram">
                {ov.confidence_histogram.map((b, idx) => {
                  const barW = 26;
                  const x = 14 + idx * 32;
                  const barH = (b.count / maxHistCount) * 90;
                  const y = 108 - barH;
                  return (
                    <g key={b.bin}>
                      <rect
                        x={x}
                        y={y}
                        width={barW}
                        height={barH}
                        fill={idx >= 6 ? "#67D4E8" : "#5EC4D4"}
                        rx={1}
                      />
                      {b.count > 0 && (
                        <text
                          x={x + barW / 2}
                          y={y - 4}
                          textAnchor="middle"
                          fill="#E6F2F5"
                          fontSize="9"
                          fontFamily="monospace"
                        >
                          {b.count}
                        </text>
                      )}
                      <text
                        x={x + barW / 2}
                        y={124}
                        textAnchor="middle"
                        fill="#8EB4C2"
                        fontSize="7.5"
                        fontFamily="monospace"
                      >
                        {(idx * 0.1).toFixed(1)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </ChartFrame>

            <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-3">
              <div className="mb-2 flex items-center justify-between">
                <h4 className="font-serif text-[13.5px] font-medium text-[#E6F2F5]">
                  Dataset Health & QA
                </h4>
                <Database className="h-3.5 w-3.5 text-[#8EB4C2]" />
              </div>
              <div className="space-y-2 max-h-44 overflow-y-auto">
                {ov.dataset_health.map((dh) => {
                  const snr = dh.qa.estimated_snr_db as number | undefined;
                  const badRatio = dh.qa.bad_band_ratio as number | undefined;
                  const cov = dh.qa.trace_coverage_ratio as number | undefined;
                  const pass = Boolean(dh.qa.qa_pass);
                  return (
                    <div
                      key={dh.dataset_id}
                      className="rounded-[4px] border border-[#244A5E]/50 bg-[#0B1A24] p-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[11.5px] font-medium text-[#E6F2F5]">
                          {dh.name}
                        </span>
                        <ProvenanceBadge origin={dh.origin} compact />
                      </div>
                      <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-[#8EB4C2] tabular-nums">
                        <span>
                          {dh.modality.toUpperCase()} ·{" "}
                          {snr !== undefined
                            ? `SNR ${snr.toFixed(1)} dB · Bad ${(badRatio! * 100).toFixed(0)}%`
                            : `Coverage ${((cov ?? 1) * 100).toFixed(0)}%`}
                        </span>
                        <span className={pass ? "text-[#8EB4C2]" : "text-[#67D4E8]"}>
                          {pass ? "QA PASS" : "QA WARN"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-3">
              <div className="mb-2 flex items-center justify-between">
                <h4 className="font-serif text-[13.5px] font-medium text-[#E6F2F5]">
                  Processing & Activity Board
                </h4>
                <span className="font-mono text-[10px] text-[#8EB4C2]">
                  {ov.jobs.length} recent
                </span>
              </div>
              <div className="space-y-2 max-h-44 overflow-y-auto">
                {ov.jobs.map((j) => (
                  <JobProgress key={j.id} job={j} />
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </TerraShell>
  );
}
