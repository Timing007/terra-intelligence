"""Data provenance and lineage model for all Terra Intelligence artefacts."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Iterable, Sequence


class DataOrigin(str, Enum):
    """Strict 4-state provenance classification (Section 0 Rule 2)."""

    MEASURED = "measured"
    DERIVED = "derived"
    INFERRED = "inferred"
    SYNTHETIC = "synthetic"


@dataclass(frozen=True)
class SyntheticMetadata:
    """Generator metadata required whenever origin == SYNTHETIC."""

    generator_name: str
    seed: int
    config: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "generator_name": self.generator_name,
            "seed": self.seed,
            "config": self.config,
        }


@dataclass(frozen=True)
class ProvenanceRecord:
    """Immutable provenance record attached to every dataset, layer, chart, and anomaly."""

    artefact_id: str
    origin: DataOrigin
    parent_ids: tuple[str, ...] = ()
    pipeline_version: str = "terra-core/0.1.0"
    parameters: dict[str, Any] = field(default_factory=dict)
    checksum: str = ""
    created_by: str = "system"
    created_at: str = field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )
    synthetic_meta: SyntheticMetadata | None = None

    @property
    def is_synthetic(self) -> bool:
        return self.origin == DataOrigin.SYNTHETIC or self.synthetic_meta is not None

    def to_dict(self) -> dict[str, Any]:
        return {
            "artefact_id": self.artefact_id,
            "origin": self.origin.value,
            "parent_ids": list(self.parent_ids),
            "pipeline_version": self.pipeline_version,
            "parameters": self.parameters,
            "checksum": self.checksum,
            "created_by": self.created_by,
            "created_at": self.created_at,
            "is_synthetic": self.is_synthetic,
            "synthetic_meta": self.synthetic_meta.to_dict() if self.synthetic_meta else None,
        }


def compute_sha256_bytes(data: bytes) -> str:
    """Compute SHA-256 hex digest of raw bytes."""
    return hashlib.sha256(data).hexdigest()


def compute_sha256_json(payload: Any) -> str:
    """Compute deterministic SHA-256 hex digest for JSON-serializable metadata."""
    encoded = json.dumps(payload, sort_keys=True, default=str).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def propagate_origin(
    parents: Sequence[ProvenanceRecord],
    target_origin: DataOrigin,
) -> tuple[DataOrigin, SyntheticMetadata | None]:
    """
    Propagate synthetic taint across the lineage DAG.

    Non-negotiable rule: if any ancestor is SYNTHETIC, the child remains SYNTHETIC
    (never stripped or laundered to MEASURED/DERIVED/INFERRED without watermark),
    retaining the upstream SyntheticMetadata.
    """
    for parent in parents:
        if parent.is_synthetic:
            return DataOrigin.SYNTHETIC, parent.synthetic_meta
    return target_origin, None


def any_synthetic(records: Iterable[ProvenanceRecord]) -> bool:
    """Return True if any provenance record in an export/report is synthetic."""
    return any(r.is_synthetic for r in records)
