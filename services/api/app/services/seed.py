"""Seed default RBAC users (dev only) and honest Model Registry definitions."""

from __future__ import annotations

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_password
from app.db.models import ModelRegistryRecord, UserRecord


def seed_initial_data(db: Session) -> None:
    if settings.seed_demo_users and db.query(UserRecord).count() == 0:
        demo_users = [
            UserRecord(
                id="usr-admin-01",
                email="admin@terra.local",
                full_name="Dr. Elena Vance (Admin)",
                role="Administrator",
                clearance="RESTRICTED",
                password_hash=hash_password("terra-admin-dev"),
            ),
            UserRecord(
                id="usr-sci-01",
                email="scientist@terra.local",
                full_name="Dr. Marcus Thorne (Geophysicist)",
                role="Scientist",
                clearance="RESTRICTED",
                password_hash=hash_password("terra-sci-dev"),
            ),
            UserRecord(
                id="usr-analyst-01",
                email="analyst@terra.local",
                full_name="Aria Patel (GEOINT Analyst)",
                role="Analyst",
                clearance="RESTRICTED",
                password_hash=hash_password("terra-analyst-dev"),
            ),
            UserRecord(
                id="usr-rev-01",
                email="reviewer@terra.local",
                full_name="Col. Henrik Lindqvist (Reviewer)",
                role="Reviewer",
                clearance="UNCLASSIFIED",
                password_hash=hash_password("terra-rev-dev"),
            ),
        ]
        db.add_all(demo_users)
        db.commit()

    if db.query(ModelRegistryRecord).count() == 0:
        models = [
            ModelRegistryRecord(
                id="terra-rx-global-v1",
                name="Reed-Xiaoli Spectral Mahalanobis Detector",
                version="1.0.0",
                modality_scope="hsi_only",
                strategy="global_rx_regularized",
                description=(
                    "Regularized global Mahalanobis RX detector on bad-band-masked "
                    "reflectance with per-band explainability contributions."
                ),
                training_dataset_name="Unsupervised statistical background model (no training weights)",
                evaluation_json=None,  # Honest: no invented metrics
            ),
            ModelRegistryRecord(
                id="terra-gpr-hilbert-v1",
                name="GPR Hilbert Envelope & Coherence Scorer",
                version="1.0.0",
                modality_scope="gpr_only",
                strategy="hilbert_envelope_sec",
                description=(
                    "Dewow + Bandpass + Background Subtraction + SEC Gain + Hilbert "
                    "instantaneous amplitude anomaly scorer."
                ),
                training_dataset_name="Deterministic geophysical signal chain (no learned weights)",
                evaluation_json=None,
            ),
            ModelRegistryRecord(
                id="terra-fusion-logodds-v1",
                name="Reliability-Weighted Log-Odds Multimodal Fusion",
                version="1.0.0",
                modality_scope="joint_fusion",
                strategy="reliability_weighted_log_odds",
                description=(
                    "Inverse-variance epistemic fusion combining calibrated HSI RX "
                    "likelihoods with GPR envelope energy and concordance bonus."
                ),
                training_dataset_name="Unsupervised Bayesian/log-odds formulation; benchmarked only when labelled set provided",
                evaluation_json=None,
            ),
        ]
        db.add_all(models)
        db.commit()
