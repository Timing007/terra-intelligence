"use client";

import React, { useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";

export interface GeoMapProps {
  bbox?: { min_lon?: number; min_lat?: number; max_lon?: number; max_lat?: number };
  anomaliesGeojson?: {
    type: "FeatureCollection";
    features: Array<{
      type: "Feature";
      id?: string;
      geometry: Record<string, unknown>;
      properties: Record<string, unknown>;
    }>;
  };
  gprLines?: Array<{
    line_id: string;
    start_lonlat: [number, number];
    end_lonlat: [number, number];
  }>;
  basemapMode?: "offline-terrain" | "osm-topo";
  showGraticule?: boolean;
  focusCenter?: [number, number] | null;
  heightClass?: string;
  onSelectAnomaly?: (anomalyId: string) => void;
  onMapClickCoord?: (lon: number, lat: number) => void;
}

const EMPTY_FC: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

export function GeoMap({
  bbox,
  anomaliesGeojson,
  gprLines,
  basemapMode = "offline-terrain",
  showGraticule = true,
  focusCenter,
  heightClass = "h-[460px]",
  onSelectAnomaly,
  onMapClickCoord,
}: GeoMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const cursorTextRef = useRef<HTMLDivElement | null>(null);
  const mapLoadedRef = useRef(false);

  // Keep latest callbacks & data in refs so map instance is never torn down on re-renders
  const onSelectAnomalyRef = useRef(onSelectAnomaly);
  const onMapClickCoordRef = useRef(onMapClickCoord);
  onSelectAnomalyRef.current = onSelectAnomaly;
  onMapClickCoordRef.current = onMapClickCoord;

  const minLon = bbox?.min_lon;
  const minLat = bbox?.min_lat;
  const maxLon = bbox?.max_lon;
  const maxLat = bbox?.max_lat;

  const centerLon =
    minLon !== undefined && maxLon !== undefined ? (minLon + maxLon) / 2 : -1.82585;
  const centerLat =
    minLat !== undefined && maxLat !== undefined ? (minLat + maxLat) / 2 : 51.17912;

  const latestDataRef = useRef({
    minLon,
    minLat,
    maxLon,
    maxLat,
    centerLon,
    centerLat,
    showGraticule,
    gprLines: gprLines ?? [],
    anomaliesGeojson,
  });
  latestDataRef.current = {
    minLon,
    minLat,
    maxLon,
    maxLat,
    centerLon,
    centerLat,
    showGraticule,
    gprLines: gprLines ?? [],
    anomaliesGeojson,
  };

  // Sync GeoJSON sources in-place without destroying the MapLibre WebGL canvas
  const syncSources = (map: maplibregl.Map) => {
    const d = latestDataRef.current;

    const gratSrc = map.getSource("graticule") as maplibregl.GeoJSONSource | undefined;
    if (gratSrc) {
      if (d.showGraticule) {
        const gratFeatures: GeoJSON.Feature[] = [];
        const step = 0.0001;
        for (let lon = d.centerLon - 0.002; lon <= d.centerLon + 0.002; lon += step) {
          gratFeatures.push({
            type: "Feature",
            geometry: {
              type: "LineString",
              coordinates: [
                [lon, d.centerLat - 0.002],
                [lon, d.centerLat + 0.002],
              ],
            },
            properties: {},
          });
        }
        for (let lat = d.centerLat - 0.002; lat <= d.centerLat + 0.002; lat += step) {
          gratFeatures.push({
            type: "Feature",
            geometry: {
              type: "LineString",
              coordinates: [
                [d.centerLon - 0.002, lat],
                [d.centerLon + 0.002, lat],
              ],
            },
            properties: {},
          });
        }
        gratSrc.setData({ type: "FeatureCollection", features: gratFeatures });
      } else {
        gratSrc.setData(EMPTY_FC);
      }
    }

    const fpSrc = map.getSource("footprint") as maplibregl.GeoJSONSource | undefined;
    if (fpSrc) {
      if (
        d.minLon !== undefined &&
        d.minLat !== undefined &&
        d.maxLon !== undefined &&
        d.maxLat !== undefined
      ) {
        fpSrc.setData({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: {
                type: "Polygon",
                coordinates: [
                  [
                    [d.minLon, d.minLat],
                    [d.maxLon, d.minLat],
                    [d.maxLon, d.maxLat],
                    [d.minLon, d.maxLat],
                    [d.minLon, d.minLat],
                  ],
                ],
              },
              properties: {},
            },
          ],
        });
      } else {
        fpSrc.setData(EMPTY_FC);
      }
    }

    const gprSrc = map.getSource("gpr-lines") as maplibregl.GeoJSONSource | undefined;
    if (gprSrc) {
      gprSrc.setData({
        type: "FeatureCollection",
        features: d.gprLines.map((l) => ({
          type: "Feature",
          geometry: {
            type: "LineString",
            coordinates: [l.start_lonlat, l.end_lonlat],
          },
          properties: { line_id: l.line_id },
        })),
      });
    }

    const anomSrc = map.getSource("anomalies") as maplibregl.GeoJSONSource | undefined;
    if (anomSrc) {
      anomSrc.setData(
        (d.anomaliesGeojson as unknown as GeoJSON.FeatureCollection) ?? EMPTY_FC
      );
    }
  };

  // Initialize MapLibre ONLY when basemapMode changes
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    mapLoadedRef.current = false;

    const styleSpec: maplibregl.StyleSpecification =
      basemapMode === "osm-topo"
        ? {
            version: 8,
            sources: {
              osm: {
                type: "raster",
                tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
                tileSize: 256,
                attribution: "© OpenStreetMap contributors",
              },
            },
            layers: [
              { id: "bg", type: "background", paint: { "background-color": "#0B1A24" } },
              {
                id: "osm-layer",
                type: "raster",
                source: "osm",
                paint: { "raster-opacity": 0.45, "raster-saturation": -0.65 },
              },
            ],
          }
        : {
            version: 8,
            sources: {},
            layers: [
              {
                id: "terra-offline-bg",
                type: "background",
                paint: { "background-color": "#0B1A24" },
              },
            ],
          };

    const init = latestDataRef.current;
    const map = new maplibregl.Map({
      container: el,
      style: styleSpec,
      center: [init.centerLon, init.centerLat],
      zoom: 17.8,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: "metric" }), "bottom-left");

    // Zero-rerender cursor coordinate readout (DOM ref update directly)
    map.on("mousemove", (e) => {
      if (cursorTextRef.current) {
        cursorTextRef.current.textContent = `${e.lngLat.lat.toFixed(6)}°, ${e.lngLat.lng.toFixed(6)}° · z${map.getZoom().toFixed(1)}`;
      }
    });

    map.on("click", (e) => {
      onMapClickCoordRef.current?.(e.lngLat.lng, e.lngLat.lat);
    });

    map.on("load", () => {
      map.addSource("graticule", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "graticule-lines",
        type: "line",
        source: "graticule",
        paint: { "line-color": "#8EB4C2", "line-opacity": 0.16, "line-width": 1 },
      });

      map.addSource("footprint", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "footprint-fill",
        type: "fill",
        source: "footprint",
        paint: { "fill-color": "#112430", "fill-opacity": 0.55 },
      });
      map.addLayer({
        id: "footprint-outline",
        type: "line",
        source: "footprint",
        paint: { "line-color": "#5EC4D4", "line-width": 1.5, "line-dasharray": [3, 2] },
      });

      map.addSource("gpr-lines", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "gpr-lines-layer",
        type: "line",
        source: "gpr-lines",
        paint: { "line-color": "#8EB4C2", "line-width": 1, "line-opacity": 0.6 },
      });

      map.addSource("anomalies", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "anomalies-fill",
        type: "fill",
        source: "anomalies",
        paint: {
          "fill-color": [
            "interpolate",
            ["linear"],
            ["coalesce", ["get", "fusion_confidence"], 0.5],
            0.3,
            "#244A5E",
            0.65,
            "#38B2CE",
            0.9,
            "#E6F2F5",
          ],
          "fill-opacity": 0.58,
        },
      });
      map.addLayer({
        id: "anomalies-outline",
        type: "line",
        source: "anomalies",
        paint: {
          "line-color": "#E6F2F5",
          "line-width": 1.6,
          "line-dasharray": [2, 1.5],
        },
      });

      map.on("click", "anomalies-fill", (ev) => {
        const feat = ev.features?.[0];
        const id = feat?.properties?.id as string | undefined;
        if (id) onSelectAnomalyRef.current?.(id);
      });
      map.on("mouseenter", "anomalies-fill", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "anomalies-fill", () => {
        map.getCanvas().style.cursor = "";
      });

      mapLoadedRef.current = true;
      syncSources(map);
    });

    mapRef.current = map;
    return () => {
      mapLoadedRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, [basemapMode]);

  // Update GeoJSON data whenever props change, without rebuilding the map
  useEffect(() => {
    if (mapRef.current && mapLoadedRef.current) {
      syncSources(mapRef.current);
    }
  }, [minLon, minLat, maxLon, maxLat, centerLon, centerLat, showGraticule, gprLines, anomaliesGeojson]);

  useEffect(() => {
    if (focusCenter && mapRef.current) {
      mapRef.current.flyTo({ center: focusCenter, zoom: 18.2, duration: 400 });
    }
  }, [focusCenter]);

  return (
    <div
      className={`relative w-full overflow-hidden rounded-[4px] border border-[#244A5E] bg-[#08131A] ${heightClass}`}
    >
      <div ref={containerRef} className="h-full w-full" aria-label="Geospatial Survey Map" />
      <div className="pointer-events-none absolute top-2.5 left-2.5 rounded-[4px] border border-[#244A5E]/80 bg-[#0B1A24]/90 px-2.5 py-1 font-mono text-[10px] text-[#E6F2F5]">
        N ↑ · WGS84 (EPSG:4326) · {basemapMode === "offline-terrain" ? "OFFLINE GRID" : "OSM TOPO"}
      </div>
      <div
        ref={cursorTextRef}
        className="pointer-events-none absolute bottom-2.5 right-2.5 rounded-[4px] border border-[#244A5E]/80 bg-[#0B1A24]/90 px-2.5 py-1 font-mono text-[10.5px] text-[#5EC4D4] tabular-nums"
      >
        {centerLat.toFixed(6)}°, {centerLon.toFixed(6)}°
      </div>
    </div>
  );
}
