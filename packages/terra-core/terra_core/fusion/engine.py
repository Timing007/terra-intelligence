"""
Multimodal HSI + GPR Probabilistic Fusion Engine.

Produces georeferenced, uncertainty-aware anomaly indicators with modality
agreement scores and per-modality explainability. Never claims definitive
object identification; every output is a probabilistic indicator requiring field validation.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Sequence

import numpy as np
from scipy.ndimage import binary_dilation, label

from terra_core.geo.crs import local_grid_to_wgs84


@dataclass
class AnomalyCandidate:
    anomaly_code: str
    centroid_lon: float
    centroid_lat: float
    local_x_m: float
    local_y_m: float
    area_m2: float
    depth_min_m: float
    depth_max_m: float
    fusion_confidence: float
    uncertainty: float
    modality_agreement: float
    hsi_contribution: float
    gpr_contribution: float
    classification_hypothesis: str
    explainability: dict[str, Any]
    polygon_geojson: dict[str, Any]
    origin: str = "inferred"

    def to_dict(self) -> dict[str, Any]:
        return {
            "anomaly_code": self.anomaly_code,
            "centroid_lon": round(self.centroid_lon, 7),
            "centroid_lat": round(self.centroid_lat, 7),
            "local_x_m": round(self.local_x_m, 2),
            "local_y_m": round(self.local_y_m, 2),
            "area_m2": round(self.area_m2, 2),
            "depth_min_m": round(self.depth_min_m, 2),
            "depth_max_m": round(self.depth_max_m, 2),
            "fusion_confidence": round(self.fusion_confidence, 4),
            "uncertainty": round(self.uncertainty, 4),
            "modality_agreement": round(self.modality_agreement, 4),
            "hsi_contribution": round(self.hsi_contribution, 4),
            "gpr_contribution": round(self.gpr_contribution, 4),
            "classification_hypothesis": self.classification_hypothesis,
            "explainability": self.explainability,
            "polygon_geojson": self.polygon_geojson,
            "origin": self.origin,
        }


@dataclass
class FusionResult:
    mode: str  # "hsi_only" | "gpr_only" | "joint_fusion"
    strategy: str
    probability_map: np.ndarray  # (H, W)
    uncertainty_map: np.ndarray  # (H, W)
    agreement_map: np.ndarray  # (H, W) in [-1, 1]
    hsi_contribution_map: np.ndarray  # (H, W)
    gpr_contribution_map: np.ndarray  # (H, W)
    candidates: list[AnomalyCandidate] = field(default_factory=list)
    evaluation: dict[str, Any] | None = None


def _logit(p: np.ndarray) -> np.ndarray:
    p_clip = np.clip(p, 1e-4, 1.0 - 1e-4)
    return np.log(p_clip / (1.0 - p_clip))


def _sigmoid(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-np.clip(x, -15.0, 15.0)))


def _hypothesis_for_cluster(
    area_m2: float,
    aspect_ratio: float,
    mean_hsi: float,
    mean_gpr: float,
    depth_mid_m: float,
    clay_anomaly: float,
    ndvi_drop: float,
) -> str:
    """
    Generate an honest probabilistic hypothesis label (never a definitive identification).
    """
    if aspect_ratio >= 2.3 and mean_gpr >= 0.48:
        return (
            "Probabilistic Linear Conduit / Buried Utility Indicator "
            "(requires field validation)"
        )
    if depth_mid_m >= 1.15 and mean_gpr >= 0.55 and (ndvi_drop > 0.03 or mean_hsi >= 0.40):
        return (
            "Probabilistic Subsurface Void / Cavity Indicator "
            "(requires field validation)"
        )
    if clay_anomaly > 0.04 or (mean_hsi >= 0.48 and depth_mid_m < 1.1):
        return (
            "Probabilistic Disturbed Soil / Backfill Trench Indicator "
            "(requires field validation)"
        )
    return (
        "Probabilistic Unclassified Subsurface Anomaly Indicator "
        "(requires field validation)"
    )


def run_fusion_engine(
    mode: str,
    origin_lon: float,
    origin_lat: float,
    cell_size_m: float,
    hsi_prob_map: np.ndarray | None = None,
    hsi_uncertainty_map: np.ndarray | None = None,
    hsi_wavelengths_nm: np.ndarray | None = None,
    hsi_band_contributions: np.ndarray | None = None,
    hsi_indices: dict[str, np.ndarray] | None = None,
    gpr_prob_map: np.ndarray | None = None,
    gpr_uncertainty_map: np.ndarray | None = None,
    gpr_depth_map: np.ndarray | None = None,
    threshold: float = 0.58,
    strategy: str = "reliability_weighted_log_odds",
    origin_tag: str = "inferred",
) -> FusionResult:
    """
    Run HSI-only, GPR-only, or Joint HSI + GPR uncertainty-aware probabilistic fusion.
    """
    if mode not in ("hsi_only", "gpr_only", "joint_fusion"):
        raise ValueError(f"Unsupported fusion mode '{mode}'")

    if mode in ("hsi_only", "joint_fusion") and hsi_prob_map is None:
        raise ValueError(f"Mode '{mode}' requires hsi_prob_map")
    if mode in ("gpr_only", "joint_fusion") and gpr_prob_map is None:
        raise ValueError(f"Mode '{mode}' requires gpr_prob_map")

    ref_shape = hsi_prob_map.shape if hsi_prob_map is not None else gpr_prob_map.shape  # type: ignore[union-attr]
    h, w = ref_shape

    p_hsi = (
        hsi_prob_map.astype(np.float64)
        if hsi_prob_map is not None
        else np.zeros((h, w), dtype=np.float64)
    )
    u_hsi = (
        hsi_uncertainty_map.astype(np.float64)
        if hsi_uncertainty_map is not None
        else np.full((h, w), 0.22, dtype=np.float64)
    )
    p_gpr = (
        gpr_prob_map.astype(np.float64)
        if gpr_prob_map is not None
        else np.zeros((h, w), dtype=np.float64)
    )
    u_gpr = (
        gpr_uncertainty_map.astype(np.float64)
        if gpr_uncertainty_map is not None
        else np.full((h, w), 0.20, dtype=np.float64)
    )
    d_gpr = (
        gpr_depth_map.astype(np.float64)
        if gpr_depth_map is not None
        else np.full((h, w), 1.0, dtype=np.float64)
    )

    if mode == "hsi_only":
        fused_prob = p_hsi
        fused_unc = u_hsi
        agreement = np.zeros((h, w), dtype=np.float64)
        w_hsi = np.ones((h, w), dtype=np.float64)
        w_gpr = np.zeros((h, w), dtype=np.float64)
    elif mode == "gpr_only":
        fused_prob = p_gpr
        fused_unc = u_gpr
        agreement = np.zeros((h, w), dtype=np.float64)
        w_hsi = np.zeros((h, w), dtype=np.float64)
        w_gpr = np.ones((h, w), dtype=np.float64)
    else:
        # Inverse-variance reliability weighting in log-odds space
        rel_hsi = 1.0 / np.maximum(u_hsi**2, 0.01)
        rel_gpr = 1.0 / np.maximum(u_gpr**2, 0.01)
        rel_sum = rel_hsi + rel_gpr
        w_hsi = rel_hsi / rel_sum
        w_gpr = rel_gpr / rel_sum

        # Concordance bonus when both modalities elevate together
        concordance = np.sqrt(np.clip(p_hsi * p_gpr, 0.0, 1.0))
        logit_fused = w_hsi * _logit(p_hsi) + w_gpr * _logit(p_gpr) + 0.85 * (concordance - 0.30)
        fused_prob = _sigmoid(logit_fused)

        # Combined epistemic + modality-disagreement uncertainty
        disagreement = np.abs(p_hsi - p_gpr)
        fused_unc = np.clip(
            0.55 * (w_hsi * u_hsi + w_gpr * u_gpr) + 0.45 * disagreement,
            0.03,
            0.95,
        )
        # Agreement index in [-1, 1]: +1 when both strong or both quiet, negative when strongly divergent
        agreement = np.clip(1.0 - 2.0 * disagreement, -1.0, 1.0)

    # Extract connected anomaly clusters above threshold
    mask = fused_prob >= threshold
    mask_clean = binary_dilation(mask, iterations=1) & (fused_prob >= (threshold * 0.82))
    labeled, n_features = label(mask_clean)

    # Top driving wavelengths from HSI
    top_wavelengths: list[dict[str, float]] = []
    if hsi_wavelengths_nm is not None and hsi_band_contributions is not None:
        top_idx = np.argsort(hsi_band_contributions)[::-1][:5]
        for bi in top_idx:
            top_wavelengths.append(
                {
                    "wavelength_nm": round(float(hsi_wavelengths_nm[bi]), 1),
                    "weight": round(float(hsi_band_contributions[bi]), 4),
                }
            )

    clay_med = float(np.median(hsi_indices["clay_index"])) if hsi_indices and "clay_index" in hsi_indices else 1.0
    ndvi_med = float(np.median(hsi_indices["ndvi"])) if hsi_indices and "ndvi" in hsi_indices else 0.5

    candidates: list[AnomalyCandidate] = []
    for comp_id in range(1, n_features + 1):
        pts = np.argwhere(labeled == comp_id)
        if len(pts) < 3:
            continue
        rows = pts[:, 0]
        cols = pts[:, 1]
        weights = fused_prob[rows, cols]
        w_sum = float(np.sum(weights)) + 1e-9

        cy_cell = float(np.sum(rows * weights) / w_sum) + 0.5
        cx_cell = float(np.sum(cols * weights) / w_sum) + 0.5
        cx_m = cx_cell * cell_size_m
        cy_m = cy_cell * cell_size_m
        lon, lat = local_grid_to_wgs84(origin_lon, origin_lat, cx_m, cy_m)

        r_min, r_max = int(rows.min()), int(rows.max()) + 1
        c_min, c_max = int(cols.min()), int(cols.max()) + 1
        span_x = max((c_max - c_min) * cell_size_m, cell_size_m)
        span_y = max((r_max - r_min) * cell_size_m, cell_size_m)
        aspect = max(span_x, span_y) / max(min(span_x, span_y), cell_size_m)

        # Bounding polygon in WGS84
        sw_lon, sw_lat = local_grid_to_wgs84(
            origin_lon, origin_lat, c_min * cell_size_m, r_min * cell_size_m
        )
        se_lon, se_lat = local_grid_to_wgs84(
            origin_lon, origin_lat, c_max * cell_size_m, r_min * cell_size_m
        )
        ne_lon, ne_lat = local_grid_to_wgs84(
            origin_lon, origin_lat, c_max * cell_size_m, r_max * cell_size_m
        )
        nw_lon, nw_lat = local_grid_to_wgs84(
            origin_lon, origin_lat, c_min * cell_size_m, r_max * cell_size_m
        )
        poly_geojson = {
            "type": "Polygon",
            "coordinates": [
                [
                    [sw_lon, sw_lat],
                    [se_lon, se_lat],
                    [ne_lon, ne_lat],
                    [nw_lon, nw_lat],
                    [sw_lon, sw_lat],
                ]
            ],
        }

        area_m2 = float(len(pts)) * (cell_size_m**2)
        mean_conf = float(np.percentile(weights, 85))
        mean_unc = float(np.mean(fused_unc[rows, cols]))
        mean_agree = float(np.mean(agreement[rows, cols]))
        mean_hsi_c = float(np.mean(w_hsi[rows, cols]))
        mean_gpr_c = float(np.mean(w_gpr[rows, cols]))
        mean_hsi_p = float(np.mean(p_hsi[rows, cols]))
        mean_gpr_p = float(np.mean(p_gpr[rows, cols]))

        if mode == "hsi_only":
            d_min, d_max = 0.0, 0.5
        else:
            depths_c = d_gpr[rows, cols]
            d_mid = float(np.median(depths_c))
            d_min = max(0.15, d_mid - 0.30)
            d_max = d_mid + 0.35

        clay_delta = (
            float(np.mean(hsi_indices["clay_index"][rows, cols]) - clay_med)
            if hsi_indices and "clay_index" in hsi_indices
            else 0.0
        )
        ndvi_drop = (
            float(ndvi_med - np.mean(hsi_indices["ndvi"][rows, cols]))
            if hsi_indices and "ndvi" in hsi_indices
            else 0.0
        )

        hyp = _hypothesis_for_cluster(
            area_m2=area_m2,
            aspect_ratio=aspect,
            mean_hsi=mean_hsi_p,
            mean_gpr=mean_gpr_p,
            depth_mid_m=0.5 * (d_min + d_max),
            clay_anomaly=clay_delta,
            ndvi_drop=ndvi_drop,
        )

        explain = {
            "hsi_mean_probability": round(mean_hsi_p, 4),
            "gpr_mean_probability": round(mean_gpr_p, 4),
            "top_wavelengths_nm": top_wavelengths,
            "gpr_peak_depth_m": round(0.5 * (d_min + d_max), 2) if mode != "hsi_only" else None,
            "clay_index_delta": round(clay_delta, 4),
            "ndvi_deficit": round(ndvi_drop, 4),
            "caveat": "Probabilistic indicator only; requires non-destructive or physical field verification.",
        }

        candidates.append(
            AnomalyCandidate(
                anomaly_code=f"ANOM-{len(candidates) + 1:03d}",
                centroid_lon=lon,
                centroid_lat=lat,
                local_x_m=cx_m,
                local_y_m=cy_m,
                area_m2=area_m2,
                depth_min_m=d_min,
                depth_max_m=d_max,
                fusion_confidence=mean_conf,
                uncertainty=mean_unc,
                modality_agreement=mean_agree,
                hsi_contribution=mean_hsi_c,
                gpr_contribution=mean_gpr_c,
                classification_hypothesis=hyp,
                explainability=explain,
                polygon_geojson=poly_geojson,
                origin=origin_tag,
            )
        )

    candidates.sort(key=lambda c: c.fusion_confidence, reverse=True)
    return FusionResult(
        mode=mode,
        strategy=strategy,
        probability_map=fused_prob.astype(np.float32),
        uncertainty_map=fused_unc.astype(np.float32),
        agreement_map=agreement.astype(np.float32),
        hsi_contribution_map=w_hsi.astype(np.float32),
        gpr_contribution_map=w_gpr.astype(np.float32),
        candidates=candidates,
    )


def evaluate_against_ground_truth(
    probability_map: np.ndarray,
    planted_targets: Sequence[Any],
    cell_size_m: float,
    dataset_name: str,
    origin: str = "synthetic",
    threshold: float = 0.58,
) -> dict[str, Any]:
    """
    Compute real Precision, Recall, F1, and ROC-AUC against an explicit labelled ground-truth set.
    Never invent or estimate metrics when no labelled set is supplied.
    """
    if not planted_targets:
        return {
            "available": False,
            "reason": "No labelled evaluation dataset provided.",
        }

    h, w = probability_map.shape
    xs = (np.arange(w, dtype=np.float64) + 0.5) * cell_size_m
    ys = (np.arange(h, dtype=np.float64) + 0.5) * cell_size_m
    gx, gy = np.meshgrid(xs, ys)

    gt_mask = np.zeros((h, w), dtype=bool)
    for tgt in planted_targets:
        gtype = tgt.geometry_type if hasattr(tgt, "geometry_type") else tgt["geometry_type"]
        verts = tgt.vertices_m if hasattr(tgt, "vertices_m") else tgt["vertices_m"]
        rad = float(tgt.radius_m if hasattr(tgt, "radius_m") else tgt["radius_m"])
        if gtype == "circle":
            cx, cy = verts[0]
            gt_mask |= np.hypot(gx - cx, gy - cy) <= max(rad, 1.5)
        elif gtype == "line":
            (ax, ay), (bx, by) = verts[0], verts[1]
            vx, vy = bx - ax, by - ay
            wx, wy = gx - ax, gy - ay
            t = np.clip((vx * wx + vy * wy) / max(vx * vx + vy * vy, 1e-12), 0.0, 1.0)
            d = np.hypot(gx - (ax + t * vx), gy - (ay + t * vy))
            gt_mask |= d <= max(rad, 1.5)
        elif gtype == "box":
            xs_v = [v[0] for v in verts]
            ys_v = [v[1] for v in verts]
            gt_mask |= (gx >= min(xs_v)) & (gx <= max(xs_v)) & (gy >= min(ys_v)) & (gy <= max(ys_v))

    y_true = gt_mask.reshape(-1)
    y_score = probability_map.reshape(-1).astype(np.float64)
    y_pred = y_score >= threshold

    tp = int(np.sum(y_true & y_pred))
    fp = int(np.sum((~y_true) & y_pred))
    fn = int(np.sum(y_true & (~y_pred)))
    precision = tp / max(tp + fp, 1)
    recall = tp / max(tp + fn, 1)
    f1 = (2.0 * precision * recall) / max(precision + recall, 1e-12)

    # Exact ROC-AUC via trapezoidal rule over sorted thresholds
    order = np.argsort(y_score)[::-1]
    y_sorted = y_true[order]
    n_pos = int(np.sum(y_true))
    n_neg = len(y_true) - n_pos
    if n_pos > 0 and n_neg > 0:
        tpr = np.cumsum(y_sorted) / n_pos
        fpr = np.cumsum(~y_sorted) / n_neg
        auc = float(np.trapezoid(tpr, fpr) if hasattr(np, "trapezoid") else np.trapz(tpr, fpr))
    else:
        auc = 0.0

    return {
        "available": True,
        "dataset_name": dataset_name,
        "origin": origin,
        "threshold": threshold,
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1_score": round(f1, 4),
        "roc_auc": round(auc, 4),
        "pixel_counts": {"tp": tp, "fp": fp, "fn": fn, "positive_gt": n_pos},
    }
