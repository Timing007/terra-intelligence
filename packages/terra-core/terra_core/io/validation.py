"""
Safe ingestion and structured FileValidationReport (Section 5.4).

Enforces magic-byte & extension checks, path-traversal prevention,
allow_pickle=False for NumPy payloads, CRS & unit sanity checks.
"""

from __future__ import annotations

import io
import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

from terra_core.geo.crs import validate_crs
from terra_core.provenance import compute_sha256_bytes

ALLOWED_EXTENSIONS = {".npz", ".npy", ".json", ".geojson", ".hdr", ".tif", ".tiff", ".dzt"}
MAX_UPLOAD_BYTES_DEFAULT = 250 * 1024 * 1024  # 250 MB configurable cap


@dataclass
class FileValidationReport:
    filename: str
    detected_format: str
    modality_hint: str  # "hsi" | "gpr" | "vector" | "unknown"
    size_bytes: int
    checksum_sha256: str
    valid: bool
    quarantined: bool
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    suggestions: list[str] = field(default_factory=list)
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "filename": self.filename,
            "detected_format": self.detected_format,
            "modality_hint": self.modality_hint,
            "size_bytes": self.size_bytes,
            "checksum_sha256": self.checksum_sha256,
            "valid": self.valid,
            "quarantined": self.quarantined,
            "errors": self.errors,
            "warnings": self.warnings,
            "suggestions": self.suggestions,
            "metadata": self.metadata,
        }


def safe_resolve_path(base_dir: Path, untrusted_rel_path: str) -> Path:
    """Prevent path traversal outside base_dir."""
    resolved_base = base_dir.resolve()
    candidate = (resolved_base / untrusted_rel_path).resolve()
    if resolved_base not in candidate.parents and candidate != resolved_base:
        raise ValueError(f"Path traversal rejected for '{untrusted_rel_path}'")
    return candidate


def safe_load_npz_or_npy(raw_bytes: bytes) -> dict[str, np.ndarray]:
    """Load NumPy .npy or .npz strictly with allow_pickle=False."""
    buf = io.BytesIO(raw_bytes)
    # Check ZIP magic for .npz vs NUMPY magic for .npy
    if raw_bytes.startswith(b"PK\x03\x04"):
        with np.load(buf, allow_pickle=False) as archive:
            return {k: archive[k] for k in archive.files}
    if raw_bytes.startswith(b"\x93NUMPY"):
        arr = np.load(buf, allow_pickle=False)
        return {"data": arr}
    raise ValueError("Invalid NumPy magic bytes; expected .npy or .npz archive.")


def validate_uploaded_file(
    filename: str,
    raw_bytes: bytes,
    declared_crs: str | None = None,
    max_bytes: int = MAX_UPLOAD_BYTES_DEFAULT,
) -> FileValidationReport:
    """
    Validate uploaded sensor file and produce a structured FileValidationReport.
    Invalid files are marked quarantined=True and never processed.
    """
    errors: list[str] = []
    warnings: list[str] = []
    suggestions: list[str] = []
    meta: dict[str, Any] = {}

    clean_name = Path(filename).name
    ext = Path(clean_name).suffix.lower()
    size = len(raw_bytes)
    checksum = compute_sha256_bytes(raw_bytes)
    detected_format = "unknown"
    modality_hint = "unknown"

    if size == 0:
        errors.append("Uploaded file is empty (0 bytes).")
    if size > max_bytes:
        errors.append(f"File size ({size} bytes) exceeds maximum limit ({max_bytes} bytes).")

    if ext not in ALLOWED_EXTENSIONS:
        errors.append(f"Unsupported file extension '{ext}'. Allowed: {sorted(ALLOWED_EXTENSIONS)}")
        suggestions.append("Convert HSI cubes to NPZ/GeoTIFF or GPR profiles to NPZ/DZT/JSON.")

    if declared_crs:
        try:
            validate_crs(declared_crs)
            meta["crs"] = declared_crs
        except ValueError as exc:
            errors.append(f"DATASET_CRS_INVALID: {exc}")
            suggestions.append("Provide a valid EPSG code such as EPSG:4326 or EPSG:32630.")

    # Magic byte & schema inspection
    if not errors:
        if ext in (".npz", ".npy"):
            try:
                arrays = safe_load_npz_or_npy(raw_bytes)
                detected_format = "numpy_npz" if ext == ".npz" else "numpy_npy"
                meta["keys"] = list(arrays.keys())
                if "hsi_cube" in arrays or "cube" in arrays:
                    modality_hint = "hsi"
                    cube = arrays.get("hsi_cube", arrays.get("cube"))
                    if cube is not None and cube.ndim != 3:
                        errors.append(f"HSI cube must be 3D (B, H, W); got {cube.shape}")
                    if "wavelengths_nm" not in arrays:
                        warnings.append("Missing 'wavelengths_nm' array; default indices assumed.")
                        suggestions.append("Include 'wavelengths_nm' (in nm, monotonically increasing).")
                    else:
                        wl = arrays["wavelengths_nm"]
                        if not np.all(np.diff(wl) > 0):
                            errors.append("HSI 'wavelengths_nm' must be strictly monotonic.")
                elif "traces" in arrays:
                    modality_hint = "gpr"
                    traces = arrays["traces"]
                    if traces.ndim != 2:
                        errors.append(f"GPR traces must be 2D (traces, samples); got {traces.shape}")
                    if "twt_ns" not in arrays:
                        errors.append("GPR upload requires 'twt_ns' two-way travel time vector.")
                        suggestions.append("Add 'twt_ns' array in nanoseconds matching trace samples.")
                    if "antenna_mhz" not in arrays:
                        warnings.append("Missing 'antenna_mhz'; defaulting to 400 MHz.")
                else:
                    warnings.append("NumPy archive lacks explicit 'hsi_cube' or 'traces' key.")
            except Exception as exc:
                errors.append(f"Unsafe or corrupted NumPy payload (allow_pickle=False): {exc}")
        elif ext in (".json", ".geojson"):
            try:
                parsed = json.loads(raw_bytes.decode("utf-8"))
                detected_format = "geojson" if parsed.get("type") in ("FeatureCollection", "Feature") else "json"
                if "traces" in parsed and "twt_ns" in parsed:
                    modality_hint = "gpr"
                elif "wavelengths_nm" in parsed and "cube" in parsed:
                    modality_hint = "hsi"
                else:
                    modality_hint = "vector"
            except Exception as exc:
                errors.append(f"Malformed JSON/GeoJSON payload: {exc}")
        elif ext in (".tif", ".tiff"):
            if raw_bytes[:4] in (b"II*\x00", b"MM\x00*", b"II+\x00", b"MM\x00+"):
                detected_format = "geotiff"
                modality_hint = "hsi"
                if not declared_crs:
                    warnings.append("No external CRS passed; GeoTIFF internal CRS tag will be inspected.")
            else:
                errors.append("Invalid TIFF magic bytes.")
        elif ext == ".dzt":
            detected_format = "gssi_dzt"
            modality_hint = "gpr"
            if size < 1024:
                errors.append("DZT file smaller than standard 1024-byte GSSI header.")
        elif ext == ".hdr":
            detected_format = "envi_header"
            modality_hint = "hsi"

    valid = len(errors) == 0
    return FileValidationReport(
        filename=clean_name,
        detected_format=detected_format,
        modality_hint=modality_hint,
        size_bytes=size,
        checksum_sha256=checksum,
        valid=valid,
        quarantined=not valid,
        errors=errors,
        warnings=warnings,
        suggestions=suggestions,
        metadata=meta,
    )
