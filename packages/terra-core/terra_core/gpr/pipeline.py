"""
Ground Penetrating Radar (GPR) scientific processing pipeline.

Units are explicit everywhere: twt_ns (nanoseconds), depth_m (meters),
antenna_mhz (MHz), velocity_m_ns (m/ns).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Sequence

import numpy as np
from scipy.signal import butter, filtfilt, hilbert

SPEED_OF_LIGHT_M_NS = 0.299792458


@dataclass(frozen=True)
class GPRProcessingStage:
    name: str  # "dewow" | "time_zero" | "bandpass" | "background_removal" | "sec_gain"
    enabled: bool = True
    params: dict[str, Any] = field(default_factory=dict)


@dataclass
class GPRQAReport:
    trace_count: int
    sample_count: int
    twt_window_ns: float
    antenna_mhz: float
    dielectric: float
    velocity_m_ns: float
    trace_coverage_ratio: float
    clipped_sample_ratio: float
    warnings: list[str]
    qa_pass: bool

    def to_dict(self) -> dict[str, Any]:
        return {
            "trace_count": self.trace_count,
            "sample_count": self.sample_count,
            "twt_window_ns": round(self.twt_window_ns, 3),
            "antenna_mhz": round(self.antenna_mhz, 2),
            "dielectric": round(self.dielectric, 3),
            "velocity_m_ns": round(self.velocity_m_ns, 5),
            "trace_coverage_ratio": round(self.trace_coverage_ratio, 4),
            "clipped_sample_ratio": round(self.clipped_sample_ratio, 5),
            "warnings": self.warnings,
            "qa_pass": self.qa_pass,
        }


@dataclass
class GPRRadargramResult:
    qa: GPRQAReport
    raw_traces: np.ndarray  # (T, S)
    processed_traces: np.ndarray  # (T, S)
    envelope: np.ndarray  # (T, S)
    twt_ns: np.ndarray  # (S,)
    depth_m: np.ndarray  # (S,)
    anomaly_energy_map: np.ndarray  # (T, S) normalized [0, 1]
    inferred_regions: list[dict[str, Any]]  # INFERRED bounding boxes & peak depth


def dielectric_to_velocity(dielectric: float) -> float:
    """Convert relative dielectric permittivity eps_r (>= 1) to EM velocity in m/ns."""
    if dielectric < 1.0:
        raise ValueError(f"Dielectric permittivity must be >= 1.0, got {dielectric}")
    return float(SPEED_OF_LIGHT_M_NS / np.sqrt(dielectric))


def velocity_to_dielectric(velocity_m_ns: float) -> float:
    """Convert EM velocity (m/ns) to relative dielectric permittivity eps_r."""
    if velocity_m_ns <= 0.0 or velocity_m_ns > SPEED_OF_LIGHT_M_NS:
        raise ValueError(
            f"Velocity must be in (0, {SPEED_OF_LIGHT_M_NS:.4f}] m/ns, got {velocity_m_ns}"
        )
    return float((SPEED_OF_LIGHT_M_NS / velocity_m_ns) ** 2)


def validate_gpr_line(
    traces: np.ndarray,
    twt_ns: np.ndarray,
    antenna_mhz: float,
    dielectric: float = 9.0,
) -> GPRQAReport:
    """Validate GPR B-scan trace array, time window, antenna frequency, and dielectric."""
    if traces.ndim != 2:
        raise ValueError(f"Expected 2D GPR array (traces, samples), got shape {traces.shape}")
    t_cnt, s_cnt = traces.shape
    if twt_ns.shape[0] != s_cnt:
        raise ValueError(
            f"TWT axis length ({twt_ns.shape[0]}) does not match sample count ({s_cnt})"
        )
    if antenna_mhz <= 0.0:
        raise ValueError(f"Antenna frequency must be > 0 MHz, got {antenna_mhz}")
    velocity = dielectric_to_velocity(dielectric)
    twt_window = float(twt_ns[-1] - twt_ns[0])
    warnings: list[str] = []
    if twt_window <= 0.0:
        warnings.append("Non-positive TWT time window.")
    zero_traces = np.sum(np.all(np.abs(traces) < 1e-8, axis=1))
    coverage = 1.0 - float(zero_traces) / max(t_cnt, 1)
    if coverage < 0.95:
        warnings.append(f"{zero_traces} dead/zero traces detected.")

    max_abs = float(np.max(np.abs(traces))) + 1e-9
    clipped = float(np.mean(np.abs(traces) >= 0.999 * max_abs)) if max_abs > 0.9 else 0.0
    qa_pass = twt_window > 0.0 and coverage >= 0.85 and t_cnt >= 4 and s_cnt >= 16
    return GPRQAReport(
        trace_count=t_cnt,
        sample_count=s_cnt,
        twt_window_ns=twt_window,
        antenna_mhz=antenna_mhz,
        dielectric=dielectric,
        velocity_m_ns=velocity,
        trace_coverage_ratio=coverage,
        clipped_sample_ratio=clipped,
        warnings=warnings,
        qa_pass=qa_pass,
    )


def _detect_time_zero_sample(traces: np.ndarray) -> int:
    """Detect first-break air/ground wave peak index across mean trace energy."""
    mean_abs = np.mean(np.abs(traces), axis=0)
    search_end = max(5, min(len(mean_abs), len(mean_abs) // 4))
    return int(np.argmax(mean_abs[:search_end]))


def process_radargram(
    traces: np.ndarray,
    twt_ns: np.ndarray,
    antenna_mhz: float,
    dielectric: float = 9.0,
    stages: Sequence[GPRProcessingStage] | None = None,
) -> GPRRadargramResult:
    """
    Execute ordered reversible GPR processing chain on a B-scan line.
    """
    qa = validate_gpr_line(traces, twt_ns, antenna_mhz, dielectric)
    if stages is None:
        stages = [
            GPRProcessingStage("dewow", enabled=True, params={"window_samples": 25}),
            GPRProcessingStage("time_zero", enabled=True),
            GPRProcessingStage("bandpass", enabled=True, params={"low_mult": 0.35, "high_mult": 1.9}),
            GPRProcessingStage("background_removal", enabled=True),
            GPRProcessingStage("sec_gain", enabled=True, params={"alpha": 1.15, "beta": 0.025}),
        ]

    working = traces.astype(np.float64, copy=True)
    dt_ns = float(np.mean(np.diff(twt_ns)))
    t0_ns_offset = 0.0

    for stage in stages:
        if not stage.enabled:
            continue
        if stage.name == "dewow":
            win = max(5, int(stage.params.get("window_samples", 25)))
            if win % 2 == 0:
                win += 1
            kernel = np.ones(win, dtype=np.float64) / win
            # Subtract local moving average per trace
            padded = np.pad(working, ((0, 0), (win // 2, win // 2)), mode="edge")
            trend = np.apply_along_axis(lambda r: np.convolve(r, kernel, mode="valid"), 1, padded)
            working = working - trend
        elif stage.name == "time_zero":
            idx_t0 = int(stage.params.get("sample_index", _detect_time_zero_sample(working)))
            t0_ns_offset = float(twt_ns[min(idx_t0, len(twt_ns) - 1)])
            # Zero out samples above ground surface arrival
            if idx_t0 > 0:
                working[:, :idx_t0] = 0.0
        elif stage.name == "bandpass":
            fs_ghz = 1.0 / max(dt_ns, 1e-4)  # sampling freq in GHz
            nyq_ghz = 0.5 * fs_ghz
            fc_ghz = antenna_mhz / 1000.0
            low_ghz = max(0.02, fc_ghz * float(stage.params.get("low_mult", 0.35)))
            high_ghz = min(0.95 * nyq_ghz, fc_ghz * float(stage.params.get("high_mult", 1.9)))
            if low_ghz < high_ghz < nyq_ghz:
                b_coef, a_coef = butter(3, [low_ghz / nyq_ghz, high_ghz / nyq_ghz], btype="band")
                working = filtfilt(b_coef, a_coef, working, axis=1)
        elif stage.name == "background_removal":
            mean_trace = np.median(working, axis=0, keepdims=True)
            working = working - mean_trace
        elif stage.name == "sec_gain":
            alpha = float(stage.params.get("alpha", 1.15))
            beta = float(stage.params.get("beta", 0.025))
            t_rel = np.maximum(twt_ns - t0_ns_offset, 0.5)
            gain = np.power(t_rel / 2.0, alpha) * np.exp(beta * t_rel)
            gain = np.minimum(gain, 18.0)  # prevent extreme noise blowup
            working = working * gain[None, :]

    # Instantaneous Hilbert amplitude envelope
    analytic = hilbert(working, axis=1)
    envelope = np.abs(analytic).astype(np.float32)

    # Depth conversion
    velocity = dielectric_to_velocity(dielectric)
    depth_m = 0.5 * velocity * np.maximum(twt_ns - t0_ns_offset, 0.0)

    # Compute anomaly reflection energy map (suppressed in near-surface ringdown)
    depth_mask = (depth_m >= 0.25).astype(np.float64)
    local_energy = envelope.astype(np.float64) * depth_mask[None, :]
    valid_e = local_energy[:, depth_m >= 0.25]
    med_e = float(np.median(valid_e)) if valid_e.size > 0 else 1e-6
    mad_e = float(np.median(np.abs(valid_e - med_e))) * 1.4826 + 1e-6 if valid_e.size > 0 else 1e-6
    z_e = (local_energy - (med_e + 2.8 * mad_e)) / (2.2 * mad_e)
    anomaly_energy = 1.0 / (1.0 + np.exp(-np.clip(z_e, -10.0, 10.0)))

    # Extract discrete INFERRED reflection regions (connected-component-like peaks)
    inferred_regions: list[dict[str, Any]] = []
    high_mask = anomaly_energy >= 0.68
    if np.any(high_mask):
        # Cluster along trace axis into contiguous anomalous segments
        trace_has = np.any(high_mask, axis=1)
        in_seg = False
        seg_start = 0
        for ti, active in enumerate(trace_has):
            if active and not in_seg:
                in_seg = True
                seg_start = ti
            elif (not active or ti == len(trace_has) - 1) and in_seg:
                seg_end = ti if not active else ti + 1
                in_seg = False
                if seg_end - seg_start >= 3:
                    sub = anomaly_energy[seg_start:seg_end, :]
                    peak_flat = int(np.argmax(sub))
                    pt, ps = divmod(peak_flat, sub.shape[1])
                    s_indices = np.where(np.any(high_mask[seg_start:seg_end, :], axis=0))[0]
                    s_min, s_max = int(s_indices.min()), int(s_indices.max())
                    inferred_regions.append(
                        {
                            "region_id": f"GPR-INF-{len(inferred_regions) + 1:02d}",
                            "origin": "inferred",
                            "trace_start": int(seg_start),
                            "trace_end": int(seg_end - 1),
                            "sample_start": s_min,
                            "sample_end": s_max,
                            "peak_trace": int(seg_start + pt),
                            "peak_sample": int(ps),
                            "peak_twt_ns": round(float(twt_ns[ps]), 2),
                            "peak_depth_m": round(float(depth_m[ps]), 3),
                            "peak_score": round(float(sub[pt, ps]), 3),
                        }
                    )

    return GPRRadargramResult(
        qa=qa,
        raw_traces=traces.astype(np.float32),
        processed_traces=working.astype(np.float32),
        envelope=envelope,
        twt_ns=twt_ns.astype(np.float64),
        depth_m=depth_m.astype(np.float64),
        anomaly_energy_map=anomaly_energy.astype(np.float32),
        inferred_regions=inferred_regions,
    )


def compute_hyperbola_curve(
    x_positions_m: Sequence[float],
    apex_x_m: float,
    apex_twt_ns: float,
    dielectric: float,
) -> dict[str, Any]:
    """Compute theoretical GPR diffraction hyperbola t(x) = sqrt(t0^2 + (2*(x-x0)/v)^2)."""
    v = dielectric_to_velocity(dielectric)
    xs = np.asarray(x_positions_m, dtype=np.float64)
    twt_curve = np.sqrt(apex_twt_ns**2 + (2.0 * (xs - apex_x_m) / v) ** 2)
    return {
        "apex_x_m": float(apex_x_m),
        "apex_twt_ns": float(apex_twt_ns),
        "dielectric": float(dielectric),
        "velocity_m_ns": round(v, 5),
        "x_positions_m": [round(float(x), 3) for x in xs],
        "twt_ns": [round(float(t), 3) for t in twt_curve],
    }


def compute_gpr_grid_anomaly(
    gpr_lines: list[dict[str, Any]],
    grid_width_m: float,
    grid_height_m: float,
    grid_rows: int,
    grid_cols: int,
    antenna_mhz: float = 400.0,
    dielectric: float = 9.0,
    stages: Sequence[GPRProcessingStage] | None = None,
) -> dict[str, Any]:
    """
    Process all parallel GPR B-scan lines and interpolate subsurface anomaly energy
    plus peak reflection depth onto the co-registered 2D (grid_rows, grid_cols) survey grid.
    """
    line_results: list[dict[str, Any]] = []
    line_ys: list[float] = []
    line_energies: list[np.ndarray] = []
    line_peak_depths: list[np.ndarray] = []
    x_grid = (np.arange(grid_cols, dtype=np.float64) + 0.5) * (grid_width_m / grid_cols)

    for line in gpr_lines:
        twt_arr = np.asarray(line["twt_ns"], dtype=np.float64)
        traces_arr = np.asarray(line["traces"], dtype=np.float32)
        res = process_radargram(
            traces_arr,
            twt_arr,
            antenna_mhz=antenna_mhz,
            dielectric=dielectric,
            stages=stages,
        )
        # Collapse depth (excluding surface < 0.25m) to 1D max anomaly along line
        valid_depth = res.depth_m >= 0.25
        energy_sub = res.anomaly_energy_map[:, valid_depth]
        depths_sub = res.depth_m[valid_depth]
        max_energy_per_trace = np.max(energy_sub, axis=1)
        peak_idx_per_trace = np.argmax(energy_sub, axis=1)
        peak_depth_per_trace = depths_sub[peak_idx_per_trace]

        line_x = np.asarray(line["x_positions_m"], dtype=np.float64)
        interp_e = np.interp(x_grid, line_x, max_energy_per_trace)
        interp_d = np.interp(x_grid, line_x, peak_depth_per_trace)

        line_ys.append(float(line["y_m"]))
        line_energies.append(interp_e)
        line_peak_depths.append(interp_d)
        line_results.append(
            {
                "line_id": line["line_id"],
                "y_m": float(line["y_m"]),
                "qa": res.qa.to_dict(),
                "inferred_regions": res.inferred_regions,
            }
        )

    # Interpolate along Y across survey lines onto (grid_rows, grid_cols)
    order = np.argsort(line_ys)
    sorted_y = np.asarray(line_ys)[order]
    mat_e = np.asarray(line_energies)[order]  # (L, W)
    mat_d = np.asarray(line_peak_depths)[order]  # (L, W)

    y_grid = (np.arange(grid_rows, dtype=np.float64) + 0.5) * (grid_height_m / grid_rows)
    prob_grid = np.zeros((grid_rows, grid_cols), dtype=np.float32)
    depth_grid = np.zeros((grid_rows, grid_cols), dtype=np.float32)

    for c in range(grid_cols):
        prob_grid[:, c] = np.interp(y_grid, sorted_y, mat_e[:, c])
        depth_grid[:, c] = np.interp(y_grid, sorted_y, mat_d[:, c])

    # Distance to nearest GPR survey line (for uncertainty estimation)
    dist_to_line = np.min(np.abs(y_grid[:, None] - sorted_y[None, :]), axis=1)
    max_half_spacing = max(float(np.max(np.diff(sorted_y))) * 0.5, 1.0) if len(sorted_y) > 1 else 2.0
    interp_uncertainty_y = np.clip(dist_to_line / max_half_spacing, 0.05, 0.85)
    uncertainty_grid = np.repeat(interp_uncertainty_y[:, None], grid_cols, axis=1).astype(np.float32)

    return {
        "prob_grid": prob_grid,
        "depth_grid": depth_grid,
        "uncertainty_grid": uncertainty_grid,
        "line_summaries": line_results,
    }
