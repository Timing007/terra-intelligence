"""Multimodal HSI + GPR fusion engine, anomaly extraction, and honest evaluation."""

from .engine import (
    AnomalyCandidate,
    FusionResult,
    evaluate_against_ground_truth,
    run_fusion_engine,
)

__all__ = [
    "AnomalyCandidate",
    "FusionResult",
    "evaluate_against_ground_truth",
    "run_fusion_engine",
]
