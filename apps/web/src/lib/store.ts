"use client";

import { create } from "zustand";

interface ToastItem {
  id: number;
  message: string;
  tone: "info" | "success" | "warning";
}

interface TerraStore {
  activeProjectId: string | null;
  sidebarCollapsed: boolean;
  basemapMode: "offline-terrain" | "osm-topo";
  preferredCrs: string;
  commandPaletteOpen: boolean;
  activeJobId: string | null;
  toast: ToastItem | null;
  setActiveProjectId: (id: string | null) => void;
  toggleSidebar: () => void;
  setBasemapMode: (m: "offline-terrain" | "osm-topo") => void;
  setPreferredCrs: (crs: string) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setActiveJobId: (jobId: string | null) => void;
  pushToast: (message: string, tone?: "info" | "success" | "warning") => void;
  clearToast: () => void;
}

export const useTerraStore = create<TerraStore>((set) => ({
  activeProjectId: null,
  sidebarCollapsed: false,
  basemapMode: "offline-terrain",
  preferredCrs: "EPSG:4326",
  commandPaletteOpen: false,
  activeJobId: null,
  toast: null,
  setActiveProjectId: (id) => set({ activeProjectId: id }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setBasemapMode: (m) => set({ basemapMode: m }),
  setPreferredCrs: (crs) => set({ preferredCrs: crs }),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setActiveJobId: (jobId) => set({ activeJobId: jobId }),
  pushToast: (message, tone = "info") =>
    set({ toast: { id: Date.now(), message, tone } }),
  clearToast: () => set({ toast: null }),
}));
