"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileText } from "lucide-react";
import type { AnomalyRecord, Project, ReportRecord } from "@terra/types";
import { EmptyState, ProvenanceBadge, SkeletonLoader } from "@terra/ui";
import { TerraShell } from "@/components/TerraShell";
import { apiFetch } from "@/lib/api";
import { useTerraStore } from "@/lib/store";

export default function IntelligenceReportsPage() {
  const qc = useQueryClient();
  const { activeProjectId, pushToast } = useTerraStore();

  const [title, setTitle] = useState("Subsurface Anomaly Intelligence Brief");
  const [summaryNotes, setSummaryNotes] = useState(
    "Joint HSI + 400 MHz GPR subsurface screening completed. High-confidence anomaly indicators flagged for field verification prior to ground disturbance."
  );
  const [selectedAnomalyIds, setSelectedAnomalyIds] = useState<Set<string>>(new Set());

  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: () => apiFetch<Project[]>("/projects"),
  });
  const projectId = activeProjectId ?? projectsQuery.data?.[0]?.id ?? null;
  const project = projectsQuery.data?.find((p) => p.id === projectId);

  const anomaliesQuery = useQuery({
    queryKey: ["anomalies", projectId],
    queryFn: () => apiFetch<AnomalyRecord[]>(`/anomalies?project_id=${projectId}`),
    enabled: Boolean(projectId),
  });

  const reportsQuery = useQuery({
    queryKey: ["reports", projectId],
    queryFn: () => apiFetch<ReportRecord[]>(`/reports?project_id=${projectId}`),
    enabled: Boolean(projectId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<ReportRecord>("/reports", {
        method: "POST",
        body: JSON.stringify({
          project_id: projectId,
          title,
          anomaly_ids: Array.from(selectedAnomalyIds),
          summary_notes: summaryNotes,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["reports"] });
      pushToast("Immutable intelligence report snapshot created", "success");
    },
    onError: (err) => pushToast((err as Error).message, "warning"),
  });

  if (!projectId) {
    return (
      <TerraShell>
        <EmptyState
          icon={<FileText className="h-8 w-8" />}
          title="No Project Selected"
          description="Load a Demo Project or create a survey first."
        />
      </TerraShell>
    );
  }

  const anomalies = anomaliesQuery.data ?? [];
  const includedAnomalies =
    selectedAnomalyIds.size > 0
      ? anomalies.filter((a) => selectedAnomalyIds.has(a.id))
      : anomalies;
  const isSynthetic = Boolean(project?.is_demo) || includedAnomalies.some((a) => a.origin === "synthetic");

  return (
    <TerraShell>
      <div className="space-y-4">
        <div>
          <h1 className="font-serif text-xl font-semibold text-[#E6F2F5]">
            08 · Intelligence Reports
          </h1>
          <p className="text-[12.5px] text-[#8EB4C2]">
            Signed immutable report snapshots with PDF &amp; GeoJSON exports. Synthetic datasets carry mandatory watermarks.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {/* Builder */}
          <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-4 space-y-3">
            <h2 className="font-serif text-base font-medium text-[#E6F2F5]">Report Builder</h2>
            <label className="block font-mono text-[10.5px] text-[#8EB4C2]">
              Report Title
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1 w-full rounded-[4px] border border-[#244A5E] bg-[#0B1A24] px-2.5 py-1.5 text-[12.5px] text-[#E6F2F5]"
              />
            </label>
            <label className="block font-mono text-[10.5px] text-[#8EB4C2]">
              Analyst Executive Summary
              <textarea
                rows={3}
                value={summaryNotes}
                onChange={(e) => setSummaryNotes(e.target.value)}
                className="mt-1 w-full rounded-[4px] border border-[#244A5E] bg-[#0B1A24] p-2.5 text-[12.5px] text-[#E6F2F5]"
              />
            </label>
            <div>
              <div className="font-mono text-[10.5px] text-[#8EB4C2] mb-1.5">
                Include Anomalies ({selectedAnomalyIds.size === 0 ? `All ${anomalies.length}` : selectedAnomalyIds.size})
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1 rounded-[4px] border border-[#244A5E]/60 bg-[#0B1A24] p-2">
                {anomalies.map((a) => (
                  <label key={a.id} className="flex items-center justify-between gap-2 text-[11.5px]">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedAnomalyIds.has(a.id)}
                        onChange={() =>
                          setSelectedAnomalyIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(a.id)) next.delete(a.id);
                            else next.add(a.id);
                            return next;
                          })
                        }
                        className="accent-[#5EC4D4]"
                      />
                      <span className="font-mono text-[#E6F2F5]">{a.anomaly_code}</span>
                    </span>
                    <span className="font-mono text-[10.5px] text-[#5EC4D4] tabular-nums">
                      conf {a.fusion_confidence.toFixed(2)}
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <button
              type="button"
              disabled={createMutation.isPending}
              onClick={() => createMutation.mutate()}
              className="w-full rounded-[4px] border border-[#5EC4D4] bg-[#1A6E82] py-2 font-mono text-[12px] font-medium text-[#E6F2F5] hover:bg-[#38B2CE]"
            >
              {createMutation.isPending ? "Generating Signed PDF & GeoJSON…" : "Generate Versioned Report"}
            </button>
          </div>

          {/* Warm Ivory Live Preview */}
          <div className="rounded-[4px] border border-[#244A5E] bg-[#E6F2F5] p-5 text-[#0B1A24] space-y-3">
            {isSynthetic && (
              <div className="rounded-[4px] bg-[#1A6E82] px-3 py-1.5 text-center font-mono text-[10.5px] font-bold tracking-wide text-[#E6F2F5]">
                SYNTHETIC DATA — DEMONSTRATION ONLY (WATERMARK ENFORCED ON EXPORT)
              </div>
            )}
            <div className="border-b border-[#244A5E]/40 pb-2">
              <div className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#244A5E]">
                Terra Intelligence // Live Document Preview
              </div>
              <h3 className="font-serif text-lg font-bold text-[#0B1A24]">{title}</h3>
              <div className="font-mono text-[10.5px] text-[#244A5E]">
                Site: {project?.name} · Indicators: {includedAnomalies.length}
              </div>
            </div>
            <p className="text-[12px] leading-relaxed text-[#112430]">{summaryNotes}</p>
            <div className="rounded-[4px] border border-[#244A5E]/30 bg-white/70 p-2.5 text-[11px] text-[#244A5E]">
              <strong>Scientific Notice:</strong> Outputs are probabilistic surface/subsurface anomaly indicators requiring field verification.
            </div>
            <div className="space-y-1">
              {includedAnomalies.slice(0, 5).map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between border-b border-[#244A5E]/20 py-1 font-mono text-[10.5px]"
                >
                  <span className="font-semibold">{a.anomaly_code}</span>
                  <span>
                    {a.depth_min_m.toFixed(2)}–{a.depth_max_m.toFixed(2)} m · conf{" "}
                    {a.fusion_confidence.toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Versioned History */}
        <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-4">
          <h3 className="mb-3 font-serif text-base font-medium text-[#E6F2F5]">
            Immutable Report History
          </h3>
          {reportsQuery.isLoading ? (
            <SkeletonLoader rows={3} />
          ) : (reportsQuery.data ?? []).length === 0 ? (
            <div className="text-[12px] text-[#8EB4C2]">No report snapshots generated yet.</div>
          ) : (
            <div className="space-y-2">
              {reportsQuery.data!.map((rep) => (
                <div
                  key={rep.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-[#244A5E]/60 bg-[#0B1A24] p-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold text-[#5EC4D4]">
                        v{rep.version}
                      </span>
                      <span className="font-serif text-[14px] text-[#E6F2F5]">{rep.title}</span>
                      {rep.contains_synthetic && <ProvenanceBadge origin="synthetic" compact />}
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-[#8EB4C2] tabular-nums">
                      SHA256: {rep.snapshot_hash.slice(0, 18)}… · {rep.anomaly_count} anomalies ·{" "}
                      {new Date(rep.created_at).toLocaleString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={`/api/v1/reports/${rep.id}/pdf`}
                      className="inline-flex items-center gap-1 rounded-[4px] border border-[#5EC4D4] bg-[#1A6E82] px-2.5 py-1 font-mono text-[10.5px] text-[#E6F2F5]"
                    >
                      <Download className="h-3 w-3" />
                      PDF
                    </a>
                    <a
                      href={`/api/v1/reports/${rep.id}/geojson`}
                      className="inline-flex items-center gap-1 rounded-[4px] border border-[#244A5E] bg-[#112430] px-2.5 py-1 font-mono text-[10.5px] text-[#5EC4D4]"
                    >
                      <Download className="h-3 w-3" />
                      GeoJSON
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </TerraShell>
  );
}
