"use client";

import React, { useEffect, useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Box,
  Compass,
  Database,
  FileText,
  Layers,
  Radar,
  ScanSearch,
  Settings,
  Sparkles,
} from "lucide-react";
import type { JobRecord, Project } from "@terra/types";
import {
  AppShell,
  CommandPalette,
  JobProgress,
  SidebarNav,
  Toast,
  TopBar,
  type NavItem,
} from "@terra/ui";
import { apiFetch, subscribeJobEvents } from "@/lib/api";
import { useTerraStore } from "@/lib/store";

const NAV_ITEMS: NavItem[] = [
  { id: "overview", code: "01", label: "Intelligence Overview", href: "/", icon: <Activity className="h-4 w-4" /> },
  { id: "explorer", code: "02", label: "Earth Explorer", href: "/explorer", icon: <Compass className="h-4 w-4" /> },
  { id: "hsi", code: "03", label: "HSI Laboratory", href: "/hsi", icon: <Sparkles className="h-4 w-4" /> },
  { id: "gpr", code: "04", label: "GPR Laboratory", href: "/gpr", icon: <Radar className="h-4 w-4" /> },
  { id: "fusion", code: "05", label: "Fusion Engine", href: "/fusion", icon: <Layers className="h-4 w-4" /> },
  { id: "anomalies", code: "06", label: "Anomaly Registry", href: "/anomalies", icon: <ScanSearch className="h-4 w-4" /> },
  { id: "subsurface3d", code: "07", label: "3D Subsurface View", href: "/subsurface-3d", icon: <Box className="h-4 w-4" /> },
  { id: "reports", code: "08", label: "Intelligence Reports", href: "/reports", icon: <FileText className="h-4 w-4" /> },
  { id: "datasets", code: "09", label: "Dataset Management", href: "/datasets", icon: <Database className="h-4 w-4" /> },
  { id: "config", code: "10", label: "System Configuration", href: "/config", icon: <Settings className="h-4 w-4" /> },
];

export function TerraShell({
  inspector,
  children,
}: {
  inspector?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const qc = useQueryClient();

  const {
    activeProjectId,
    setActiveProjectId,
    sidebarCollapsed,
    toggleSidebar,
    preferredCrs,
    commandPaletteOpen,
    setCommandPaletteOpen,
    activeJobId,
    setActiveJobId,
    toast,
    clearToast,
    pushToast,
  } = useTerraStore();

  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: () => apiFetch<Project[]>("/projects"),
  });

  const meQuery = useQuery({
    queryKey: ["auth-me"],
    queryFn: () => apiFetch<{ role: string; email: string }>("/auth/me"),
  });

  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data]);
  const activeProject = useMemo(() => {
    if (!projects.length) return null;
    return projects.find((p) => p.id === activeProjectId) ?? projects[0]!;
  }, [projects, activeProjectId]);

  useEffect(() => {
    if (activeProject && activeProject.id !== activeProjectId) {
      setActiveProjectId(activeProject.id);
    }
  }, [activeProject, activeProjectId, setActiveProjectId]);

  const activeNavId = useMemo(() => {
    const match = NAV_ITEMS.find((item) =>
      item.href === "/" ? pathname === "/" : pathname.startsWith(item.href)
    );
    return match?.id ?? "overview";
  }, [pathname]);

  // Global Cmd+K shortcut
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  // Active SSE job subscription
  const activeJobQuery = useQuery({
    queryKey: ["job", activeJobId],
    queryFn: () => apiFetch<JobRecord>(`/jobs/${activeJobId}`),
    enabled: Boolean(activeJobId),
  });

  useEffect(() => {
    if (!activeJobId) return;
    const unsub = subscribeJobEvents(activeJobId, (ev) => {
      qc.setQueryData(["job", activeJobId], (prev: JobRecord | undefined) => ({
        ...(prev || {
          id: ev.id,
          project_id: activeProject?.id || "",
          job_type: "pipeline",
          created_at: new Date().toISOString(),
        }),
        ...ev,
      }));
      if (ev.status === "succeeded") {
        pushToast(`Job complete: ${ev.stage_name}`, "success");
        qc.invalidateQueries({ queryKey: ["projects"] });
        qc.invalidateQueries({ queryKey: ["overview"] });
        qc.invalidateQueries({ queryKey: ["datasets"] });
        qc.invalidateQueries({ queryKey: ["anomalies"] });
        qc.invalidateQueries({ queryKey: ["fusion-runs"] });
      } else if (ev.status === "failed") {
        pushToast(`Job failed: ${ev.error_message || ev.stage_name}`, "warning");
      }
    });
    return unsub;
  }, [activeJobId, activeProject?.id, pushToast, qc]);

  const commands = useMemo(
    () =>
      NAV_ITEMS.map((item) => ({
        id: item.id,
        category: "Module",
        label: `${item.code} · ${item.label}`,
        onSelect: () => router.push(item.href),
      })),
    [router]
  );

  const bottomDock =
    activeJobQuery.data &&
    ["queued", "running"].includes(activeJobQuery.data.status) ? (
      <div className="px-4 py-2">
        <JobProgress
          job={activeJobQuery.data}
          onCancel={async (jid) => {
            await apiFetch(`/jobs/${jid}/cancel`, { method: "POST" });
            setActiveJobId(null);
          }}
        />
      </div>
    ) : undefined;

  return (
    <>
      <AppShell
        sidebar={
          <SidebarNav
            items={NAV_ITEMS}
            activeId={activeNavId}
            collapsed={sidebarCollapsed}
            onToggleCollapse={toggleSidebar}
            onNavigate={(href) => router.push(href)}
          />
        }
        topBar={
          <TopBar
            projectName={activeProject?.name ?? "No Active Survey"}
            crs={activeProject?.crs ?? preferredCrs}
            isDemo={activeProject?.is_demo ?? false}
            demoSeed={activeProject?.demo_seed}
            userRole={meQuery.data?.role}
            onOpenCommandPalette={() => setCommandPaletteOpen(true)}
            actions={
              projects.length > 1 ? (
                <select
                  aria-label="Select active survey project"
                  value={activeProject?.id ?? ""}
                  onChange={(e) => setActiveProjectId(e.target.value)}
                  className="rounded-[4px] border border-[#244A5E] bg-[#0B1A24] px-2 py-1 font-mono text-[11px] text-[#E6F2F5]"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              ) : null
            }
          />
        }
        inspector={inspector}
        bottomDock={bottomDock}
      >
        {children}
      </AppShell>

      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        commands={commands}
      />

      {toast && (
        <Toast message={toast.message} tone={toast.tone} onDismiss={clearToast} />
      )}
    </>
  );
}
