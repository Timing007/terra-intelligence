"""Terra Core — Pure Python scientific core for Terra Intelligence."""

from .provenance import DataOrigin, ProvenanceRecord, SyntheticMetadata, propagate_origin

__all__ = [
    "DataOrigin",
    "ProvenanceRecord",
    "SyntheticMetadata",
    "propagate_origin",
]
__version__ = "0.1.0"
