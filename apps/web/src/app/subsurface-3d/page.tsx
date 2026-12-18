"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { useQuery } from "@tanstack/react-query";
import { Box } from "lucide-react";
import type { DataOrigin, Project } from "@terra/types";
import {
  ColorScaleLegend,
  EmptyState,
  ProvenanceBadge,
  SkeletonLoader,
  sampleScaleRgb,
} from "@terra/ui";
import { TerraShell } from "@/components/TerraShell";
import { apiFetch } from "@/lib/api";
import { useTerraStore } from "@/lib/store";

interface Subsurface3DPayload {
  run_id: string;
  origin: DataOrigin;
  width_m: number;
  height_m: number;
  rows: number;
  cols: number;
  dem_m: number[][];
  probability_map: number[][];
  anomalies: {
    id: string;
    anomaly_code: string;
    origin: DataOrigin;
    local_x_m: number;
    local_y_m: number;
    area_m2: number;
    depth_min_m: number;
    depth_max_m: number;
    fusion_confidence: number;
    classification_hypothesis: string;
  }[];
}

export default function Subsurface3DPage() {
  const { activeProjectId } = useTerraStore();
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [surfaceOpacity, setSurfaceOpacity] = useState(0.72);
  const [depthExaggeration, setDepthExaggeration] = useState(4.0);
  const [cameraPreset, setCameraPreset] = useState<"iso" | "side" | "top">("iso");
  const [selectedAnomalyId, setSelectedAnomalyId] = useState<string | null>(null);

  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: () => apiFetch<Project[]>("/projects"),
  });
  const projectId = activeProjectId ?? projectsQuery.data?.[0]?.id ?? null;

  const runsQuery = useQuery({
    queryKey: ["fusion-runs", projectId],
    queryFn: () => apiFetch<{ id: string }[]>(`/fusion/runs?project_id=${projectId}`),
    enabled: Boolean(projectId),
  });
  const runId = runsQuery.data?.[0]?.id ?? null;

  const sceneQuery = useQuery({
    queryKey: ["subsurface-3d", runId],
    queryFn: () => apiFetch<Subsurface3DPayload>(`/fusion/runs/${runId}/subsurface-3d`),
    enabled: Boolean(runId),
  });

  const sceneData = sceneQuery.data;

  useEffect(() => {
    const container = mountRef.current;
    if (!container || !sceneData) return;

    const width = container.clientWidth || 720;
    const height = container.clientHeight || 480;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#08131A");

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 400);
    if (cameraPreset === "top") {
      camera.position.set(0, 62, 0.1);
    } else if (cameraPreset === "side") {
      camera.position.set(0, 4, 58);
    } else {
      camera.position.set(42, 30, 42);
    }
    camera.lookAt(0, -3, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    // Lighting
    scene.add(new THREE.AmbientLight("#E6F2F5", 0.7));
    const dirLight = new THREE.DirectionalLight("#5EC4D4", 0.9);
    dirLight.position.set(25, 45, 25);
    scene.add(dirLight);

    // Reference subsurface bounding cage
    const cageGeo = new THREE.BoxGeometry(sceneData.width_m, 3.0 * depthExaggeration, sceneData.height_m);
    const cageEdges = new THREE.EdgesGeometry(cageGeo);
    const cageLine = new THREE.LineSegments(
      cageEdges,
      new THREE.LineBasicMaterial({ color: "#244A5E", transparent: true, opacity: 0.7 })
    );
    cageLine.position.set(0, -1.5 * depthExaggeration, 0);
    scene.add(cageLine);

    // Surface DEM mesh colored by Fusion Probability
    const rows = sceneData.rows;
    const cols = sceneData.cols;
    const planeGeo = new THREE.PlaneGeometry(
      sceneData.width_m,
      sceneData.height_m,
      cols - 1,
      rows - 1
    );
    planeGeo.rotateX(-Math.PI / 2);

    const posAttr = planeGeo.attributes.position as THREE.BufferAttribute;
    const colorsArr = new Float32Array(posAttr.count * 3);
    const demFlat = sceneData.dem_m.flat();
    const minDem = demFlat.length ? Math.min(...demFlat) : 100;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const vertIdx = r * cols + c;
        const elev = (sceneData.dem_m[rows - 1 - r]?.[c] ?? minDem) - minDem;
        posAttr.setY(vertIdx, elev * 1.4);
        const prob = sceneData.probability_map[rows - 1 - r]?.[c] ?? 0;
        const [red, grn, blu] = sampleScaleRgb("anomaly_probability", prob);
        colorsArr[vertIdx * 3] = red / 255;
        colorsArr[vertIdx * 3 + 1] = grn / 255;
        colorsArr[vertIdx * 3 + 2] = blu / 255;
      }
    }
    planeGeo.setAttribute("color", new THREE.BufferAttribute(colorsArr, 3));
    planeGeo.computeVertexNormals();

    const surfaceMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      transparent: true,
      opacity: surfaceOpacity,
      side: THREE.DoubleSide,
      roughness: 0.85,
    });
    scene.add(new THREE.Mesh(planeGeo, surfaceMat));

    // Depth grid slice at -1.5 m
    const depthGrid = new THREE.GridHelper(sceneData.width_m, 12, "#8EB4C2", "#244A5E");
    depthGrid.position.y = -1.5 * depthExaggeration;
    scene.add(depthGrid);

    // 3D Subsurface Anomaly Ellipsoids
    for (const a of sceneData.anomalies) {
      const midDepth = 0.5 * (a.depth_min_m + a.depth_max_m);
      const radiusXZ = Math.max(1.2, Math.sqrt(a.area_m2 / Math.PI));
      const radiusY = Math.max(0.35, 0.5 * (a.depth_max_m - a.depth_min_m)) * depthExaggeration;
      const sphereGeo = new THREE.SphereGeometry(1, 20, 16);
      sphereGeo.scale(radiusXZ, radiusY, radiusXZ);

      const isSelected = a.id === selectedAnomalyId;
      const mat = new THREE.MeshStandardMaterial({
        color: isSelected ? "#E6F2F5" : a.fusion_confidence >= 0.7 ? "#67D4E8" : "#5EC4D4",
        transparent: true,
        opacity: isSelected ? 0.92 : 0.72,
        wireframe: false,
      });
      const mesh = new THREE.Mesh(sphereGeo, mat);
      const xWorld = a.local_x_m - sceneData.width_m / 2;
      const zWorld = -(a.local_y_m - sceneData.height_m / 2);
      const yWorld = -midDepth * depthExaggeration;
      mesh.position.set(xWorld, yWorld, zWorld);
      scene.add(mesh);

      // Dashed-look wireframe envelope
      const wire = new THREE.LineSegments(
        new THREE.EdgesGeometry(sphereGeo),
        new THREE.LineBasicMaterial({ color: "#E6F2F5", transparent: true, opacity: 0.55 })
      );
      wire.position.copy(mesh.position);
      scene.add(wire);
    }

    // Simple pointer drag orbit
    let dragging = false;
    let prevX = 0;
    let prevY = 0;
    let theta = Math.atan2(camera.position.z, camera.position.x);
    let phi = Math.acos(Math.min(1, Math.max(-1, camera.position.y / Math.max(camera.position.length(), 1))));
    let dist = camera.position.length();

    const renderScene = () => renderer.render(scene, camera);
    renderScene();

    const onDown = (e: PointerEvent) => {
      dragging = true;
      prevX = e.clientX;
      prevY = e.clientY;
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - prevX;
      const dy = e.clientY - prevY;
      prevX = e.clientX;
      prevY = e.clientY;
      theta += dx * 0.008;
      phi = Math.max(0.15, Math.min(Math.PI * 0.48, phi - dy * 0.008));
      camera.position.set(
        dist * Math.sin(phi) * Math.cos(theta),
        dist * Math.cos(phi),
        dist * Math.sin(phi) * Math.sin(theta)
      );
      camera.lookAt(0, -1.2 * depthExaggeration, 0);
      renderScene();
    };
    const onUp = () => {
      dragging = false;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      dist = Math.max(18, Math.min(110, dist + e.deltaY * 0.04));
      camera.position.set(
        dist * Math.sin(phi) * Math.cos(theta),
        dist * Math.cos(phi),
        dist * Math.sin(phi) * Math.sin(theta)
      );
      camera.lookAt(0, -1.2 * depthExaggeration, 0);
      renderScene();
    };

    const dom = renderer.domElement;
    dom.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    dom.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      dom.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      dom.removeEventListener("wheel", onWheel);
      renderer.dispose();
    };
  }, [sceneData, surfaceOpacity, depthExaggeration, cameraPreset, selectedAnomalyId]);

  if (!runId) {
    return (
      <TerraShell>
        <EmptyState
          icon={<Box className="h-8 w-8" />}
          title="No 3D Fusion Volume Ready"
          description="Execute a Fusion run or load the Demo Project to render the 3D surface and subsurface voxel view."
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
              07 · 3D Subsurface View
            </h1>
            <p className="text-[12.5px] text-[#8EB4C2]">
              Interactive Three.js terrain + subsurface anomaly indicator volumes (drag to orbit, scroll to zoom).
            </p>
          </div>
          {sceneData && <ProvenanceBadge origin={sceneData.origin} />}
        </div>

        <div className="flex flex-wrap items-center gap-4 rounded-[4px] border border-[#244A5E]/60 bg-[#112430] p-3">
          <div className="flex gap-1">
            {(
              [
                ["iso", "Isometric"],
                ["side", "Cross-Section"],
                ["top", "Plan View"],
              ] as const
            ).map(([p, lbl]) => (
              <button
                key={p}
                type="button"
                onClick={() => setCameraPreset(p)}
                className={`rounded-[4px] border px-2.5 py-1 font-mono text-[10.5px] ${
                  cameraPreset === p
                    ? "border-[#5EC4D4] bg-[#0B1A24] text-[#E6F2F5]"
                    : "border-[#244A5E] text-[#8EB4C2]"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <label className="flex items-center gap-2 font-mono text-[11px] text-[#8EB4C2]">
            Surface Opacity ({Math.round(surfaceOpacity * 100)}%)
            <input
              type="range"
              min={0.15}
              max={1}
              step={0.05}
              value={surfaceOpacity}
              onChange={(e) => setSurfaceOpacity(Number(e.target.value))}
              className="accent-[#5EC4D4]"
            />
          </label>

          <label className="flex items-center gap-2 font-mono text-[11px] text-[#8EB4C2]">
            Vertical Depth Scale ({depthExaggeration.toFixed(1)}×)
            <input
              type="range"
              min={1}
              max={8}
              step={0.5}
              value={depthExaggeration}
              onChange={(e) => setDepthExaggeration(Number(e.target.value))}
              className="accent-[#5EC4D4]"
            />
          </label>
        </div>

        {sceneQuery.isLoading || !sceneData ? (
          <SkeletonLoader rows={6} />
        ) : (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-4">
            <div className="xl:col-span-3">
              <div
                ref={mountRef}
                className="h-[520px] w-full cursor-grab rounded-[4px] border border-[#244A5E] bg-[#08131A]"
                aria-label="Interactive 3D Subsurface Canvas"
              />
            </div>

            <div className="space-y-3">
              <ColorScaleLegend scaleId="anomaly_probability" />
              <div className="rounded-[4px] border border-[#244A5E]/65 bg-[#112430] p-3 space-y-2">
                <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8EB4C2]">
                  Subsurface Volumes ({sceneData.anomalies.length})
                </div>
                {sceneData.anomalies.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() =>
                      setSelectedAnomalyId((cur) => (cur === a.id ? null : a.id))
                    }
                    className={`w-full rounded-[4px] border p-2 text-left transition-colors ${
                      selectedAnomalyId === a.id
                        ? "border-[#E6F2F5] bg-[#0B1A24]"
                        : "border-[#244A5E]/60 bg-[#0B1A24]/50 hover:border-[#5EC4D4]"
                    }`}
                  >
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="font-semibold text-[#E6F2F5]">{a.anomaly_code}</span>
                      <span className="text-[#67D4E8]">{a.fusion_confidence.toFixed(2)}</span>
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-[#8EB4C2] tabular-nums">
                      Z: {a.depth_min_m.toFixed(2)}–{a.depth_max_m.toFixed(2)} m · X:{a.local_x_m.toFixed(1)}m Y:{a.local_y_m.toFixed(1)}m
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </TerraShell>
  );
}
