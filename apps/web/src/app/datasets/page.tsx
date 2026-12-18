"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Database, GitBranch } from "lucide-react";
import type {
  Dataset,
  FileValidationReport as ValidationReportType,
  Project,
} from "@terra/types";
import {
  EmptyState,
  FileValidationReport,
  ProvenanceBadge,
  SkeletonLoader,
  Tabs,
  UploadDropzone,
} from "@terra/ui";
import { TerraShell } from "@/components/TerraShell";
import { apiFetch } from "@/lib/api";
import { useTerraStore } from "@/lib/store";

export default function DatasetManagementPage() {
  const qc = useQueryClient();
  const { activeProjectId, pushToast } = useTerraStore();

  const [tab, setTab] = useState("ready");
  const [datasetName, setDatasetName] = useState("");
  const [crs, setCrs] = useState("EPSG:4326");
  const [marking, setMarking] = useState("UNCLASSIFIED");
  const [lastReport, setLastReport] = useState<ValidationReportType | null>(null);
  const [selectedLineageId, setSelectedLineageId] = useState<string | null>(null);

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

  const lineageQuery = useQuery({
    queryKey: ["lineage", selectedLineageId],
    queryFn: () =>
      apiFetch<{
        dataset_id: string;
        name: string;
        origin: string;
        version: number;
        provenance: Record<string, unknown>;
      }>(`/datasets/${selectedLineageId}/lineage`),
    enabled: Boolean(selectedLineageId),
  });

  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append("project_id", projectId!);
      form.append("name", datasetName.trim() || file.name);
      form.append("crs", crs);
      form.append("handling_marking", marking);
      form.append("file", file);
      const token = window.localStorage.getItem("terra_access_token");
      const headers: Record<string, string> = {};
      if (token) headers["Authorization"] = `Bearer ${token}`;
      const res = await fetch("/api/v1/datasets/upload", {
        method: "POST",
        headers,
        body: form,
      });
      if (!res.ok) throw new Error(await res.text());
      return (await res.json()) as {
        dataset: Dataset;
        validation_report: ValidationReportType;
      };
    },
    onSuccess: (data) => {
      setLastReport(data.validation_report);
      qc.invalidateQueries({ queryKey: ["datasets"] });
      qc.invalidateQueries({ queryKey: ["overview"] });
      pushToast(
        data.validation_report.quarantined
          ? "Upload quarantined — validation errors detected"
          : "Dataset validated & ingested",
        data.validation_report.quarantined ? "warning" : "success"
      );
    },
    onError: (err) => pushToast((err as Error).message, "warning"),
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/datasets/${id}/archive`, { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["datasets"] });
      pushToast("Dataset archived & logged to audit trail", "info");
    },
  });

  if (!projectId) {
    return (
      <TerraShell>
        <EmptyState
          icon={<Database className="h-8 w-8" />}
          title="No Active Project"
          description="Load a Demo Project or create a project on Intelligence Overview before uploading sensor datasets."
        />
      </TerraShell>
    );
  }

  const allDatasets = datasetsQuery.data ?? [];
  const filtered = allDatasets.filter((d) => d.status === tab);

  return (
    <TerraShell>
      <div className="space-y-4">
        <div>
          <h1 className="font-serif text-xl font-semibold text-[#E6F2F5]">
            09 · Dataset Management &amp; Quarantine
          </h1>
          <p className="text-[12.5px] text-[#8EB4C2]">
            Safe sensor ingestion (allow_pickle=False), CRS/unit validation, quarantine isolation, versioning, and provenance lineage.
          </p>
        </div>

        {/* Upload Panel */}
        <div className="grid grid-cols-1 gap-4 rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-4 lg:grid-cols-2">
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <label className="font-mono text-[10px] text-[#8EB4C2]">
                Dataset Label
                <input
                  value={datasetName}
                  onChange={(e) => setDatasetName(e.target.value)}
                  placeholder="Optional label"
                  className="mt-1 w-full rounded-[4px] border border-[#244A5E] bg-[#0B1A24] px-2 py-1 text-[11.5px] text-[#E6F2F5]"
                />
              </label>
              <label className="font-mono text-[10px] text-[#8EB4C2]">
                Native CRS
                <input
                  value={crs}
                  onChange={(e) => setCrs(e.target.value)}
                  className="mt-1 w-full rounded-[4px] border border-[#244A5E] bg-[#0B1A24] px-2 py-1 text-[11.5px] text-[#E6F2F5]"
                />
              </label>
              <label className="font-mono text-[10px] text-[#8EB4C2]">
                Handling Marking
                <select
                  value={marking}
                  onChange={(e) => setMarking(e.target.value)}
                  className="mt-1 w-full rounded-[4px] border border-[#244A5E] bg-[#0B1A24] px-2 py-1 text-[11.5px] text-[#E6F2F5]"
                >
                  <option value="UNCLASSIFIED">UNCLASSIFIED</option>
                  <option value="RESTRICTED">RESTRICTED</option>
                </select>
              </label>
            </div>
            <UploadDropzone
              busy={uploadMutation.isPending}
              onSelectFile={(f) => uploadMutation.mutate(f)}
            />
          </div>

          <div className="space-y-2">
            <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8EB4C2]">
              Ingestion Validation Report
            </div>
            {lastReport ? (
              <FileValidationReport report={lastReport} />
            ) : (
              <div className="rounded-[4px] border border-[#244A5E]/50 bg-[#0B1A24] p-4 text-[12px] text-[#8EB4C2]">
                Upload a sensor file to inspect magic-byte verification, CRS validation, and automated QA checks. Invalid files are quarantined automatically.
              </div>
            )}
          </div>
        </div>

        <Tabs
          activeId={tab}
          onChange={setTab}
          tabs={[
            {
              id: "ready",
              label: "Ready Datasets",
              badge: allDatasets.filter((d) => d.status === "ready").length,
            },
            {
              id: "quarantined",
              label: "Quarantined",
              badge: allDatasets.filter((d) => d.status === "quarantined").length,
            },
            {
              id: "archived",
              label: "Archived",
              badge: allDatasets.filter((d) => d.status === "archived").length,
            },
          ]}
        />

        {datasetsQuery.isLoading ? (
          <SkeletonLoader rows={4} />
        ) : filtered.length === 0 ? (
          <EmptyState
            title={`No ${tab} datasets`}
            description="Datasets matching this lifecycle state will appear here."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="space-y-2 lg:col-span-2">
              {filtered.map((ds) => (
                <div
                  key={ds.id}
                  className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-serif text-[14.5px] font-medium text-[#E6F2F5]">
                        {ds.name}
                      </span>
                      <ProvenanceBadge origin={ds.origin} compact />
                      <span className="rounded-[4px] border border-[#244A5E] px-1.5 py-0.5 font-mono text-[9.5px] text-[#5EC4D4]">
                        v{ds.version} · {ds.handling_marking}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedLineageId(ds.id)}
                        className="inline-flex items-center gap-1 rounded-[4px] border border-[#244A5E] bg-[#0B1A24] px-2 py-1 font-mono text-[10px] text-[#5EC4D4] hover:border-[#5EC4D4]"
                      >
                        <GitBranch className="h-3 w-3" />
                        Lineage
                      </button>
                      {ds.status === "ready" && (
                        <button
                          type="button"
                          onClick={() => archiveMutation.mutate(ds.id)}
                          className="inline-flex items-center gap-1 rounded-[4px] border border-[#244A5E] px-2 py-1 font-mono text-[10px] text-[#8EB4C2] hover:text-[#E6F2F5]"
                        >
                          <Archive className="h-3 w-3" />
                          Archive
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="mt-1.5 font-mono text-[10.5px] text-[#8EB4C2] tabular-nums">
                    Modality: {ds.modality.toUpperCase()} · CRS: {ds.crs} · Size:{" "}
                    {(ds.size_bytes / 1024).toFixed(1)} KB · SHA256:{" "}
                    {ds.checksum_sha256.slice(0, 16)}…
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-3">
              <div className="mb-2 font-mono text-[10px] uppercase tracking-[0.12em] text-[#8EB4C2]">
                Provenance Lineage DAG
              </div>
              {lineageQuery.data ? (
                <pre className="max-h-80 overflow-auto rounded-[4px] bg-[#0B1A24] p-2.5 font-mono text-[10.5px] text-[#5EC4D4]">
                  {JSON.stringify(lineageQuery.data.provenance, null, 2)}
                </pre>
              ) : (
                <div className="text-[12px] text-[#8EB4C2]">
                  Click &ldquo;Lineage&rdquo; on any dataset to inspect its SHA-256 checksum, parameters, and synthetic/measured provenance record.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </TerraShell>
  );
}
