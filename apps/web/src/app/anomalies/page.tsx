"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, ScanSearch } from "lucide-react";
import type { AnomalyRecord, Project, ValidationStatus } from "@terra/types";
import {
  AnomalyCard,
  DataTable,
  EmptyState,
  ProvenanceBadge,
  SkeletonLoader,
  ValidationStatusPill,
  type DataColumn,
} from "@terra/ui";
import { TerraShell } from "@/components/TerraShell";
import { apiFetch } from "@/lib/api";
import { useTerraStore } from "@/lib/store";

export default function AnomalyRegistryPage() {
  const qc = useQueryClient();
  const { activeProjectId, pushToast } = useTerraStore();

  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [minConf, setMinConf] = useState<number>(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [focusedId, setFocusedId] = useState<string | null>(null);

  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: () => apiFetch<Project[]>("/projects"),
  });
  const projectId = activeProjectId ?? projectsQuery.data?.[0]?.id ?? null;

  const anomaliesQuery = useQuery({
    queryKey: ["anomalies", projectId],
    queryFn: () => apiFetch<AnomalyRecord[]>(`/anomalies?project_id=${projectId}`),
    enabled: Boolean(projectId),
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      status,
      notes,
    }: {
      id: string;
      status: ValidationStatus;
      notes?: string;
    }) =>
      apiFetch<AnomalyRecord>(`/anomalies/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ validation_status: status, analyst_notes: notes }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["anomalies"] });
      qc.invalidateQueries({ queryKey: ["overview"] });
      pushToast("Anomaly validation status updated & audited", "success");
    },
    onError: (err) => pushToast((err as Error).message, "warning"),
  });

  const bulkMutation = useMutation({
    mutationFn: (status: ValidationStatus) =>
      apiFetch("/anomalies/bulk-status", {
        method: "POST",
        body: JSON.stringify({
          anomaly_ids: Array.from(selectedIds),
          validation_status: status,
        }),
      }),
    onSuccess: () => {
      setSelectedIds(new Set());
      qc.invalidateQueries({ queryKey: ["anomalies"] });
      qc.invalidateQueries({ queryKey: ["overview"] });
      pushToast("Bulk validation status updated", "success");
    },
  });

  const filtered = useMemo(() => {
    return (anomaliesQuery.data ?? []).filter((a) => {
      if (statusFilter !== "all" && a.validation_status !== statusFilter) return false;
      if (a.fusion_confidence < minConf) return false;
      return true;
    });
  }, [anomaliesQuery.data, statusFilter, minConf]);

  const focusedAnomaly =
    filtered.find((a) => a.id === focusedId) ?? filtered[0] ?? null;

  const columns: DataColumn<AnomalyRecord>[] = [
    {
      key: "code",
      label: "ID",
      sortValue: (r) => r.anomaly_code,
      render: (r) => (
        <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold">
          <span>{r.anomaly_code}</span>
          <ProvenanceBadge origin={r.origin} compact />
        </div>
      ),
    },
    {
      key: "coords",
      label: "Location (WGS84)",
      render: (r) => (
        <span className="font-mono text-[11px] tabular-nums text-[#5EC4D4]">
          {r.centroid_lat.toFixed(5)}, {r.centroid_lon.toFixed(5)}
        </span>
      ),
    },
    {
      key: "depth",
      label: "Depth (m)",
      sortValue: (r) => r.depth_min_m,
      render: (r) => (
        <span className="font-mono text-[11px] tabular-nums">
          {r.depth_min_m.toFixed(2)}–{r.depth_max_m.toFixed(2)}
        </span>
      ),
    },
    {
      key: "area",
      label: "Area (m²)",
      align: "right",
      sortValue: (r) => r.area_m2,
      render: (r) => <span className="font-mono text-[11px] tabular-nums">{r.area_m2.toFixed(1)}</span>,
    },
    {
      key: "conf",
      label: "Confidence",
      align: "right",
      sortValue: (r) => r.fusion_confidence,
      render: (r) => (
        <span className="font-mono text-[11px] tabular-nums text-[#67D4E8]">
          {r.fusion_confidence.toFixed(2)} (±{r.uncertainty.toFixed(2)})
        </span>
      ),
    },
    {
      key: "hypothesis",
      label: "Probabilistic Hypothesis",
      render: (r) => <span className="text-[11.5px]">{r.classification_hypothesis}</span>,
    },
    {
      key: "status",
      label: "Validation",
      sortValue: (r) => r.validation_status,
      render: (r) => <ValidationStatusPill status={r.validation_status} />,
    },
  ];

  if (!projectId) {
    return (
      <TerraShell>
        <EmptyState
          icon={<ScanSearch className="h-8 w-8" />}
          title="No Survey Active"
          description="Load a Demo Project or run Fusion first."
        />
      </TerraShell>
    );
  }

  return (
    <TerraShell>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="font-serif text-xl font-semibold text-[#E6F2F5]">
              06 · Anomaly Registry
            </h1>
            <p className="text-[12.5px] text-[#8EB4C2]">
              Auditable indicator catalogue. Every entry is a probabilistic subsurface indicator requiring field validation.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/api/v1/anomalies/export?project_id=${projectId}&format=geojson`}
              className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#244A5E] bg-[#112430] px-3 py-1.5 font-mono text-[11px] text-[#5EC4D4] hover:border-[#5EC4D4]"
            >
              <Download className="h-3.5 w-3.5" />
              Export GeoJSON
            </a>
            <a
              href={`/api/v1/anomalies/export?project_id=${projectId}&format=csv`}
              className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#244A5E] bg-[#112430] px-3 py-1.5 font-mono text-[11px] text-[#E6F2F5] hover:border-[#5EC4D4]"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </a>
          </div>
        </div>

        {/* Filter + Bulk Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-[#244A5E]/60 bg-[#112430] p-2.5">
          <div className="flex flex-wrap items-center gap-3">
            <label className="font-mono text-[11px] text-[#8EB4C2]">
              Status{" "}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="ml-1 rounded-[4px] border border-[#244A5E] bg-[#0B1A24] px-2 py-1 text-[#E6F2F5]"
              >
                <option value="all">All</option>
                <option value="unreviewed">Unreviewed</option>
                <option value="needs_field_check">Field Check Required</option>
                <option value="confirmed">Field Confirmed</option>
                <option value="false_positive">False Positive</option>
              </select>
            </label>
            <label className="flex items-center gap-2 font-mono text-[11px] text-[#8EB4C2]">
              Min Confidence ({minConf.toFixed(2)})
              <input
                type="range"
                min={0}
                max={0.9}
                step={0.05}
                value={minConf}
                onChange={(e) => setMinConf(Number(e.target.value))}
                className="accent-[#5EC4D4]"
              />
            </label>
          </div>

          {selectedIds.size > 0 && (
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] text-[#5EC4D4]">
                {selectedIds.size} selected:
              </span>
              <button
                type="button"
                onClick={() => bulkMutation.mutate("needs_field_check")}
                className="rounded-[4px] border border-[#67D4E8] bg-[#1A6E82] px-2 py-1 font-mono text-[10px] text-[#E6F2F5]"
              >
                Flag Field Check
              </button>
              <button
                type="button"
                onClick={() => bulkMutation.mutate("confirmed")}
                className="rounded-[4px] border border-[#8EB4C2] bg-[#0B1A24] px-2 py-1 font-mono text-[10px] text-[#8EB4C2]"
              >
                Confirm
              </button>
            </div>
          )}
        </div>

        {anomaliesQuery.isLoading ? (
          <SkeletonLoader rows={5} />
        ) : (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <div className="xl:col-span-2">
              <DataTable
                rows={filtered}
                columns={columns}
                selectedIds={selectedIds}
                onToggleSelect={(id) =>
                  setSelectedIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  })
                }
                onRowClick={(row) => setFocusedId(row.id)}
              />
            </div>

            <div>
              {focusedAnomaly ? (
                <AnomalyCard
                  key={focusedAnomaly.id}
                  anomaly={focusedAnomaly}
                  onUpdateStatus={(id, status, notes) =>
                    updateMutation.mutate({ id, status, notes })
                  }
                />
              ) : (
                <EmptyState
                  title="No Anomaly Selected"
                  description="Select a row in the table to inspect provenance, modality contributions, and record field validation notes."
                />
              )}
            </div>
          </div>
        )}
      </div>
    </TerraShell>
  );
}
