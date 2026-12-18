/**
 * Perceptually uniform, colour-blind-safe scientific colour scales.
 * Derived strictly from the Blue / Teal Terra Intelligence palette.
 */

export type ScientificScaleId =
  | "elevation"
  | "anomaly_probability"
  | "uncertainty"
  | "gpr_amplitude"
  | "gpr_grayscale"
  | "spectral_deviation";

export interface ScaleDefinition {
  id: ScientificScaleId;
  label: string;
  units: string;
  stops: [number, number, number][]; // RGB 0..255
  ticks: string[];
  patternHint?: string;
}

export const SCIENTIFIC_SCALES: Record<ScientificScaleId, ScaleDefinition> = {
  elevation: {
    id: "elevation",
    label: "Elevation (ODN/WGS84)",
    units: "m",
    stops: [
      [11, 26, 36],    // deep navy
      [30, 96, 115],   // muted teal
      [94, 196, 212],  // bright teal
      [230, 242, 245], // ice
    ],
    ticks: ["Low", "Mid", "High", "Peak"],
  },
  anomaly_probability: {
    id: "anomaly_probability",
    label: "Anomaly Probability",
    units: "p (0–1)",
    stops: [
      [17, 36, 48],    // slate navy
      [30, 96, 115],   // deep teal
      [56, 178, 206],  // cyan-blue
      [230, 242, 245], // ice
    ],
    ticks: ["0.00", "0.33", "0.66", "1.00"],
  },
  uncertainty: {
    id: "uncertainty",
    label: "Epistemic Uncertainty",
    units: "σ (0–1)",
    stops: [
      [11, 26, 36],    // deep navy
      [36, 74, 94],    // slate blue
      [142, 180, 194], // cool slate-teal
      [230, 242, 245], // ice
    ],
    ticks: ["0.00", "0.33", "0.66", "1.00"],
    patternHint: "Hatch density increases with uncertainty",
  },
  gpr_amplitude: {
    id: "gpr_amplitude",
    label: "GPR Signed Amplitude",
    units: "norm. V",
    stops: [
      [142, 180, 194], // cool slate-teal (-1)
      [17, 36, 48],    // slate navy (0)
      [56, 178, 206],  // cyan-blue (+1)
    ],
    ticks: ["-1.0", "0.0", "+1.0"],
  },
  gpr_grayscale: {
    id: "gpr_grayscale",
    label: "GPR Amplitude (Grayscale)",
    units: "norm. V",
    stops: [
      [12, 20, 26],
      [110, 130, 140],
      [230, 242, 245],
    ],
    ticks: ["-1.0", "0.0", "+1.0"],
  },
  spectral_deviation: {
    id: "spectral_deviation",
    label: "Spectral Deviation (RX)",
    units: "norm.",
    stops: [
      [17, 36, 48],    // slate navy
      [30, 96, 115],   // deep teal
      [103, 212, 232], // sky cyan
    ],
    ticks: ["0.0", "0.5", "1.0"],
  },
};

export function sampleScaleRgb(scaleId: ScientificScaleId, tRaw: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, Number.isFinite(tRaw) ? tRaw : 0));
  const stops = SCIENTIFIC_SCALES[scaleId].stops;
  if (stops.length === 1) return stops[0]!;
  const scaled = t * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const a = stops[idx]!;
  const b = stops[idx + 1]!;
  return [
    Math.round(a[0] + (b[0] - a[0]) * frac),
    Math.round(a[1] + (b[1] - a[1]) * frac),
    Math.round(a[2] + (b[2] - a[2]) * frac),
  ];
}

export function scaleCssGradient(scaleId: ScientificScaleId): string {
  const stops = SCIENTIFIC_SCALES[scaleId].stops;
  const parts = stops.map(
    ([r, g, b], i) => `rgb(${r}, ${g}, ${b}) ${Math.round((i / (stops.length - 1)) * 100)}%`
  );
  return `linear-gradient(90deg, ${parts.join(", ")})`;
}
