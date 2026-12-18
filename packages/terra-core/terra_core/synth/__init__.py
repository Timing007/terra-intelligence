"""Physically motivated, seeded synthetic HSI + GPR survey generator for Demo Mode."""

from .generator import (
    PlantedTarget,
    SyntheticSurveyBundle,
    generate_synthetic_survey,
)

__all__ = [
    "PlantedTarget",
    "SyntheticSurveyBundle",
    "generate_synthetic_survey",
]
