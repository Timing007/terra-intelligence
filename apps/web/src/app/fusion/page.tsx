"use client";

import React, { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Layers, Play } from "lucide-react";
import type { DataOrigin, Dataset, ModelRegistryItem, Project } from "@terra/types";
import {
  ColorScaleLegend,
  ConfidenceMeter,
  EmptyState,
  HeatmapLayer,
  ModalityAgreementGlyph,
  ProvenanceBadge,
  SkeletonLoader,
  UncertaintyBar,
} from "@terra/ui";
import { TerraShell } from "@/components/TerraShell";
import { apiFetch } from "@/lib/api";
import { useTerraStore } from "@/lib/store";

interface FusionRunSummary {
  id: string;
  mode: "hsi_only" | "gpr_only" | "joint_fusion";
  model_id: string;
  origin: DataOrigin;
  summary: { anomaly_count: number; max_probability: number; mean_uncertainty: number };
  evaluation: Record<string, unknown> | null;
  created_at: string;
}

interface FusionRunDetail {
  id: string;
  mode: string;
  model_id: string;
  origin: DataOrigin;
  evaluation: {
    available?: boolean;
    dataset_name?: string;
    origin?: string;
    precision?: number;
    recall?: number;
    f1_score?: number;
    roc_auc?: number;
  } | null;
  maps: {
    probability: number[][];
    uncertainty: number[][];
    agreement: number[][];
    hsi_probability: number[][];
    gpr_probability: number[][];
  };
  anomalies: {
    id: string;
    anomaly_code: string;
    local_x_m: number;
    local_y_m: number;
    fusion_confidence: number;
    uncertainty: number;
    modality_agreement: number;
    hsi_contribution: number;
    gpr_contribution: number;
    classification_hypothesis: string;
    explainability: Record<string, unknown>;
  }[];
}

export default function FusionEnginePage() {
  const { activeProjectId, setActiveJobId, pushToast } = useTerraStore();

  const [mode, setMode] = useState<"hsi_only" | "gpr_only" | "joint_fusion">("joint_fusion");
  const [selectedHsi, setSelectedHsi] = useState<string>("");
  const [selectedGpr, setSelectedGpr] = useState<string>("");
  const [selectedModel, setSelectedModel] = useState<string>("terra-fusion-logodds-v1");
  const [threshold, setThreshold] = useState(0.56);
  const [rxMode, setRxMode] = useState<"global" | "local">("global");
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);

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
  const modelsQuery = useQuery({
    queryKey: ["fusion-models"],
    queryFn: () => apiFetch<ModelRegistryItem[]>("/fusion/models"),
  });
  const runsQuery = useQuery({
    queryKey: ["fusion-runs", projectId],
    queryFn: () => apiFetch<FusionRunSummary[]>(`/fusion/runs?project_id=${projectId}`),
    enabled: Boolean(projectId),
  });

  const hsiDatasets = (datasetsQuery.data ?? []).filter(
    (d) => d.modality === "hsi" && d.status === "ready"
  );
  const gprDatasets = (datasetsQuery.data ?? []).filter(
    (d) => d.modality === "gpr" && d.status === "ready"
  );

  useEffect(() => {
    if (!selectedHsi && hsiDatasets[0]) setSelectedHsi(hsiDatasets[0].id);
    if (!selectedGpr && gprDatasets[0]) setSelectedGpr(gprDatasets[0].id);
  }, [hsiDatasets, gprDatasets, selectedHsi, selectedGpr]);

  useEffect(() => {
    const models = modelsQuery.data ?? [];
    const matching = models.find((m) => m.modality_scope === mode);
    if (matching) setSelectedModel(matching.id);
  }, [mode, modelsQuery.data]);

  const activeRunId = selectedRunId ?? runsQuery.data?.[0]?.id ?? null;

  const pairCheckQuery = useQuery({
    queryKey: ["pair-check", selectedHsi, selectedGpr],
    queryFn: () =>
      apiFetch<{
        compatible: boolean;
        crs_match: boolean;
        hsi_crs: string;
        gpr_crs: string;
        overlap: { iou: number; overlap_a: number; overlap_b: number };
        warning: string | null;
      }>("/fusion/pair-check", {
        method: "POST",
        body: JSON.stringify({ hsi_dataset_id: selectedHsi, gpr_dataset_id: selectedGpr }),
      }),
    enabled: Boolean(selectedHsi && selectedGpr && mode === "joint_fusion"),
  });

  const runDetailQuery = useQuery({
    queryKey: ["fusion-run-detail", activeRunId],
    queryFn: () => apiFetch<FusionRunDetail>(`/fusion/runs/${activeRunId}`),
    enabled: Boolean(activeRunId),
  });

  const launchMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ job_id: string }>("/fusion/run", {
        method: "POST",
        body: JSON.stringify({
          project_id: projectId,
          mode,
          model_id: selectedModel,
          hsi_dataset_id: mode !== "gpr_only" ? selectedHsi || null : null,
          gpr_dataset_id: mode !== "hsi_only" ? selectedGpr || null : null,
          threshold,
          rx_mode: rxMode,
        }),
      }),
    onSuccess: (res) => {
      setActiveJobId(res.job_id);
      pushToast(`Fusion job queued (${mode})`, "info");
    },
    onError: (err) => pushToast((err as Error).message, "warning"),
  });

  if (!projectId) {
    return (
      <TerraShell>
        <EmptyState
          icon={<Layers className="h-8 w-8" />}
          title="No Project Active"
          description="Select or seed a Demo Project from Intelligence Overview."
        />
      </TerraShell>
    );
  }

  const detail = runDetailQuery.data;

  return (
    <TerraShell>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="font-serif text-xl font-semibold text-[#E6F2F5]">
              05 · Multimodal Fusion Engine
            </h1>
            <p className="text-[12.5px] text-[#8EB4C2]">
              HSI-only, GPR-only, and uncertainty-weighted log-odds fusion with explicit modality agreement &amp; explainability.
            </p>
          </div>
          {runsQuery.data && runsQuery.data.length > 0 && (
            <select
              aria-label="Select Analysis Run"
              value={activeRunId ?? ""}
              onChange={(e) => setSelectedRunId(e.target.value)}
              className="rounded-[4px] border border-[#244A5E] bg-[#112430] px-2.5 py-1 font-mono text-[11px] text-[#E6F2F5]"
            >
              {runsQuery.data.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.mode.toUpperCase()} · {r.summary.anomaly_count} indicators · {r.id.slice(0, 8)}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Run Configuration Wizard */}
        <div className="grid grid-cols-1 gap-4 rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-4 lg:grid-cols-3">
          <div className="space-y-3">
            <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8EB4C2]">
              1. Modality &amp; Pairing
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ["hsi_only", "HSI Only"],
                  ["gpr_only", "GPR Only"],
                  ["joint_fusion", "HSI + GPR"],
                ] as const
              ).map(([m, lbl]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`rounded-[4px] border py-1.5 font-mono text-[10.5px] ${
                    mode === m
                      ? "border-[#5EC4D4] bg-[#0B1A24] text-[#E6F2F5]"
                      : "border-[#244A5E] text-[#8EB4C2]"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {mode !== "gpr_only" && (
              <label className="block font-mono text-[10.5px] text-[#8EB4C2]">
                HSI Dataset
                <select
                  value={selectedHsi}
                  onChange={(e) => setSelectedHsi(e.target.value)}
                  className="mt-1 w-full rounded-[4px] border border-[#244A5E] bg-[#0B1A24] px-2 py-1 text-[#E6F2F5]"
                >
                  {hsiDatasets.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {mode !== "hsi_only" && (
              <label className="block font-mono text-[10.5px] text-[#8EB4C2]">
                GPR Dataset
                <select
                  value={selectedGpr}
                  onChange={(e) => setSelectedGpr(e.target.value)}
                  className="mt-1 w-full rounded-[4px] border border-[#244A5E] bg-[#0B1A24] px-2 py-1 text-[#E6F2F5]"
                >
                  {gprDatasets.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {pairCheckQuery.data && (
              <div className="rounded-[4px] border border-[#244A5E]/70 bg-[#0B1A24] p-2 font-mono text-[10.5px]">
                <div className="flex justify-between">
                  <span className="text-[#8EB4C2]">Spatial Overlap (IoU)</span>
                  <span className="text-[#8EB4C2] tabular-nums">
                    {(pairCheckQuery.data.overlap.iou * 100).toFixed(1)}% ·{" "}
                    {pairCheckQuery.data.compatible ? "ALIGNED" : "DISJOINT"}
                  </span>
                </div>
                <div className="text-[#5EC4D4]">
                  CRS: {pairCheckQuery.data.hsi_crs} ↔ {pairCheckQuery.data.gpr_crs}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8EB4C2]">
              2. Model Registry Selection
            </div>
            {(modelsQuery.data ?? [])
              .filter((m) => m.modality_scope === mode)
              .map((m) => (
                <label
                  key={m.id}
                  className={`block cursor-pointer rounded-[4px] border p-2.5 ${
                    selectedModel === m.id
                      ? "border-[#5EC4D4] bg-[#0B1A24]"
                      : "border-[#244A5E]/70 bg-[#0B1A24]/40"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] font-semibold text-[#E6F2F5]">
                      <input
                        type="radio"
                        name="model_id"
                        checked={selectedModel === m.id}
                        onChange={() => setSelectedModel(m.id)}
                        className="mr-2 accent-[#5EC4D4]"
                      />
                      {m.name}
                    </span>
                    <span className="font-mono text-[10px] text-[#5EC4D4]">v{m.version}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#8EB4C2]">{m.description}</p>
                  <div className="mt-1 font-mono text-[9.5px] text-[#8EB4C2]/80">
                    Formulation: {m.training_dataset_name}
                  </div>
                </label>
              ))}
          </div>

          <div className="space-y-3">
            <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8EB4C2]">
              3. Threshold &amp; Execution
            </div>
            <label className="block font-mono text-[11px] text-[#8EB4C2]">
              Detection Threshold: {threshold.toFixed(2)}
              <input
                type="range"
                min={0.35}
                max={0.85}
                step={0.02}
                value={threshold}
                onChange={(e) => setThreshold(Number(e.target.value))}
                className="mt-1 w-full accent-[#5EC4D4]"
              />
            </label>
            <label className="block font-mono text-[11px] text-[#8EB4C2]">
              HSI RX Background Mode
              <select
                value={rxMode}
                onChange={(e) => setRxMode(e.target.value as "global" | "local")}
                className="mt-1 w-full rounded-[4px] border border-[#244A5E] bg-[#0B1A24] px-2 py-1 text-[#E6F2F5]"
              >
                <option value="global">Global Regularized RX</option>
                <option value="local">Local Dual-Window RX</option>
              </select>
            </label>
            <button
              type="button"
              disabled={launchMutation.isPending}
              onClick={() => launchMutation.mutate()}
              className="flex w-full items-center justify-center gap-2 rounded-[4px] border border-[#5EC4D4] bg-[#1A6E82] py-2 font-mono text-[12px] font-medium text-[#E6F2F5] hover:bg-[#38B2CE]"
            >
              <Play className="h-3.5 w-3.5" />
              {launchMutation.isPending ? "Submitting Job…" : "Execute Fusion Pipeline"}
            </button>
          </div>
        </div>

        {/* Results Workspace */}
        {runDetailQuery.isLoading ? (
          <SkeletonLoader rows={5} />
        ) : detail ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-serif text-[14px] text-[#E6F2F5]">
                    Fused Anomaly Probability
                  </span>
                  <ProvenanceBadge origin={detail.origin} compact />
                </div>
                <HeatmapLayer
                  matrix={detail.maps.probability}
                  scaleId="anomaly_probability"
                  overlayMarkers={detail.anomalies.map((a) => ({
                    xM: a.local_x_m,
                    yM: a.local_y_m,
                    label: a.anomaly_code.split("-").slice(0, 2).join("-"),
                    inferred: true,
                  }))}
                />
                <ColorScaleLegend scaleId="anomaly_probability" />
              </div>

              <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-serif text-[14px] text-[#E6F2F5]">
                    Epistemic &amp; Sampling Uncertainty
                  </span>
                  <ProvenanceBadge origin={detail.origin} compact />
                </div>
                <HeatmapLayer matrix={detail.maps.uncertainty} scaleId="uncertainty" />
                <ColorScaleLegend scaleId="uncertainty" />
              </div>

              <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-serif text-[14px] text-[#E6F2F5]">
                    Modality Agreement (HSI ↔ GPR)
                  </span>
                  <ProvenanceBadge origin={detail.origin} compact />
                </div>
                <HeatmapLayer matrix={detail.maps.agreement} scaleId="gpr_amplitude" />
                <ColorScaleLegend scaleId="gpr_amplitude" />
              </div>
            </div>

            {/* Honest Evaluation Panel */}
            <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <h4 className="font-serif text-[15px] text-[#E6F2F5]">
                  Quantitative Evaluation &amp; Per-Anomaly Explainability
                </h4>
                <ProvenanceBadge origin={detail.origin} />
              </div>
              {detail.evaluation?.available ? (
                <div className="mb-3 rounded-[4px] border border-[#5EC4D4]/60 bg-[#0B1A24] p-3 font-mono text-[11.5px] text-[#E6F2F5]">
                  <div className="text-[#5EC4D4] mb-1">
                    Computed against labelled ground truth: <strong>{detail.evaluation.dataset_name}</strong> (Origin:{" "}
                    {detail.evaluation.origin?.toUpperCase()})
                  </div>
                  <div className="flex flex-wrap gap-6 tabular-nums">
                    <span>Precision: <strong>{detail.evaluation.precision}</strong></span>
                    <span>Recall: <strong>{detail.evaluation.recall}</strong></span>
                    <span>F1 Score: <strong>{detail.evaluation.f1_score}</strong></span>
                    <span>ROC-AUC: <strong>{detail.evaluation.roc_auc}</strong></span>
                  </div>
                </div>
              ) : (
                <div className="mb-3 rounded-[4px] border border-[#244A5E] bg-[#0B1A24] p-2.5 font-mono text-[11px] text-[#8EB4C2]">
                  Evaluation metrics not computed: this survey has no ground-truth label mask.
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {detail.anomalies.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-[4px] border border-[#244A5E]/70 bg-[#0B1A24] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[12px] font-bold text-[#E6F2F5]">
                        {a.anomaly_code}
                      </span>
                      <ModalityAgreementGlyph
                        agreement={a.modality_agreement}
                        hsiShare={a.hsi_contribution}
                        gprShare={a.gpr_contribution}
                      />
                    </div>
                    <p className="text-[11.5px] text-[#5EC4D4]">{a.classification_hypothesis}</p>
                    <ConfidenceMeter value={a.fusion_confidence} />
                    <UncertaintyBar value={a.uncertainty} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </TerraShell>
  );
}
