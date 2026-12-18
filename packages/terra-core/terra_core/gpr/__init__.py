"""Ground Penetrating Radar (GPR) processing, velocity/hyperbola fitting, and anomaly scoring."""

from .pipeline import (
    GPRProcessingStage,
    GPRQAReport,
    GPRRadargramResult,
    compute_gpr_grid_anomaly,
    compute_hyperbola_curve,
    dielectric_to_velocity,
    process_radargram,
    validate_gpr_line,
    velocity_to_dielectric,
)

__all__ = [
    "GPRProcessingStage",
    "GPRQAReport",
    "GPRRadargramResult",
    "compute_gpr_grid_anomaly",
    "compute_hyperbola_curve",
    "dielectric_to_velocity",
    "process_radargram",
    "validate_gpr_line",
    "velocity_to_dielectric",
]
