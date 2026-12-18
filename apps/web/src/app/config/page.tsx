"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import type { Project } from "@terra/types";
import { SkeletonLoader } from "@terra/ui";
import { TerraShell } from "@/components/TerraShell";
import { apiFetch } from "@/lib/api";
import { useTerraStore } from "@/lib/store";

interface SystemConfig {
  environment: string;
  storage_backend: string;
  storage_usage_bytes: number;
  max_upload_bytes: number;
  job_runner_mode: string;
  default_crs: string;
  default_dielectric: number;
  hsi_defaults: Record<string, unknown>;
  gpr_defaults: Record<string, unknown>;
  basemap_providers: { id: string; label: string; requires_network: boolean }[];
}

export default function SystemConfigurationPage() {
  const qc = useQueryClient();
  const {
    basemapMode,
    setBasemapMode,
    preferredCrs,
    setPreferredCrs,
    setActiveProjectId,
    setActiveJobId,
    pushToast,
  } = useTerraStore();

  const [demoSeedInput, setDemoSeedInput] = useState(42);

  const configQuery = useQuery({
    queryKey: ["system-config"],
    queryFn: () => apiFetch<SystemConfig>("/system/config"),
  });

  const usersQuery = useQuery({
    queryKey: ["system-users"],
    queryFn: () =>
      apiFetch<
        {
          id: string;
          email: string;
          full_name: string;
          role: string;
          clearance: string;
        }[]
      >("/system/users"),
  });

  const auditQuery = useQuery({
    queryKey: ["audit-logs"],
    queryFn: () =>
      apiFetch<
        {
          id: string;
          actor_email: string;
          actor_role: string;
          action: string;
          resource_type: string;
          resource_id: string;
          created_at: string;
        }[]
      >("/system/audit-logs"),
  });

  const demoMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ project: Project; job_id: string }>("/projects/demo", {
        method: "POST",
        body: JSON.stringify({
          project_name: `Synthetic Benchmark (Seed ${demoSeedInput})`,
          seed: demoSeedInput,
        }),
      }),
    onSuccess: (res) => {
      setActiveProjectId(res.project.id);
      setActiveJobId(res.job_id);
      qc.invalidateQueries({ queryKey: ["projects"] });
      pushToast(`Demo Mode site queued (seed=${demoSeedInput})`, "info");
    },
  });

  const switchDevUser = async (email: string) => {
    const pwMap: Record<string, string> = {
      "admin@terra.local": "terra-admin-dev",
      "scientist@terra.local": "terra-sci-dev",
      "analyst@terra.local": "terra-analyst-dev",
      "reviewer@terra.local": "terra-rev-dev",
    };
    try {
      const res = await apiFetch<{ access_token: string; user: { role: string } }>(
        "/auth/login",
        {
          method: "POST",
          body: JSON.stringify({ email, password: pwMap[email] ?? "" }),
        }
      );
      window.localStorage.setItem("terra_access_token", res.access_token);
      qc.invalidateQueries();
      pushToast(`Signed in as ${email} (${res.user.role})`, "success");
    } catch (err) {
      pushToast((err as Error).message, "warning");
    }
  };

  const cfg = configQuery.data;

  return (
    <TerraShell>
      <div className="space-y-4">
        <div>
          <h1 className="font-serif text-xl font-semibold text-[#E6F2F5]">
            10 · System Configuration &amp; Governance
          </h1>
          <p className="text-[12.5px] text-[#8EB4C2]">
            RBAC roles, CRS/processing defaults, basemap provider mode, Demo Mode generator, and append-only audit logs.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Preferences & Demo Mode */}
          <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-4 space-y-3">
            <h2 className="font-serif text-base font-medium text-[#E6F2F5]">
              Workstation Preferences &amp; Demo Mode
            </h2>
            <label className="block font-mono text-[11px] text-[#8EB4C2]">
              Basemap Tile Provider
              <select
                value={basemapMode}
                onChange={(e) =>
                  setBasemapMode(e.target.value as "offline-terrain" | "osm-topo")
                }
                className="mt-1 w-full rounded-[4px] border border-[#244A5E] bg-[#0B1A24] px-2.5 py-1.5 text-[#E6F2F5]"
              >
                <option value="offline-terrain">Offline Topographic Grid &amp; Contours</option>
                <option value="osm-topo">OpenStreetMap Terrain (Online)</option>
              </select>
            </label>

            <label className="block font-mono text-[11px] text-[#8EB4C2]">
              Display CRS Preference
              <select
                value={preferredCrs}
                onChange={(e) => setPreferredCrs(e.target.value)}
                className="mt-1 w-full rounded-[4px] border border-[#244A5E] bg-[#0B1A24] px-2.5 py-1.5 text-[#E6F2F5]"
              >
                <option value="EPSG:4326">EPSG:4326 (WGS84 Lat/Lon)</option>
                <option value="EPSG:32630">EPSG:32630 (WGS84 UTM Zone 30N)</option>
              </select>
            </label>

            <div className="border-t border-[#244A5E]/50 pt-3 flex flex-wrap items-end gap-2">
              <label className="font-mono text-[11px] text-[#8EB4C2]">
                Demo Generator Seed
                <input
                  type="number"
                  value={demoSeedInput}
                  onChange={(e) => setDemoSeedInput(Number(e.target.value))}
                  className="mt-1 block w-28 rounded-[4px] border border-[#244A5E] bg-[#0B1A24] px-2 py-1 text-[#E6F2F5]"
                />
              </label>
              <button
                type="button"
                disabled={demoMutation.isPending}
                onClick={() => demoMutation.mutate()}
                className="rounded-[4px] border border-[#5EC4D4] bg-[#1A6E82] px-3 py-1.5 font-mono text-[11px] text-[#E6F2F5] hover:bg-[#38B2CE]"
              >
                Launch Reproducible Demo Site
              </button>
            </div>
          </div>

          {/* Runtime Config */}
          <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-4 space-y-2">
            <h2 className="font-serif text-base font-medium text-[#E6F2F5]">
              Backend Runtime &amp; Processing Defaults
            </h2>
            {cfg ? (
              <div className="space-y-1.5 font-mono text-[11px] tabular-nums">
                <div className="flex justify-between">
                  <span className="text-[#8EB4C2]">Environment</span>
                  <span>{cfg.environment.toUpperCase()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8EB4C2]">Storage Backend</span>
                  <span>
                    {cfg.storage_backend.toUpperCase()} (
                    {(cfg.storage_usage_bytes / (1024 * 1024)).toFixed(2)} MB used)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8EB4C2]">Job Execution</span>
                  <span>{cfg.job_runner_mode.toUpperCase()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8EB4C2]">Default Soil Dielectric (εr)</span>
                  <span className="text-[#5EC4D4]">{cfg.default_dielectric}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8EB4C2]">Max Upload Limit</span>
                  <span>{Math.round(cfg.max_upload_bytes / (1024 * 1024))} MB</span>
                </div>
              </div>
            ) : (
              <SkeletonLoader rows={3} />
            )}
          </div>
        </div>

        {/* RBAC Users */}
        <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-4">
          <div className="mb-3 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#5EC4D4]" />
            <h2 className="font-serif text-base font-medium text-[#E6F2F5]">
              RBAC Roles &amp; Workstation Identities
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {(usersQuery.data ?? []).map((u) => (
              <div
                key={u.id}
                className="rounded-[4px] border border-[#244A5E]/60 bg-[#0B1A24] p-2.5 space-y-1.5"
              >
                <div className="font-serif text-[13px] font-medium text-[#E6F2F5]">
                  {u.full_name}
                </div>
                <div className="font-mono text-[10px] text-[#8EB4C2]">{u.email}</div>
                <div className="flex items-center justify-between pt-1">
                  <span className="font-mono text-[10px] text-[#5EC4D4]">
                    {u.role} · {u.clearance}
                  </span>
                  <button
                    type="button"
                    onClick={() => switchDevUser(u.email)}
                    className="rounded-[4px] border border-[#244A5E] px-2 py-0.5 font-mono text-[9.5px] text-[#E6F2F5] hover:border-[#5EC4D4]"
                  >
                    Switch Role
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Audit Log */}
        <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-4">
          <h2 className="mb-2 font-serif text-base font-medium text-[#E6F2F5]">
            Append-Only Security &amp; Analysis Audit Log
          </h2>
          {auditQuery.isError ? (
            <div className="font-mono text-[11px] text-[#67D4E8]">
              Audit log access requires Administrator or Reviewer role.
            </div>
          ) : (
            <div className="max-h-64 overflow-y-auto space-y-1 font-mono text-[10.5px]">
              {(auditQuery.data ?? []).map((l) => (
                <div
                  key={l.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] bg-[#0B1A24] px-2.5 py-1.5"
                >
                  <span>
                    <span className="text-[#5EC4D4]">{l.action}</span> · {l.resource_type}{" "}
                    ({l.resource_id.slice(0, 8)}) by <strong>{l.actor_email}</strong> [
                    {l.actor_role}]
                  </span>
                  <span className="text-[#8EB4C2] tabular-nums">
                    {new Date(l.created_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </TerraShell>
  );
}
