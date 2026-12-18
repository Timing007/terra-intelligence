"use client";

import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Compass, Layers, Ruler, Search } from "lucide-react";
import type { AnomalyRecord, Dataset, LayerConfig, Project } from "@terra/types";
import {
  AnomalyCard,
  EmptyState,
  LayerPanel,
  SkeletonLoader,
} from "@terra/ui";
import { GeoMap } from "@/components/GeoMap";
import { TerraShell } from "@/components/TerraShell";
import { apiFetch } from "@/lib/api";
import { useTerraStore } from "@/lib/store";

function haversineMeters(lon1: number, lat1: number, lon2: number, lat2: number): { distM: number; bearingDeg: number } {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const distM = 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
  const bearingDeg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return { distM, bearingDeg };
}

export default function EarthExplorerPage() {
  const { activeProjectId, basemapMode, setBasemapMode, pushToast } = useTerraStore();

  const [domainMode, setDomainMode] = useState<"surface" | "subsurface">("surface");
  const [showGraticule, setShowGraticule] = useState(true);
  const [coordInput, setCoordInput] = useState("51.1789, -1.8262");
  const [coordResult, setCoordResult] = useState<{
    lon: number;
    lat: number;
    dms: string;
    utm: { epsg: string; zone: string; easting_m: number; northing_m: number };
  } | null>(null);
  const [focusCenter, setFocusCenter] = useState<[number, number] | null>(null);
  const [selectedAnomalyId, setSelectedAnomalyId] = useState<string | null>(null);
  const [measurePts, setMeasurePts] = useState<[number, number][]>([]);
  const [measureActive, setMeasureActive] = useState(false);

  const [layers, setLayers] = useState<LayerConfig[]>([
    {
      id: "hsi-rx",
      label: "HSI Spectral Anomaly (RX)",
      group: "surface",
      origin: "synthetic",
      visible: true,
      opacity: 0.75,
      blendMode: "normal",
      scaleId: "spectral_deviation",
    },
    {
      id: "dem-elev",
      label: "Surface Terrain DEM",
      group: "surface",
      origin: "synthetic",
      visible: true,
      opacity: 0.65,
      blendMode: "normal",
      scaleId: "elevation",
    },
    {
      id: "gpr-transects",
      label: "GPR Survey Transects (400 MHz)",
      group: "subsurface",
      origin: "synthetic",
      visible: true,
      opacity: 0.9,
      blendMode: "normal",
      scaleId: "gpr_amplitude",
    },
    {
      id: "fusion-anomalies",
      label: "Joint Fusion Anomaly Polygons",
      group: "fusion",
      origin: "synthetic",
      visible: true,
      opacity: 0.85,
      blendMode: "normal",
      scaleId: "anomaly_probability",
    },
  ]);

  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: () => apiFetch<Project[]>("/projects"),
  });
  const projectId = activeProjectId ?? projectsQuery.data?.[0]?.id ?? null;
  const activeProject = projectsQuery.data?.find((p) => p.id === projectId);

  const datasetsQuery = useQuery({
    queryKey: ["datasets", projectId],
    queryFn: () => apiFetch<Dataset[]>(`/datasets?project_id=${projectId}`),
    enabled: Boolean(projectId),
  });

  const anomaliesQuery = useQuery({
    queryKey: ["anomalies", projectId],
    queryFn: () => apiFetch<AnomalyRecord[]>(`/anomalies?project_id=${projectId}`),
    enabled: Boolean(projectId),
  });

  const gprDataset = datasetsQuery.data?.find((d) => d.modality === "gpr" && d.status === "ready");
  const gprOverviewQuery = useQuery({
    queryKey: ["gpr-overview", gprDataset?.id],
    queryFn: () =>
      apiFetch<{
        lines: { line_id: string; start_lonlat: [number, number]; end_lonlat: [number, number] }[];
      }>(`/gpr/${gprDataset?.id}/overview`),
    enabled: Boolean(gprDataset?.id),
  });

  const visibleLayers = useMemo(
    () =>
      layers.filter(
        (l) => l.group === "fusion" || l.group === domainMode
      ),
    [layers, domainMode]
  );

  const anomaliesGeojson = useMemo(
    () => ({
      type: "FeatureCollection" as const,
      features: (anomaliesQuery.data ?? []).map((a) => ({
        type: "Feature" as const,
        id: a.id,
        geometry: a.polygon_geojson,
        properties: {
          id: a.id,
          anomaly_code: a.anomaly_code,
          fusion_confidence: a.fusion_confidence,
        },
      })),
    }),
    [anomaliesQuery.data]
  );

  const selectedAnomaly = anomaliesQuery.data?.find((a) => a.id === selectedAnomalyId) ?? null;

  const handleCoordSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<NonNullable<typeof coordResult>>("/projects/geo-search", {
        method: "POST",
        body: JSON.stringify({ query: coordInput }),
      });
      setCoordResult(res);
      setFocusCenter([res.lon, res.lat]);
    } catch (err) {
      pushToast((err as Error).message, "warning");
    }
  };

  const measurement =
    measurePts.length === 2
      ? haversineMeters(
          measurePts[0]![0],
          measurePts[0]![1],
          measurePts[1]![0],
          measurePts[1]![1]
        )
      : null;

  const inspector = (
    <div className="p-3 space-y-3">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8EB4C2]">
          Layer Stack ({domainMode})
        </span>
        <Layers className="h-3.5 w-3.5 text-[#5EC4D4]" />
      </div>
      <LayerPanel
        layers={visibleLayers}
        onChange={(updated) =>
          setLayers((prev) =>
            prev.map((l) => updated.find((u) => u.id === l.id) ?? l)
          )
        }
      />
      {selectedAnomaly && (
        <div className="pt-2 border-t border-[#244A5E]/50">
          <AnomalyCard anomaly={selectedAnomaly} />
        </div>
      )}
    </div>
  );

  return (
    <TerraShell inspector={inspector}>
      {!projectId ? (
        <EmptyState
          icon={<Compass className="h-8 w-8" />}
          title="No Survey Selected"
          description="Load a Demo Project or upload datasets from Intelligence Overview first."
        />
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-serif text-xl font-semibold text-[#E6F2F5]">
                02 · Earth Explorer
              </h1>
              <p className="text-[12.5px] text-[#8EB4C2]">
                Geospatial Surface ↔ Subsurface explorer with DD/DMS/UTM coordinate search and transect overlays.
              </p>
            </div>

            {/* Surface <-> Subsurface Switch */}
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-[4px] border border-[#244A5E] bg-[#112430] p-0.5">
                <button
                  type="button"
                  onClick={() => setDomainMode("surface")}
                  className={`px-3 py-1 font-mono text-[11px] ${
                    domainMode === "surface"
                      ? "bg-[#5EC4D4] text-[#0B1A24] font-semibold"
                      : "text-[#8EB4C2]"
                  }`}
                >
                  SURFACE (HSI)
                </button>
                <button
                  type="button"
                  onClick={() => setDomainMode("subsurface")}
                  className={`px-3 py-1 font-mono text-[11px] ${
                    domainMode === "subsurface"
                      ? "bg-[#5EC4D4] text-[#0B1A24] font-semibold"
                      : "text-[#8EB4C2]"
                  }`}
                >
                  SUBSURFACE (GPR)
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowGraticule((g) => !g)}
                className={`rounded-[4px] border px-2.5 py-1.5 font-mono text-[10.5px] ${
                  showGraticule
                    ? "border-[#5EC4D4] bg-[#112430] text-[#E6F2F5]"
                    : "border-[#244A5E] text-[#8EB4C2]"
                }`}
              >
                Graticule
              </button>
              <button
                type="button"
                onClick={() =>
                  setBasemapMode(basemapMode === "offline-terrain" ? "osm-topo" : "offline-terrain")
                }
                className="rounded-[4px] border border-[#244A5E] bg-[#112430] px-2.5 py-1.5 font-mono text-[10.5px] text-[#5EC4D4] hover:border-[#5EC4D4]"
              >
                {basemapMode === "offline-terrain" ? "Basemap: Offline Grid" : "Basemap: OSM Topo"}
              </button>
            </div>
          </div>

          {/* Coordinate Search + Measure bar */}
          <div className="flex flex-wrap items-center gap-3 rounded-[4px] border border-[#244A5E]/60 bg-[#112430] p-2.5">
            <form onSubmit={handleCoordSearch} className="flex flex-1 items-center gap-2 min-w-[260px]">
              <Search className="h-4 w-4 text-[#8EB4C2]" />
              <input
                value={coordInput}
                onChange={(e) => setCoordInput(e.target.value)}
                aria-label="Search DD, DMS, or UTM coordinates"
                placeholder="DD (51.1789, -1.8262), DMS, or UTM (30N 582040 5670280)"
                className="flex-1 bg-[#0B1A24] border border-[#244A5E]/80 rounded-[4px] px-2.5 py-1 font-mono text-[11.5px] text-[#E6F2F5]"
              />
              <button
                type="submit"
                className="rounded-[4px] border border-[#5EC4D4] bg-[#0B1A24] px-3 py-1 font-mono text-[11px] text-[#E6F2F5] hover:bg-[#244A5E]/40"
              >
                Locate
              </button>
            </form>

            <button
              type="button"
              onClick={() => {
                setMeasureActive((m) => !m);
                setMeasurePts([]);
              }}
              className={`inline-flex items-center gap-1.5 rounded-[4px] border px-3 py-1 font-mono text-[11px] ${
                measureActive
                  ? "border-[#67D4E8] bg-[#1A6E82] text-[#E6F2F5]"
                  : "border-[#244A5E] bg-[#0B1A24] text-[#8EB4C2]"
              }`}
            >
              <Ruler className="h-3.5 w-3.5" />
              {measureActive ? "Click 2 Points on Map…" : "Measure Distance / Bearing"}
            </button>
          </div>

          {coordResult && (
            <div className="flex flex-wrap gap-4 rounded-[4px] border border-[#244A5E]/60 bg-[#0B1A24] px-3 py-2 font-mono text-[11px] text-[#5EC4D4] tabular-nums">
              <span>WGS84: {coordResult.lat.toFixed(6)}°, {coordResult.lon.toFixed(6)}°</span>
              <span>DMS: {coordResult.dms}</span>
              <span>
                UTM ({coordResult.utm.zone}): E {coordResult.utm.easting_m} m, N {coordResult.utm.northing_m} m
              </span>
            </div>
          )}

          {measurement && (
            <div className="rounded-[4px] border border-[#67D4E8]/70 bg-[#112430] px-3 py-2 font-mono text-[11.5px] text-[#E6F2F5] tabular-nums">
              Measured Span: <strong>{measurement.distM.toFixed(2)} m</strong> · Bearing:{" "}
              <strong>{measurement.bearingDeg.toFixed(1)}°</strong>
            </div>
          )}

          {datasetsQuery.isLoading ? (
            <SkeletonLoader rows={4} />
          ) : (
            <GeoMap
              bbox={activeProject?.bbox}
              anomaliesGeojson={anomaliesGeojson}
              gprLines={domainMode === "subsurface" ? gprOverviewQuery.data?.lines ?? [] : []}
              basemapMode={basemapMode}
              showGraticule={showGraticule}
              focusCenter={focusCenter}
              heightClass="h-[540px]"
              onSelectAnomaly={(id) => setSelectedAnomalyId(id)}
              onMapClickCoord={(lon, lat) => {
                if (!measureActive) return;
                setMeasurePts((prev) => (prev.length >= 2 ? [[lon, lat]] : [...prev, [lon, lat]]));
              }}
            />
          )}
        </div>
      )}
    </TerraShell>
  );
}
