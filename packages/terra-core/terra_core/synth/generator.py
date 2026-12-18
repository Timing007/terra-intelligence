"""
Seeded, physically motivated synthetic generator for Terra Intelligence Demo Mode.

Generates co-registered:
  1. Surface DEM (elevation_m)
  2. Hyperspectral Imaging (HSI) cube (400-2500 nm, 60 bands, FWHM, water-vapor bad bands)
  3. Ground Penetrating Radar (GPR) multi-line survey grid (400 MHz Ricker wavelets,
     hyperbolic diffractions, dielectric layers, phase-reversed void reflection)
  4. Planted ground-truth catalogue (explicitly marked SYNTHETIC)

Every generated artefact carries DataOrigin.SYNTHETIC and SyntheticMetadata.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np

from terra_core.geo.crs import BoundingBox, local_grid_to_wgs84, utm_epsg_from_lon_lat
from terra_core.provenance import (
    DataOrigin,
    ProvenanceRecord,
    SyntheticMetadata,
    compute_sha256_bytes,
)

SPEED_OF_LIGHT_M_NS = 0.299792458


@dataclass(frozen=True)
class PlantedTarget:
    """Known planted subsurface feature inside a synthetic survey."""

    target_id: str
    category: str
    description: str
    center_x_m: float
    center_y_m: float
    depth_m: float
    radius_m: float
    geometry_type: str  # "circle" | "line" | "box"
    vertices_m: list[list[float]]

    def to_dict(self) -> dict[str, Any]:
        return {
            "target_id": self.target_id,
            "category": self.category,
            "description": self.description,
            "center_x_m": self.center_x_m,
            "center_y_m": self.center_y_m,
            "depth_m": self.depth_m,
            "radius_m": self.radius_m,
            "geometry_type": self.geometry_type,
            "vertices_m": self.vertices_m,
            "origin": DataOrigin.SYNTHETIC.value,
        }


@dataclass
class SyntheticSurveyBundle:
    """Complete synthetic multimodal dataset bundle."""

    site_name: str
    seed: int
    origin_lon: float
    origin_lat: float
    crs: str
    bbox: BoundingBox
    width_m: float
    height_m: float
    hsi_resolution_m: float
    dem_m: np.ndarray  # (H, W)
    hsi_cube: np.ndarray  # (B, H, W)
    wavelengths_nm: np.ndarray  # (B,)
    fwhm_nm: np.ndarray  # (B,)
    gpr_lines: list[dict[str, Any]]  # each: line_id, y_m, x_positions_m, twt_ns, traces (T, S)
    gpr_antenna_mhz: float
    gpr_dielectric: float
    planted_targets: list[PlantedTarget] = field(default_factory=list)
    hsi_provenance: ProvenanceRecord | None = None
    gpr_provenance: ProvenanceRecord | None = None


def _ricker(t_ns: np.ndarray, t0_ns: float, freq_ghz: float) -> np.ndarray:
    """Zero-phase Ricker wavelet at center frequency freq_ghz (0.4 GHz = 400 MHz)."""
    tau = t_ns - t0_ns
    arg = np.pi * freq_ghz * tau
    arg2 = arg * arg
    return (1.0 - 2.0 * arg2) * np.exp(-arg2)


def _point_to_segment_dist(
    px: np.ndarray,
    py: np.ndarray,
    ax: float,
    ay: float,
    bx: float,
    by: float,
) -> np.ndarray:
    vx, vy = bx - ax, by - ay
    wx, wy = px - ax, py - ay
    c1 = vx * wx + vy * wy
    c2 = vx * vx + vy * vy
    t = np.clip(c1 / max(c2, 1e-12), 0.0, 1.0)
    proj_x = ax + t * vx
    proj_y = ay + t * vy
    return np.hypot(px - proj_x, py - proj_y)


def generate_synthetic_survey(
    seed: int = 42,
    site_name: str = "Synthetic Benchmark Site Alpha",
    origin_lon: float = -1.8262,
    origin_lat: float = 51.1789,
    grid_size: int = 48,
    n_bands: int = 60,
    n_gpr_lines: int = 11,
) -> SyntheticSurveyBundle:
    """
    Generate a physically motivated, reproducible HSI + GPR + DEM dataset.
    """
    rng = np.random.default_rng(seed)
    width_m = float(grid_size)
    height_m = float(grid_size)
    hsi_res_m = 1.0
    utm_crs = utm_epsg_from_lon_lat(origin_lon, origin_lat)

    max_lon, max_lat = local_grid_to_wgs84(origin_lon, origin_lat, width_m, height_m)
    bbox = BoundingBox(
        min_lon=origin_lon,
        min_lat=origin_lat,
        max_lon=max_lon,
        max_lat=max_lat,
    )

    # Spatial coordinates for HSI grid (row=y from south to north, col=x from west to east)
    xs = np.arange(grid_size, dtype=np.float64) + 0.5
    ys = np.arange(grid_size, dtype=np.float64) + 0.5
    grid_x, grid_y = np.meshgrid(xs, ys)

    # Planted targets
    pipe_p1 = (8.0, 10.0)
    pipe_p2 = (40.0, 34.0)
    void_center = (31.0, 16.0)
    void_radius = 3.2
    trench_center = (14.0, 34.0)

    targets = [
        PlantedTarget(
            target_id="SYN-GT-PIPE-01",
            category="buried_metallic_utility",
            description="Synthetic metallic conduit (0.25 m diameter) at ~1.05 m depth",
            center_x_m=24.0,
            center_y_m=22.0,
            depth_m=1.05,
            radius_m=0.5,
            geometry_type="line",
            vertices_m=[[pipe_p1[0], pipe_p1[1]], [pipe_p2[0], pipe_p2[1]]],
        ),
        PlantedTarget(
            target_id="SYN-GT-VOID-02",
            category="subsurface_void_cavity",
            description="Synthetic air-filled subsurface cavity (~3.2 m radius) at ~1.60 m depth",
            center_x_m=void_center[0],
            center_y_m=void_center[1],
            depth_m=1.60,
            radius_m=void_radius,
            geometry_type="circle",
            vertices_m=[[void_center[0], void_center[1]]],
        ),
        PlantedTarget(
            target_id="SYN-GT-TRENCH-03",
            category="disturbed_soil_trench",
            description="Synthetic backfilled soil disturbance (8 m x 4 m) at ~0.65 m depth",
            center_x_m=trench_center[0],
            center_y_m=trench_center[1],
            depth_m=0.65,
            radius_m=3.5,
            geometry_type="box",
            vertices_m=[[10.0, 32.0], [18.0, 32.0], [18.0, 36.0], [10.0, 36.0]],
        ),
    ]

    # Distance masks to planted anomalies
    dist_pipe = _point_to_segment_dist(
        grid_x, grid_y, pipe_p1[0], pipe_p1[1], pipe_p2[0], pipe_p2[1]
    )
    pipe_mask = np.exp(-0.5 * (dist_pipe / 1.35) ** 2)

    dist_void = np.hypot(grid_x - void_center[0], grid_y - void_center[1])
    void_mask = np.exp(-0.5 * (dist_void / (void_radius * 0.85)) ** 2)

    in_trench_x = np.exp(-0.5 * (np.maximum(np.abs(grid_x - 14.0) - 3.2, 0.0) / 1.1) ** 2)
    in_trench_y = np.exp(-0.5 * (np.maximum(np.abs(grid_y - 34.0) - 1.4, 0.0) / 1.1) ** 2)
    trench_mask = in_trench_x * in_trench_y

    # 1. Surface DEM (m)
    dem = (
        103.4
        + 0.045 * grid_x
        + 0.028 * grid_y
        + 0.35 * np.sin(grid_x / 9.0) * np.cos(grid_y / 11.0)
        - 0.22 * trench_mask
        - 0.12 * void_mask
        + rng.normal(0.0, 0.015, size=(grid_size, grid_size))
    )

    # 2. Hyperspectral Cube (60 bands: 400 to 2500 nm)
    wavelengths = np.linspace(400.0, 2500.0, n_bands, dtype=np.float64)
    fwhm = np.full(n_bands, (2500.0 - 400.0) / (n_bands - 1) * 0.95, dtype=np.float64)

    # Physical spectral basis curves
    # Soil continuum: gently rising across VIS-NIR, slight clay dip at 2200 nm, iron oxide at 480-550 nm
    soil_base = (
        0.10
        + 0.26 * (1.0 - np.exp(-(wavelengths - 350.0) / 650.0))
        - 0.035 * np.exp(-0.5 * ((wavelengths - 2200.0) / 35.0) ** 2)
        - 0.025 * np.exp(-0.5 * ((wavelengths - 490.0) / 45.0) ** 2)
    )
    # Healthy vegetation: chlorophyll dip at 675 nm, sharp NIR plateau 740-1300 nm, water dips 1400/1900 nm
    veg_base = (
        0.045
        + 0.04 * np.exp(-0.5 * ((wavelengths - 550.0) / 35.0) ** 2)
        - 0.035 * np.exp(-0.5 * ((wavelengths - 675.0) / 22.0) ** 2)
        + 0.42 / (1.0 + np.exp(-(wavelengths - 715.0) / 14.0))
        - 0.18 / (1.0 + np.exp(-(wavelengths - 1350.0) / 90.0))
        - 0.09 * np.exp(-0.5 * ((wavelengths - 1440.0) / 55.0) ** 2)
        - 0.11 * np.exp(-0.5 * ((wavelengths - 1930.0) / 65.0) ** 2)
    )

    # Spatial fractional vegetation cover (smooth natural field + slight variability)
    veg_frac = np.clip(
        0.62
        + 0.14 * np.sin(grid_x / 8.5 + 0.4) * np.cos(grid_y / 10.0)
        + rng.normal(0.0, 0.025, size=(grid_size, grid_size))
        - 0.32 * trench_mask
        - 0.14 * void_mask,
        0.10,
        0.92,
    )

    cube = np.zeros((n_bands, grid_size, grid_size), dtype=np.float32)
    # Atmospheric water vapor absorption masks (bad bands)
    is_bad_band = ((wavelengths >= 1345.0) & (wavelengths <= 1445.0)) | (
        (wavelengths >= 1805.0) & (wavelengths <= 1945.0)
    )

    for b_idx, wl in enumerate(wavelengths):
        band_img = veg_frac * veg_base[b_idx] + (1.0 - veg_frac) * soil_base[b_idx]

        # Subtle void stress: red-edge reflectance depression (690-760 nm) & moisture stress (1180-1280 nm)
        if 660.0 <= wl <= 770.0:
            band_img -= 0.055 * void_mask * np.exp(-0.5 * ((wl - 715.0) / 28.0) ** 2)
        if 1150.0 <= wl <= 1300.0:
            band_img += 0.042 * void_mask * np.exp(-0.5 * ((wl - 1230.0) / 45.0) ** 2)

        # Disturbed trench: deeper 2200 nm clay absorption + iron oxide 660/480 alteration
        if 2130.0 <= wl <= 2270.0:
            band_img -= 0.075 * trench_mask * np.exp(-0.5 * ((wl - 2200.0) / 28.0) ** 2)
        if 620.0 <= wl <= 690.0:
            band_img += 0.045 * trench_mask

        # Pipe corridor: subtle soil moisture darkening in SWIR (1450-1750 nm)
        if 1450.0 <= wl <= 1780.0:
            band_img -= 0.032 * pipe_mask

        # Add realistic sensor noise (higher in bad bands)
        noise_sigma = 0.065 if is_bad_band[b_idx] else 0.0035
        band_img = band_img + rng.normal(0.0, noise_sigma, size=(grid_size, grid_size))
        cube[b_idx] = np.clip(band_img, 0.002, 0.98).astype(np.float32)

    # 3. Ground Penetrating Radar (GPR) Survey Lines
    antenna_mhz = 400.0
    freq_ghz = antenna_mhz / 1000.0
    dielectric = 9.0  # typical moist loam soil -> v ~ 0.10 m/ns
    v_m_ns = SPEED_OF_LIGHT_M_NS / np.sqrt(dielectric)

    n_traces = 192  # 0.25 m trace spacing across 48 m
    x_positions = np.linspace(0.25, width_m - 0.25, n_traces, dtype=np.float64)
    n_samples = 160
    twt_ns = np.linspace(0.0, 60.0, n_samples, dtype=np.float64)

    # Survey lines every 4m from y=4 to y=44
    line_ys = np.linspace(4.0, height_m - 4.0, n_gpr_lines, dtype=np.float64)
    gpr_lines: list[dict[str, Any]] = []

    for idx, line_y in enumerate(line_ys):
        traces = np.zeros((n_traces, n_samples), dtype=np.float32)

        # Direct air + ground wave arrival near t = 4.5 ns
        direct_wave = 0.85 * _ricker(twt_ns, 4.5, freq_ghz)
        # Background soil horizon 1 (~1.2 m -> 24 ns) and horizon 2 (~2.1 m -> 42 ns)
        horizon1_t = 4.5 + 2.0 * (1.20 + 0.06 * np.sin(x_positions / 7.0 + line_y / 10.0)) / v_m_ns
        horizon2_t = 4.5 + 2.0 * (2.15 + 0.08 * np.cos(x_positions / 9.0)) / v_m_ns

        for tr_i, x_m in enumerate(x_positions):
            sig = direct_wave.copy()
            # Soil stratigraphy
            sig += 0.22 * _ricker(twt_ns, horizon1_t[tr_i], freq_ghz * 0.85)
            sig += 0.14 * _ricker(twt_ns, horizon2_t[tr_i], freq_ghz * 0.75)

            # Low-frequency wow drift (to be removed by Dewow stage)
            sig += 0.09 * np.sin(2.0 * np.pi * twt_ns / 110.0 + 0.3 * tr_i)

            # Contribution from Buried Metallic Pipe (nearest point on pipe segment at this x/y)
            # Parameterize pipe line by x: pipe_p1=(8,10), pipe_p2=(40,34) -> y = 10 + 0.75*(x - 8)
            if 6.0 <= x_m <= 42.0:
                y_pipe_at_x = 10.0 + 0.75 * (x_m - 8.0)
                dy_pipe = abs(line_y - y_pipe_at_x)
                # Also allow along-line hyperbola intersection around x_cross
                if 10.0 <= line_y <= 34.0:
                    x_cross = 8.0 + (line_y - 10.0) / 0.75
                    dx = abs(x_m - x_cross)
                    if dx <= 5.5:
                        t0_pipe = 4.5 + 2.0 * 1.05 / v_m_ns
                        t_hyp = np.sqrt(t0_pipe**2 + (2.0 * dx / v_m_ns) ** 2)
                        amp = 0.78 * np.exp(-0.5 * (dx / 1.8) ** 2)
                        sig += amp * _ricker(twt_ns, t_hyp, freq_ghz)
                        # Metallic ringing multiple
                        sig += 0.25 * amp * _ricker(twt_ns, t_hyp + 4.2, freq_ghz)
                elif dy_pipe < 2.0:
                    t0_pipe = 4.5 + 2.0 * np.hypot(1.05, dy_pipe) / v_m_ns
                    sig += 0.20 * _ricker(twt_ns, t0_pipe, freq_ghz)

            # Contribution from Subsurface Air Void (31, 16), radius 3.2 m, depth 1.60 m
            d_void_y = abs(line_y - void_center[1])
            if d_void_y <= 4.5:
                dx_void = x_m - void_center[0]
                r_eff = np.hypot(dx_void, d_void_y)
                if abs(dx_void) <= 6.0:
                    t0_void = 4.5 + 2.0 * np.hypot(1.60, d_void_y) / v_m_ns
                    t_void = np.sqrt(t0_void**2 + (2.0 * dx_void / v_m_ns) ** 2)
                    # Air void causes negative reflection coefficient (phase reversal!)
                    amp_void = -0.82 * np.exp(-0.5 * (r_eff / 2.6) ** 2)
                    sig += amp_void * _ricker(twt_ns, t_void, freq_ghz)
                    # Bottom of cavity reflection (~0.8m lower through air v_air=0.3 m/ns -> +5.3 ns)
                    sig += 0.36 * np.exp(-0.5 * (r_eff / 2.4) ** 2) * _ricker(
                        twt_ns, t_void + 5.2, freq_ghz * 0.9
                    )

            # Contribution from Disturbed Soil Trench (10..18, 32..36), depth 0.65 m
            if 31.0 <= line_y <= 37.0 and 9.5 <= x_m <= 18.5:
                t_trench = 4.5 + 2.0 * 0.65 / v_m_ns
                # Backfill scattering clutter
                sig += 0.32 * _ricker(twt_ns, t_trench, freq_ghz * 0.9)
                sig += rng.normal(0.0, 0.06, size=n_samples) * np.exp(
                    -0.5 * ((twt_ns - (t_trench + 4.0)) / 5.0) ** 2
                )

            # Exponential depth attenuation + receiver thermal noise
            atten = np.exp(-0.025 * np.maximum(twt_ns - 4.5, 0.0))
            sig = sig * atten + rng.normal(0.0, 0.022, size=n_samples)
            traces[tr_i] = sig.astype(np.float32)

        x_start_lon, y_start_lat = local_grid_to_wgs84(origin_lon, origin_lat, 0.25, float(line_y))
        x_end_lon, y_end_lat = local_grid_to_wgs84(
            origin_lon, origin_lat, width_m - 0.25, float(line_y)
        )

        gpr_lines.append(
            {
                "line_id": f"GPR-L{idx + 1:02d}",
                "y_m": float(line_y),
                "x_positions_m": x_positions.tolist(),
                "twt_ns": twt_ns.tolist(),
                "traces": traces,
                "start_lonlat": [x_start_lon, y_start_lat],
                "end_lonlat": [x_end_lon, y_end_lat],
            }
        )

    synth_meta = SyntheticMetadata(
        generator_name="terra_core.synth.generate_synthetic_survey",
        seed=seed,
        config={
            "site_name": site_name,
            "grid_size": grid_size,
            "n_bands": n_bands,
            "n_gpr_lines": n_gpr_lines,
            "antenna_mhz": antenna_mhz,
            "dielectric": dielectric,
        },
    )

    hsi_prov = ProvenanceRecord(
        artefact_id=f"synth-hsi-{seed}",
        origin=DataOrigin.SYNTHETIC,
        parent_ids=(),
        parameters={"bands": n_bands, "grid_size": grid_size},
        checksum=compute_sha256_bytes(cube.tobytes()),
        created_by="synthetic_generator",
        synthetic_meta=synth_meta,
    )

    gpr_bytes = b"".join(line["traces"].tobytes() for line in gpr_lines)
    gpr_prov = ProvenanceRecord(
        artefact_id=f"synth-gpr-{seed}",
        origin=DataOrigin.SYNTHETIC,
        parent_ids=(),
        parameters={"lines": n_gpr_lines, "antenna_mhz": antenna_mhz},
        checksum=compute_sha256_bytes(gpr_bytes),
        created_by="synthetic_generator",
        synthetic_meta=synth_meta,
    )

    return SyntheticSurveyBundle(
        site_name=site_name,
        seed=seed,
        origin_lon=origin_lon,
        origin_lat=origin_lat,
        crs=utm_crs,
        bbox=bbox,
        width_m=width_m,
        height_m=height_m,
        hsi_resolution_m=hsi_res_m,
        dem_m=dem.astype(np.float32),
        hsi_cube=cube,
        wavelengths_nm=wavelengths,
        fwhm_nm=fwhm,
        gpr_lines=gpr_lines,
        gpr_antenna_mhz=antenna_mhz,
        gpr_dielectric=dielectric,
        planted_targets=targets,
        hsi_provenance=hsi_prov,
        gpr_provenance=gpr_prov,
    )
