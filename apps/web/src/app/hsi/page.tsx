"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import type { DataOrigin, Dataset, Project } from "@terra/types";
import {
  ChartFrame,
  ColorScaleLegend,
  EmptyState,
  HeatmapLayer,
  ProvenanceBadge,
  ScatterPCA,
  SkeletonLoader,
  SpectralPlot,
  Tabs,
  Tooltip,
} from "@terra/ui";
import { TerraShell } from "@/components/TerraShell";
import { apiFetch } from "@/lib/api";
import { useTerraStore } from "@/lib/store";

interface HSIOverview {
  dataset_id: string;
  name: string;
  origin: DataOrigin;
  shape: { bands: number; rows: number; cols: number };
  wavelengths_nm: number[];
  fwhm_nm: number[];
  band_means: number[];
  band_stds: number[];
  qa: {
    band_count: number;
    good_band_count: number;
    bad_band_indices: number[];
    bad_band_ratio: number;
    estimated_snr_db: number;
    wavelength_monotonic: boolean;
    warnings: string[];
    qa_pass: boolean;
  };
}

interface HSIRunOutput {
  dataset_id: string;
  dataset_origin: DataOrigin;
  derived_origin: DataOrigin;
  inferred_origin: DataOrigin;
  good_wavelengths_nm: number[];
  pca_explained_variance_ratio: number[];
  mnf_eigenvalues: number[];
  pca_components: number[][][];
  mnf_components: number[][][];
  indices: Record<string, number[][]>;
  rx_probability_map: number[][];
  rx_band_contributions: number[];
}

export default function HSILaboratoryPage() {
  const { activeProjectId, pushToast } = useTerraStore();

  const [activeTab, setActiveTab] = useState("bands");
  const [selectedBandIdx, setSelectedBandIdx] = useState(12);
  const [selectedPixel, setSelectedPixel] = useState<{ row: number; col: number }>({
    row: 16,
    col: 31,
  });
  const [rgbBands, setRgbBands] = useState({ r: 10, g: 5, b: 2, stretch: 2 });
  const [rxMode, setRxMode] = useState<"global" | "local">("global");
  const [rxThreshold, setRxThreshold] = useState(0.55);
  const [activeIndexKey, setActiveIndexKey] = useState("ndvi");
  const [activePcaIdx, setActivePcaIdx] = useState(0);
  const [stages, setStages] = useState([
    { name: "bad_band_mask", label: "Bad-Band Masking (H₂O Vapor)", enabled: true },
    { name: "savitzky_golay", label: "Savitzky-Golay Smoothing (w=5)", enabled: true },
    { name: "continuum_removal", label: "Hull Continuum Removal", enabled: false },
  ]);

  const compositeCanvasRef = useRef<HTMLCanvasElement | null>(null);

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
  const hsiDatasets = (datasetsQuery.data ?? []).filter(
    (d) => d.modality === "hsi" && d.status === "ready"
  );
  const [datasetId, setDatasetId] = useState<string | null>(null);
  const activeDsId = datasetId ?? hsiDatasets[0]?.id ?? null;

  const overviewQuery = useQuery({
    queryKey: ["hsi-overview", activeDsId],
    queryFn: () => apiFetch<HSIOverview>(`/hsi/${activeDsId}/overview`),
    enabled: Boolean(activeDsId),
  });

  const bandQuery = useQuery({
    queryKey: ["hsi-band", activeDsId, selectedBandIdx],
    queryFn: () =>
      apiFetch<{ matrix: number[][]; wavelength_nm: number; origin: DataOrigin }>(
        `/hsi/${activeDsId}/band/${selectedBandIdx}`
      ),
    enabled: Boolean(activeDsId),
  });

  const spectrumQuery = useQuery({
    queryKey: ["hsi-spectrum", activeDsId, selectedPixel.row, selectedPixel.col],
    queryFn: () =>
      apiFetch<{
        wavelengths_nm: number[];
        reflectance: number[];
        origin: DataOrigin;
        library_matches: {
          id: string;
          label: string;
          sam_angle_rad: number;
          cosine_similarity: number;
          reference_reflectance: number[];
        }[];
      }>(`/hsi/${activeDsId}/spectrum?row=${selectedPixel.row}&col=${selectedPixel.col}&radius=1`),
    enabled: Boolean(activeDsId),
  });

  const compositeQuery = useQuery({
    queryKey: ["hsi-composite", activeDsId, rgbBands],
    queryFn: () =>
      apiFetch<{ rows: number; cols: number; rgb: number[][][] }>(
        `/hsi/${activeDsId}/composite`,
        {
          method: "POST",
          body: JSON.stringify({
            red_band: rgbBands.r,
            green_band: rgbBands.g,
            blue_band: rgbBands.b,
            stretch_pct: rgbBands.stretch,
          }),
        }
      ),
    enabled: Boolean(activeDsId) && activeTab === "composite",
  });

  const runMutation = useMutation({
    mutationFn: () =>
      apiFetch<HSIRunOutput>(`/hsi/${activeDsId}/run`, {
        method: "POST",
        body: JSON.stringify({
          rx_mode: rxMode,
          n_components: 5,
          stages: stages.map((s) => ({ name: s.name, enabled: s.enabled })),
        }),
      }),
    onSuccess: () => pushToast("HSI pipeline execution complete", "success"),
    onError: (err) => pushToast((err as Error).message, "warning"),
  });

  // Trigger initial pipeline run automatically once dataset loads
  useEffect(() => {
    if (activeDsId && !runMutation.data && !runMutation.isPending) {
      runMutation.mutate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDsId]);

  // Draw RGB composite onto canvas
  useEffect(() => {
    const data = compositeQuery.data;
    const canvas = compositeCanvasRef.current;
    if (!data || !canvas) return;
    canvas.width = data.cols;
    canvas.height = data.rows;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const img = ctx.createImageData(data.cols, data.rows);
    for (let r = 0; r < data.rows; r++) {
      for (let c = 0; c < data.cols; c++) {
        const px = data.rgb[data.rows - 1 - r]?.[c] ?? [0, 0, 0];
        const idx = (r * data.cols + c) * 4;
        img.data[idx] = px[0] ?? 0;
        img.data[idx + 1] = px[1] ?? 0;
        img.data[idx + 2] = px[2] ?? 0;
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [compositeQuery.data]);

  const ov = overviewQuery.data;
  const runData = runMutation.data;

  const thresholdedRx = useMemo(() => {
    if (!runData) return [];
    return runData.rx_probability_map.map((row) =>
      row.map((v) => (v >= rxThreshold ? v : v * 0.25))
    );
  }, [runData, rxThreshold]);

  if (!activeDsId) {
    return (
      <TerraShell>
        <EmptyState
          icon={<Sparkles className="h-8 w-8" />}
          title="No HSI Cube Available"
          description="Load the Demo Project on Intelligence Overview or upload an HSI cube (.npz / GeoTIFF) in Dataset Management."
        />
      </TerraShell>
    );
  }

  const inspector = ov ? (
    <div className="p-3 space-y-3">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8EB4C2]">
          Cube QA & Pipeline
        </span>
        <ProvenanceBadge origin={ov.origin} compact />
      </div>
      <div className="rounded-[4px] border border-[#244A5E]/60 bg-[#0B1A24] p-2.5 font-mono text-[11px] space-y-1 tabular-nums">
        <div className="flex justify-between">
          <span className="text-[#8EB4C2]">Dimensions</span>
          <span>{ov.shape.bands} × {ov.shape.rows} × {ov.shape.cols}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#8EB4C2]">Est. SNR</span>
          <span className="text-[#5EC4D4]">{ov.qa.estimated_snr_db.toFixed(1)} dB</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#8EB4C2]">Bad Bands</span>
          <span>
            {ov.qa.bad_band_indices.length} ({(ov.qa.bad_band_ratio * 100).toFixed(1)}%)
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#8EB4C2]">QA Gate</span>
          <span className={ov.qa.qa_pass ? "text-[#8EB4C2]" : "text-[#67D4E8]"}>
            {ov.qa.qa_pass ? "PASS" : "WARN"}
          </span>
        </div>
      </div>

      <div className="space-y-2 border-t border-[#244A5E]/50 pt-2">
        <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8EB4C2]">
          Reversible Correction Chain
        </div>
        {stages.map((st, idx) => (
          <label key={st.name} className="flex items-center gap-2 text-[12px] text-[#E6F2F5]">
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

        <div className="pt-1">
          <label className="block font-mono text-[10px] uppercase text-[#8EB4C2]">
            RX Detector Window
            <select
              value={rxMode}
              onChange={(e) => setRxMode(e.target.value as "global" | "local")}
              className="mt-1 w-full rounded-[4px] border border-[#244A5E] bg-[#0B1A24] px-2 py-1 font-mono text-[11px] text-[#E6F2F5]"
            >
              <option value="global">Global Mahalanobis RX</option>
              <option value="local">Local Dual-Window RX</option>
            </select>
          </label>
        </div>

        <button
          type="button"
          disabled={runMutation.isPending}
          onClick={() => runMutation.mutate()}
          className="w-full rounded-[4px] border border-[#5EC4D4] bg-[#1A6E82] py-1.5 font-mono text-[11px] font-medium text-[#E6F2F5] hover:bg-[#38B2CE]"
        >
          {runMutation.isPending ? "Recomputing Pipeline…" : "Re-run HSI Pipeline"}
        </button>
      </div>

      {spectrumQuery.data && (
        <div className="border-t border-[#244A5E]/50 pt-2 space-y-1.5">
          <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8EB4C2]">
            Spectral Angle Matches (Cell {selectedPixel.col},{selectedPixel.row})
          </div>
          {spectrumQuery.data.library_matches.slice(0, 3).map((m) => (
            <div
              key={m.id}
              className="flex items-center justify-between rounded-[4px] bg-[#0B1A24] px-2 py-1 font-mono text-[10.5px]"
            >
              <span className="truncate text-[#E6F2F5]">{m.label}</span>
              <span className="text-[#5EC4D4] tabular-nums">
                {(m.cosine_similarity * 100).toFixed(1)}%
              </span>
            </div>
          ))}
        </div>
      )}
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
                03 · Hyperspectral Imaging Laboratory
              </h1>
              <p className="text-[12.5px] text-[#8EB4C2]">
                Band exploration, spectral library matching, PCA/MNF decomposition, and Reed-Xiaoli anomaly detection.
              </p>
            </div>
            <select
              aria-label="Select HSI Dataset"
              value={activeDsId}
              onChange={(e) => setDatasetId(e.target.value)}
              className="rounded-[4px] border border-[#244A5E] bg-[#112430] px-2.5 py-1 font-mono text-[11px] text-[#E6F2F5]"
            >
              {hsiDatasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <Tabs
            activeId={activeTab}
            onChange={setActiveTab}
            tabs={[
              { id: "bands", label: "Band & Spectral Signature" },
              { id: "composite", label: "RGB / False-Colour Composite" },
              { id: "pca", label: "PCA / MNF & Indices" },
              { id: "rx", label: "RX Anomaly & Explainability" },
            ]}
          />

          {activeTab === "bands" && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] text-[#E6F2F5]">
                    Band #{selectedBandIdx + 1} ·{" "}
                    <strong className="text-[#5EC4D4]">
                      {ov.wavelengths_nm[selectedBandIdx]?.toFixed(1)} nm
                    </strong>{" "}
                    (FWHM {ov.fwhm_nm[selectedBandIdx]?.toFixed(1) ?? "35.0"} nm)
                  </span>
                  <ProvenanceBadge origin={ov.origin} compact />
                </div>
                <input
                  type="range"
                  min={0}
                  max={ov.shape.bands - 1}
                  value={selectedBandIdx}
                  aria-label="Select spectral band wavelength"
                  onChange={(e) => setSelectedBandIdx(Number(e.target.value))}
                  className="w-full accent-[#5EC4D4]"
                />
                {bandQuery.data && (
                  <HeatmapLayer
                    matrix={bandQuery.data.matrix}
                    scaleId="elevation"
                    selectedCell={selectedPixel}
                    onSelectCell={(row, col) => setSelectedPixel({ row, col })}
                  />
                )}
              </div>

              <div className="space-y-3">
                <ChartFrame
                  title={`Pixel/ROI Spectrum (${selectedPixel.col}, ${selectedPixel.row})`}
                  units="Reflectance 0–1 vs nm"
                  origin={ov.origin}
                >
                  {spectrumQuery.data ? (
                    <SpectralPlot
                      wavelengthsNm={spectrumQuery.data.wavelengths_nm}
                      reflectance={spectrumQuery.data.reflectance}
                      badBands={ov.qa.bad_band_indices}
                      referenceSeries={spectrumQuery.data.library_matches
                        .slice(0, 2)
                        .map((m) => ({
                          label: m.label,
                          values: m.reference_reflectance,
                        }))}
                    />
                  ) : (
                    <SkeletonLoader rows={3} />
                  )}
                </ChartFrame>
                <div className="rounded-[4px] border border-[#244A5E]/60 bg-[#112430] p-3 text-[11.5px] text-[#8EB4C2]">
                  Shaded vertical bars mark atmospheric water-vapor absorption bands (1345–1455 nm &amp; 1800–1955 nm) masked prior to RX covariance inversion.
                </div>
              </div>
            </div>
          )}

          {activeTab === "composite" && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-3 space-y-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setRgbBands({ r: 7, g: 4, b: 1, stretch: 2 })}
                    className="rounded-[4px] border border-[#244A5E] bg-[#0B1A24] px-2.5 py-1 font-mono text-[10.5px] text-[#E6F2F5] hover:border-[#5EC4D4]"
                  >
                    True Colour (VIS)
                  </button>
                  <button
                    type="button"
                    onClick={() => setRgbBands({ r: 12, g: 7, b: 4, stretch: 2 })}
                    className="rounded-[4px] border border-[#244A5E] bg-[#0B1A24] px-2.5 py-1 font-mono text-[10.5px] text-[#5EC4D4] hover:border-[#5EC4D4]"
                  >
                    CIR False Colour (NIR/R/G)
                  </button>
                  <button
                    type="button"
                    onClick={() => setRgbBands({ r: 50, g: 35, b: 11, stretch: 2 })}
                    className="rounded-[4px] border border-[#244A5E] bg-[#0B1A24] px-2.5 py-1 font-mono text-[10.5px] text-[#67D4E8] hover:border-[#5EC4D4]"
                  >
                    SWIR Soil Alteration
                  </button>
                </div>
                <canvas
                  ref={compositeCanvasRef}
                  className="aspect-square w-full rounded-[4px] border border-[#244A5E]"
                  style={{ imageRendering: "pixelated" }}
                />
              </div>

              <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-4 space-y-4">
                <h4 className="font-serif text-base text-[#E6F2F5]">Composite Band Triplet &amp; Stretch</h4>
                {(["r", "g", "b"] as const).map((ch) => (
                  <label key={ch} className="block font-mono text-[11px] text-[#8EB4C2]">
                    {ch.toUpperCase()} Channel: Band #{rgbBands[ch] + 1} (
                    {ov.wavelengths_nm[rgbBands[ch]]?.toFixed(1)} nm)
                    <input
                      type="range"
                      min={0}
                      max={ov.shape.bands - 1}
                      value={rgbBands[ch]}
                      onChange={(e) =>
                        setRgbBands((prev) => ({ ...prev, [ch]: Number(e.target.value) }))
                      }
                      className="mt-1 w-full accent-[#5EC4D4]"
                    />
                  </label>
                ))}
                <label className="block font-mono text-[11px] text-[#8EB4C2]">
                  Linear Percentile Stretch ({rgbBands.stretch}%)
                  <input
                    type="range"
                    min={0}
                    max={10}
                    step={0.5}
                    value={rgbBands.stretch}
                    onChange={(e) =>
                      setRgbBands((prev) => ({ ...prev, stretch: Number(e.target.value) }))
                    }
                    className="mt-1 w-full accent-[#5EC4D4]"
                  />
                </label>
              </div>
            </div>
          )}

          {activeTab === "pca" && runData && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="space-y-3">
                <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] text-[#E6F2F5]">
                      PCA Component #{activePcaIdx + 1}
                    </span>
                    <div className="flex gap-1">
                      {[0, 1, 2, 3, 4].map((idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setActivePcaIdx(idx)}
                          className={`px-2 py-0.5 font-mono text-[10px] rounded-[4px] border ${
                            activePcaIdx === idx
                              ? "border-[#5EC4D4] bg-[#0B1A24] text-[#E6F2F5]"
                              : "border-[#244A5E] text-[#8EB4C2]"
                          }`}
                        >
                          PC{idx + 1}
                        </button>
                      ))}
                    </div>
                  </div>
                  <HeatmapLayer
                    matrix={runData.pca_components[activePcaIdx] ?? []}
                    scaleId="spectral_deviation"
                  />
                </div>
                <ChartFrame
                  title="PCA Explained Variance Scree"
                  units="% variance"
                  origin={runData.derived_origin}
                >
                  <ScatterPCA explainedVariance={runData.pca_explained_variance_ratio} />
                </ChartFrame>
              </div>

              <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-serif text-[14px] text-[#E6F2F5]">
                    Vegetation &amp; Soil Mineralogy Indices
                  </span>
                  <div className="flex gap-1">
                    {(
                      [
                        ["ndvi", "NDVI"],
                        ["ndwi", "NDWI"],
                        ["clay_index", "Clay 2200nm"],
                        ["iron_oxide", "Iron Oxide"],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setActiveIndexKey(k)}
                        className={`px-2 py-0.5 font-mono text-[10px] rounded-[4px] border ${
                          activeIndexKey === k
                            ? "border-[#5EC4D4] bg-[#0B1A24] text-[#E6F2F5]"
                            : "border-[#244A5E] text-[#8EB4C2]"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <HeatmapLayer
                  matrix={runData.indices[activeIndexKey] ?? []}
                  scaleId="elevation"
                />
                <ColorScaleLegend scaleId="elevation" />
              </div>
            </div>
          )}

          {activeTab === "rx" && runData && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <Tooltip
                    term="Reed-Xiaoli (RX) Spectral Anomaly"
                    explanation="Computes Mahalanobis distance of each pixel spectrum against the background covariance matrix, highlighting anomalous surface mineralogy or vegetation stress."
                  />
                  <ProvenanceBadge origin={runData.inferred_origin} compact />
                </div>
                <label className="block font-mono text-[11px] text-[#8EB4C2]">
                  Probability Display Threshold: {rxThreshold.toFixed(2)}
                  <input
                    type="range"
                    min={0.2}
                    max={0.9}
                    step={0.05}
                    value={rxThreshold}
                    onChange={(e) => setRxThreshold(Number(e.target.value))}
                    className="mt-1 w-full accent-[#5EC4D4]"
                  />
                </label>
                <HeatmapLayer matrix={thresholdedRx} scaleId="anomaly_probability" />
                <ColorScaleLegend scaleId="anomaly_probability" />
              </div>

              <ChartFrame
                title="RX Top Driving Wavelength Contributions"
                units="normalized share"
                origin={runData.inferred_origin}
              >
                <div className="space-y-1.5 max-h-96 overflow-y-auto pr-1">
                  {runData.good_wavelengths_nm
                    .map((wl, i) => ({ wl, w: runData.rx_band_contributions[i] ?? 0 }))
                    .sort((a, b) => b.w - a.w)
                    .slice(0, 12)
                    .map((item) => (
                      <div key={item.wl} className="space-y-0.5">
                        <div className="flex justify-between font-mono text-[10.5px] tabular-nums">
                          <span className="text-[#E6F2F5]">{item.wl.toFixed(1)} nm</span>
                          <span className="text-[#5EC4D4]">{(item.w * 100).toFixed(2)}%</span>
                        </div>
                        <div className="h-1.5 w-full rounded-[2px] bg-[#0B1A24]">
                          <div
                            className="h-full bg-[#38B2CE]"
                            style={{ width: `${Math.min(100, item.w * 900)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                </div>
              </ChartFrame>
            </div>
          )}
        </div>
      )}
    </TerraShell>
  );
}
