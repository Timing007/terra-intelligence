import React from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import {
  AnomalyCard,
  ColorScaleLegend,
  ModeBadge,
  ProvenanceBadge,
  StatTile,
  sampleScaleRgb,
} from "../index";

describe("@terra/ui design system and components", () => {
  it("renders all four provenance badges accurately", () => {
    render(
      <div>
        <ProvenanceBadge origin="measured" />
        <ProvenanceBadge origin="derived" />
        <ProvenanceBadge origin="inferred" />
        <ProvenanceBadge origin="synthetic" />
      </div>
    );
    expect(screen.getByText("MEASURED")).toBeInTheDocument();
    expect(screen.getByText("DERIVED")).toBeInTheDocument();
    expect(screen.getByText("INFERRED")).toBeInTheDocument();
    expect(screen.getByText("SYNTHETIC")).toBeInTheDocument();
  });

  it("renders ModeBadge for DEMO MODE with seed and LIVE DATA", () => {
    const { rerender } = render(<ModeBadge isDemo={true} seed={42} />);
    expect(screen.getByText(/DEMO MODE · SEED 42/)).toBeInTheDocument();
    rerender(<ModeBadge isDemo={false} />);
    expect(screen.getByText("LIVE DATA")).toBeInTheDocument();
  });

  it("samples perceptually uniform scientific colour scales within [0,255]", () => {
    const [r, g, b] = sampleScaleRgb("anomaly_probability", 0.75);
    expect(r).toBeGreaterThanOrEqual(0);
    expect(r).toBeLessThanOrEqual(255);
    expect(g).toBeGreaterThanOrEqual(0);
    expect(b).toBeGreaterThanOrEqual(0);
  });

  it("renders ColorScaleLegend and StatTile", () => {
    render(
      <div>
        <StatTile label="Anomalies" value={3} unit="indicators" />
        <ColorScaleLegend scaleId="gpr_amplitude" />
      </div>
    );
    expect(screen.getByText("Anomalies")).toBeInTheDocument();
    expect(screen.getByText("GPR Signed Amplitude")).toBeInTheDocument();
  });

  it("renders AnomalyCard in ivory panel with explainability", () => {
    render(
      <AnomalyCard
        anomaly={{
          id: "a1",
          project_id: "p1",
          analysis_run_id: "r1",
          anomaly_code: "ANOM-001",
          origin: "synthetic",
          centroid_lon: -1.826,
          centroid_lat: 51.179,
          local_x_m: 31,
          local_y_m: 16,
          area_m2: 18,
          depth_min_m: 1.3,
          depth_max_m: 1.9,
          fusion_confidence: 0.84,
          uncertainty: 0.14,
          modality_agreement: 0.76,
          hsi_contribution: 0.45,
          gpr_contribution: 0.55,
          classification_hypothesis: "Probabilistic Subsurface Void Indicator (requires field validation)",
          validation_status: "unreviewed",
          analyst_notes: "",
          polygon_geojson: {},
          explainability: { top_wavelengths_nm: [{ wavelength_nm: 715, weight: 0.22 }] },
          provenance: {},
          assigned_analyst: "analyst@terra.local",
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
        }}
      />
    );
    expect(screen.getByText("ANOM-001")).toBeInTheDocument();
    expect(screen.getByText(/requires field validation/)).toBeInTheDocument();
    expect(screen.getByText(/715 nm/)).toBeInTheDocument();
  });
});
