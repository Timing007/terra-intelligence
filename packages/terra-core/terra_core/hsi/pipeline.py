"""
Hyperspectral Imaging (HSI) scientific pipeline.

Pure NumPy/SciPy implementation with zero web framework dependencies.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Sequence

import numpy as np
from scipy.signal import savgol_filter


@dataclass(frozen=True)
class HSICorrectionStage:
    name: str  # "bad_band_mask" | "savitzky_golay" | "continuum_removal"
    enabled: bool = True
    params: dict[str, Any] = field(default_factory=dict)


@dataclass
class HSIQAReport:
    band_count: int
    good_band_count: int
    bad_band_indices: list[int]
    bad_band_ratio: float
    estimated_snr_db: float
    reflectance_min: float
    reflectance_max: float
    wavelength_monotonic: bool
    warnings: list[str]
    qa_pass: bool

    def to_dict(self) -> dict[str, Any]:
        return {
            "band_count": self.band_count,
            "good_band_count": self.good_band_count,
            "bad_band_indices": self.bad_band_indices,
            "bad_band_ratio": round(self.bad_band_ratio, 4),
            "estimated_snr_db": round(self.estimated_snr_db, 2),
            "reflectance_min": round(self.reflectance_min, 5),
            "reflectance_max": round(self.reflectance_max, 5),
            "wavelength_monotonic": self.wavelength_monotonic,
            "warnings": self.warnings,
            "qa_pass": self.qa_pass,
        }


@dataclass
class HSILabResult:
    qa: HSIQAReport
    corrected_cube: np.ndarray  # (B_good, H, W)
    good_wavelengths_nm: np.ndarray
    indices: dict[str, np.ndarray]  # ndvi, ndwi, clay_index, iron_oxide
    pca_components: np.ndarray  # (n_comp, H, W)
    pca_explained_variance_ratio: list[float]
    mnf_components: np.ndarray  # (n_comp, H, W)
    mnf_eigenvalues: list[float]
    rx_score_map: np.ndarray  # (H, W)
    rx_probability_map: np.ndarray  # (H, W) in [0, 1]
    rx_band_contributions: np.ndarray  # (B_good,) mean top-anomaly band contributions


REFERENCE_SPECTRAL_LIBRARY: dict[str, dict[str, Any]] = {
    "healthy_vegetation": {
        "label": "Healthy Vegetation Canopy",
        "anchors_nm": [450, 550, 675, 740, 1000, 1250, 1650, 2200],
        "reflectance": [0.04, 0.085, 0.035, 0.43, 0.46, 0.40, 0.24, 0.12],
    },
    "stressed_vegetation": {
        "label": "Moisture/Chlorophyll Stressed Canopy",
        "anchors_nm": [450, 550, 675, 740, 1000, 1250, 1650, 2200],
        "reflectance": [0.05, 0.075, 0.055, 0.34, 0.38, 0.39, 0.27, 0.15],
    },
    "dry_loam_soil": {
        "label": "Undisturbed Dry Loam Soil",
        "anchors_nm": [450, 550, 675, 740, 1000, 1250, 1650, 2200],
        "reflectance": [0.11, 0.14, 0.18, 0.21, 0.27, 0.31, 0.34, 0.32],
    },
    "disturbed_clay_soil": {
        "label": "Disturbed Clay-Rich Subsoil (2200 nm dip)",
        "anchors_nm": [450, 550, 675, 740, 1000, 1250, 1650, 2200],
        "reflectance": [0.09, 0.13, 0.21, 0.23, 0.28, 0.31, 0.33, 0.23],
    },
}


def _nearest_band_index(wavelengths_nm: np.ndarray, target_nm: float) -> int:
    return int(np.argmin(np.abs(wavelengths_nm - target_nm)))


def validate_hsi_cube(cube: np.ndarray, wavelengths_nm: np.ndarray) -> HSIQAReport:
    """Validate HSI dimensions, wavelength monotonicity, bad bands, and homogeneous SNR."""
    if cube.ndim != 3:
        raise ValueError(f"Expected 3D HSI cube (B, H, W), got shape {cube.shape}")
    b, h, w = cube.shape
    if wavelengths_nm.shape[0] != b:
        raise ValueError(
            f"Wavelength count ({wavelengths_nm.shape[0]}) does not match cube bands ({b})"
        )

    diffs = np.diff(wavelengths_nm)
    monotonic = bool(np.all(diffs > 0))
    warnings: list[str] = []
    if not monotonic:
        warnings.append("Wavelength vector is not strictly monotonically increasing.")

    # Atmospheric water-vapor bands and low-SNR edge bands
    water_vapor = ((wavelengths_nm >= 1340.0) & (wavelengths_nm <= 1455.0)) | (
        (wavelengths_nm >= 1800.0) & (wavelengths_nm <= 1955.0)
    )
    # Also detect bands with abnormally high spatial Laplacian noise
    spatial_lap = np.abs(
        cube[:, 1:-1, 1:-1]
        - 0.25
        * (
            cube[:, :-2, 1:-1]
            + cube[:, 2:, 1:-1]
            + cube[:, 1:-1, :-2]
            + cube[:, 1:-1, 2:]
        )
    )
    band_noise = np.median(spatial_lap, axis=(1, 2))
    med_noise = float(np.median(band_noise)) + 1e-8
    high_noise = band_noise > max(4.5 * med_noise, 0.03)
    bad_mask = water_vapor | high_noise
    bad_indices = [int(i) for i in np.where(bad_mask)[0]]
    good_indices = np.where(~bad_mask)[0]

    if len(good_indices) < 5:
        warnings.append("Fewer than 5 usable bands after bad-band detection.")

    # Estimate SNR in dB using homogeneous patch noise floor on good bands
    if len(good_indices) > 0:
        signal_med = float(np.median(cube[good_indices]))
        noise_est = float(np.median(band_noise[good_indices])) + 1e-7
        snr_linear = signal_med / noise_est
        snr_db = float(20.0 * np.log10(max(snr_linear, 1.0)))
    else:
        snr_db = 0.0

    r_min = float(np.nanmin(cube))
    r_max = float(np.nanmax(cube))
    if r_min < 0.0 or r_max > 1.2:
        warnings.append(f"Reflectance range [{r_min:.3f}, {r_max:.3f}] outside expected [0, 1].")

    bad_ratio = len(bad_indices) / float(b)
    qa_pass = monotonic and len(good_indices) >= 5 and snr_db >= 12.0 and bad_ratio < 0.5
    return HSIQAReport(
        band_count=b,
        good_band_count=int(len(good_indices)),
        bad_band_indices=bad_indices,
        bad_band_ratio=bad_ratio,
        estimated_snr_db=snr_db,
        reflectance_min=r_min,
        reflectance_max=r_max,
        wavelength_monotonic=monotonic,
        warnings=warnings,
        qa_pass=qa_pass,
    )


def preprocess_hsi_cube(
    cube: np.ndarray,
    wavelengths_nm: np.ndarray,
    stages: Sequence[HSICorrectionStage] | None = None,
) -> tuple[np.ndarray, np.ndarray, HSIQAReport]:
    """Apply ordered reversible preprocessing stages to an HSI cube."""
    qa = validate_hsi_cube(cube, wavelengths_nm)
    if stages is None:
        stages = [
            HSICorrectionStage("bad_band_mask", enabled=True),
            HSICorrectionStage("savitzky_golay", enabled=True, params={"window": 5, "poly": 2}),
        ]

    working = cube.astype(np.float64, copy=True)
    wl = wavelengths_nm.astype(np.float64, copy=True)

    for stage in stages:
        if not stage.enabled:
            continue
        if stage.name == "bad_band_mask":
            keep = np.ones(wl.shape[0], dtype=bool)
            if qa.bad_band_indices:
                keep[qa.bad_band_indices] = False
            if np.sum(keep) >= 5:
                working = working[keep]
                wl = wl[keep]
        elif stage.name == "savitzky_golay":
            win = int(stage.params.get("window", 5))
            poly = int(stage.params.get("poly", 2))
            if win % 2 == 0:
                win += 1
            if working.shape[0] > win > poly:
                b, h, w = working.shape
                flat = working.reshape(b, h * w)
                smoothed = savgol_filter(flat, window_length=win, polyorder=poly, axis=0)
                working = smoothed.reshape(b, h, w)
        elif stage.name == "continuum_removal":
            b, h, w = working.shape
            flat = working.reshape(b, h * w)
            # Linear baseline continuum between first and last bands
            t = (wl - wl[0]) / max(wl[-1] - wl[0], 1e-6)
            baseline = flat[0:1, :] * (1.0 - t[:, None]) + flat[-1:, :] * t[:, None]
            working = np.clip(flat / np.maximum(baseline, 1e-5), 0.0, 2.0).reshape(b, h, w)

    return working.astype(np.float32), wl, qa


def compute_spectral_indices(
    cube: np.ndarray,
    wavelengths_nm: np.ndarray,
) -> dict[str, np.ndarray]:
    """Compute NDVI, NDWI, Clay Alteration (2200 nm), and Iron Oxide indices."""
    r670 = cube[_nearest_band_index(wavelengths_nm, 670.0)].astype(np.float64)
    r800 = cube[_nearest_band_index(wavelengths_nm, 800.0)].astype(np.float64)
    r860 = cube[_nearest_band_index(wavelengths_nm, 860.0)].astype(np.float64)
    r1240 = cube[_nearest_band_index(wavelengths_nm, 1240.0)].astype(np.float64)
    r2120 = cube[_nearest_band_index(wavelengths_nm, 2120.0)].astype(np.float64)
    r2200 = cube[_nearest_band_index(wavelengths_nm, 2200.0)].astype(np.float64)
    r2280 = cube[_nearest_band_index(wavelengths_nm, 2280.0)].astype(np.float64)
    r480 = cube[_nearest_band_index(wavelengths_nm, 480.0)].astype(np.float64)
    r660 = cube[_nearest_band_index(wavelengths_nm, 660.0)].astype(np.float64)

    eps = 1e-6
    ndvi = (r800 - r670) / (r800 + r670 + eps)
    ndwi = (r860 - r1240) / (r860 + r1240 + eps)
    clay_index = (r2120 + r2280) / (2.0 * np.maximum(r2200, eps))
    iron_oxide = r660 / np.maximum(r480, eps)

    return {
        "ndvi": np.clip(ndvi, -1.0, 1.0).astype(np.float32),
        "ndwi": np.clip(ndwi, -1.0, 1.0).astype(np.float32),
        "clay_index": clay_index.astype(np.float32),
        "iron_oxide": iron_oxide.astype(np.float32),
    }


def compute_pca_mnf(
    cube: np.ndarray,
    n_components: int = 5,
) -> tuple[np.ndarray, list[float], np.ndarray, list[float]]:
    """
    Compute PCA and Minimum Noise Fraction (MNF) via shift-difference noise covariance.
    """
    b, h, w = cube.shape
    k = min(n_components, b)
    X = cube.reshape(b, h * w).T.astype(np.float64)  # (N, B)
    mean = X.mean(axis=0, keepdims=True)
    Xc = X - mean

    # PCA via SVD
    _, s, vt = np.linalg.svd(Xc, full_matrices=False)
    eigvals = (s**2) / max(Xc.shape[0] - 1, 1)
    total_var = float(np.sum(eigvals)) + 1e-12
    pca_var_ratio = [float(v / total_var) for v in eigvals[:k]]
    pca_scores = (Xc @ vt[:k].T).T.reshape(k, h, w).astype(np.float32)

    # MNF: estimate noise covariance via spatial horizontal + vertical differences
    dx = cube[:, :, 1:] - cube[:, :, :-1]
    dy = cube[:, 1:, :] - cube[:, :-1, :]
    noise_samples = np.concatenate(
        [dx.reshape(b, -1), dy.reshape(b, -1)], axis=1
    ).T.astype(np.float64)
    noise_cov = (noise_samples.T @ noise_samples) / (2.0 * max(noise_samples.shape[0], 1))
    noise_cov += 1e-6 * np.eye(b)

    # Whiten noise covariance: N = U_n D_n U_n^T
    n_vals, n_vecs = np.linalg.eigh(noise_cov)
    n_vals = np.maximum(n_vals, 1e-7)
    whitener = n_vecs @ np.diag(1.0 / np.sqrt(n_vals)) @ n_vecs.T

    Xw = Xc @ whitener
    cov_w = (Xw.T @ Xw) / max(Xw.shape[0] - 1, 1)
    m_vals, m_vecs = np.linalg.eigh(cov_w)
    order = np.argsort(m_vals)[::-1]
    m_vals = m_vals[order]
    m_vecs = m_vecs[:, order[:k]]
    mnf_scores = (Xw @ m_vecs).T.reshape(k, h, w).astype(np.float32)
    mnf_eigs = [float(v) for v in m_vals[:k]]

    return pca_scores, pca_var_ratio, mnf_scores, mnf_eigs


def compute_rx_anomaly(
    cube: np.ndarray,
    mode: str = "global",
    outer_radius: int = 7,
    inner_radius: int = 2,
    reg_lambda: float = 1e-4,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Compute Global or Local Dual-Window Reed-Xiaoli (RX) Mahalanobis anomaly score,
    calibrated probability map [0, 1], and per-band contribution explainability.
    """
    b, h, w = cube.shape
    X = cube.reshape(b, h * w).T.astype(np.float64)  # (N, B)
    mu = X.mean(axis=0, keepdims=True)
    Z = X - mu
    cov = (Z.T @ Z) / max(Z.shape[0] - 1, 1)
    cov_reg = cov + reg_lambda * np.trace(cov) / b * np.eye(b)
    inv_cov = np.linalg.pinv(cov_reg)

    # Global Mahalanobis distance squared
    global_proj = Z @ inv_cov  # (N, B)
    rx_global = np.sum(Z * global_proj, axis=1).reshape(h, w)

    if mode == "local":
        rx_scores = np.zeros((h, w), dtype=np.float64)
        for r in range(h):
            r0 = max(0, r - outer_radius)
            r1 = min(h, r + outer_radius + 1)
            for c in range(w):
                c0 = max(0, c - outer_radius)
                c1 = min(w, c + outer_radius + 1)
                patch = cube[:, r0:r1, c0:c1]
                pr, pc = r - r0, c - c0
                yy, xx = np.ogrid[: patch.shape[1], : patch.shape[2]]
                guard = (np.abs(yy - pr) <= inner_radius) & (np.abs(xx - pc) <= inner_radius)
                bg = patch[:, ~guard]
                if bg.shape[1] < b + 2:
                    rx_scores[r, c] = rx_global[r, c]
                    continue
                bg_mu = bg.mean(axis=1)
                diff = cube[:, r, c].astype(np.float64) - bg_mu
                # Use global regularized inverse covariance for stability on small local annuli
                rx_scores[r, c] = float(diff @ inv_cov @ diff)
    else:
        rx_scores = rx_global

    rx_scores = np.maximum(rx_scores, 0.0)
    # Robust calibration via log-odds / chi-square-like median scaling
    med = float(np.median(rx_scores))
    mad = float(np.median(np.abs(rx_scores - med))) * 1.4826 + 1e-6
    z_rx = (rx_scores - (med + 2.2 * mad)) / (2.5 * mad)
    prob_map = 1.0 / (1.0 + np.exp(-np.clip(z_rx, -12.0, 12.0)))

    # Explainability: mean per-band contribution among top 5% anomalous pixels
    thresh = np.percentile(rx_scores, 95)
    top_mask = (rx_scores >= thresh).reshape(-1)
    if np.any(top_mask):
        contrib = np.mean(np.abs(Z[top_mask] * global_proj[top_mask]), axis=0)
    else:
        contrib = np.mean(np.abs(Z * global_proj), axis=0)
    contrib_norm = contrib / max(float(np.sum(contrib)), 1e-12)

    return rx_scores.astype(np.float32), prob_map.astype(np.float32), contrib_norm.astype(np.float32)


def extract_pixel_spectrum(
    cube: np.ndarray,
    wavelengths_nm: np.ndarray,
    row: int,
    col: int,
    radius: int = 0,
) -> dict[str, Any]:
    """Extract reflectance spectrum for a pixel or circular ROI and match reference library."""
    b, h, w = cube.shape
    row = max(0, min(h - 1, row))
    col = max(0, min(w - 1, col))
    if radius <= 0:
        spec = cube[:, row, col].astype(np.float64)
    else:
        r0, r1 = max(0, row - radius), min(h, row + radius + 1)
        c0, c1 = max(0, col - radius), min(w, col + radius + 1)
        spec = np.mean(cube[:, r0:r1, c0:c1], axis=(1, 2)).astype(np.float64)

    # Spectral angle mapper (SAM) distance to reference library curves
    matches: list[dict[str, Any]] = []
    for key, entry in REFERENCE_SPECTRAL_LIBRARY.items():
        ref_interp = np.interp(wavelengths_nm, entry["anchors_nm"], entry["reflectance"])
        denom = np.linalg.norm(spec) * np.linalg.norm(ref_interp) + 1e-12
        cos_sim = float(np.clip(np.dot(spec, ref_interp) / denom, -1.0, 1.0))
        sam_rad = float(np.arccos(cos_sim))
        matches.append(
            {
                "id": key,
                "label": entry["label"],
                "sam_angle_rad": round(sam_rad, 4),
                "cosine_similarity": round(cos_sim, 4),
                "reference_reflectance": [round(float(v), 4) for v in ref_interp],
            }
        )
    matches.sort(key=lambda m: m["sam_angle_rad"])

    return {
        "row": row,
        "col": col,
        "radius": radius,
        "wavelengths_nm": [round(float(x), 2) for x in wavelengths_nm],
        "reflectance": [round(float(x), 5) for x in spec],
        "library_matches": matches,
    }


def run_hsi_pipeline(
    cube: np.ndarray,
    wavelengths_nm: np.ndarray,
    stages: Sequence[HSICorrectionStage] | None = None,
    rx_mode: str = "global",
    n_components: int = 5,
) -> HSILabResult:
    """Execute full HSI Lab pipeline end-to-end."""
    corrected, good_wl, qa = preprocess_hsi_cube(cube, wavelengths_nm, stages)
    indices = compute_spectral_indices(corrected, good_wl)
    pca_comp, pca_var, mnf_comp, mnf_eigs = compute_pca_mnf(corrected, n_components=n_components)
    rx_scores, rx_prob, band_contrib = compute_rx_anomaly(corrected, mode=rx_mode)
    return HSILabResult(
        qa=qa,
        corrected_cube=corrected,
        good_wavelengths_nm=good_wl,
        indices=indices,
        pca_components=pca_comp,
        pca_explained_variance_ratio=pca_var,
        mnf_components=mnf_comp,
        mnf_eigenvalues=mnf_eigs,
        rx_score_map=rx_scores,
        rx_probability_map=rx_prob,
        rx_band_contributions=band_contrib,
    )
