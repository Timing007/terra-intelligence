import { z } from "zod";

export const DataOriginSchema = z.enum(["measured", "derived", "inferred", "synthetic"]);
export type DataOrigin = z.infer<typeof DataOriginSchema>;

export const ValidationStatusSchema = z.enum([
  "unreviewed",
  "confirmed",
  "false_positive",
  "needs_field_check",
]);
export type ValidationStatus = z.infer<typeof ValidationStatusSchema>;

export const UserRoleSchema = z.enum(["Analyst", "Scientist", "Reviewer", "Administrator"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const BoundingBoxSchema = z.object({
  min_lon: z.number(),
  min_lat: z.number(),
  max_lon: z.number(),
  max_lat: z.number(),
});
export type BoundingBox = z.infer<typeof BoundingBoxSchema>;

export const ProjectSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  crs: z.string(),
  vertical_datum: z.string(),
  is_demo: z.boolean(),
  demo_seed: z.number().nullable().optional(),
  bbox: z.record(z.any()),
  created_by: z.string(),
  created_at: z.string(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const DatasetSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  name: z.string(),
  modality: z.enum(["hsi", "gpr", "dem"]),
  origin: DataOriginSchema,
  handling_marking: z.string(),
  crs: z.string(),
  version: z.number(),
  status: z.enum(["ready", "quarantined", "archived"]),
  checksum_sha256: z.string(),
  size_bytes: z.number(),
  bbox: z.record(z.any()),
  qa_report: z.record(z.any()),
  provenance: z.record(z.any()),
  metadata: z.record(z.any()),
  created_by: z.string(),
  created_at: z.string(),
});
export type Dataset = z.infer<typeof DatasetSchema>;

export const FileValidationReportSchema = z.object({
  filename: z.string(),
  detected_format: z.string(),
  modality_hint: z.string(),
  size_bytes: z.number(),
  checksum_sha256: z.string(),
  valid: z.boolean(),
  quarantined: z.boolean(),
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
  suggestions: z.array(z.string()),
  metadata: z.record(z.any()),
});
export type FileValidationReport = z.infer<typeof FileValidationReportSchema>;

export const JobRecordSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  job_type: z.string(),
  status: z.enum(["queued", "running", "succeeded", "failed", "cancelled"]),
  progress: z.number(),
  stage_name: z.string(),
  logs: z.array(z.string()).optional(),
  result: z.record(z.any()).nullable().optional(),
  error_message: z.string().nullable().optional(),
  created_at: z.string(),
  updated_at: z.string().optional(),
});
export type JobRecord = z.infer<typeof JobRecordSchema>;

export const AnomalyRecordSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  analysis_run_id: z.string(),
  anomaly_code: z.string(),
  origin: DataOriginSchema,
  centroid_lon: z.number(),
  centroid_lat: z.number(),
  local_x_m: z.number(),
  local_y_m: z.number(),
  area_m2: z.number(),
  depth_min_m: z.number(),
  depth_max_m: z.number(),
  fusion_confidence: z.number(),
  uncertainty: z.number(),
  modality_agreement: z.number(),
  hsi_contribution: z.number(),
  gpr_contribution: z.number(),
  classification_hypothesis: z.string(),
  validation_status: ValidationStatusSchema,
  analyst_notes: z.string(),
  polygon_geojson: z.record(z.any()),
  explainability: z.record(z.any()),
  provenance: z.record(z.any()),
  assigned_analyst: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type AnomalyRecord = z.infer<typeof AnomalyRecordSchema>;

export const ModelRegistryItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  version: z.string(),
  modality_scope: z.enum(["hsi_only", "gpr_only", "joint_fusion"]),
  strategy: z.string(),
  description: z.string(),
  training_dataset_name: z.string(),
  evaluation: z.record(z.any()).nullable(),
});
export type ModelRegistryItem = z.infer<typeof ModelRegistryItemSchema>;

export const ReportRecordSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  title: z.string(),
  version: z.number(),
  contains_synthetic: z.boolean(),
  watermark_text: z.string().nullable(),
  snapshot_hash: z.string(),
  anomaly_count: z.number(),
  summary_notes: z.string(),
  created_by: z.string(),
  created_at: z.string(),
});
export type ReportRecord = z.infer<typeof ReportRecordSchema>;

export interface LayerConfig {
  id: string;
  label: string;
  group: "surface" | "subsurface" | "fusion";
  origin: DataOrigin;
  visible: boolean;
  opacity: number;
  blendMode: "normal" | "multiply" | "screen";
  scaleId?: "elevation" | "anomaly_probability" | "uncertainty" | "gpr_amplitude" | "spectral_deviation";
}
