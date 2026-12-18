"""HSI Laboratory endpoints: bands, composites, spectra, PCA/MNF, indices, and RX anomalies."""

from __future__ import annotations

from typing import Any

import numpy as np
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.errors import TerraDomainError
from app.core.security import Principal, get_current_principal
from app.db.models import DatasetRecord
from app.db.session import get_db
from app.schemas.api import HSICompositeRequest, HSIRunRequest
from app.services.storage import storage
from terra_core.hsi.pipeline import (
    HSICorrectionStage,
    extract_pixel_spectrum,
    run_hsi_pipeline,
    validate_hsi_cube,
)

router = APIRouter(prefix="/hsi", tags=["hsi"])


def _load_hsi_dataset(db: Session, dataset_id: str) -> tuple[DatasetRecord, np.ndarray, np.ndarray, np.ndarray | None]:
    ds = db.query(DatasetRecord).filter(DatasetRecord.id == dataset_id).first()
    if not ds or ds.modality != "hsi":
        raise TerraDomainError(
            code="HSI_DATASET_NOT_FOUND",
            title="HSI Dataset Not Found",
            detail=f"No HSI dataset found with id '{dataset_id}'.",
            status_code=404,
        )
    arrs = storage.load_npz(ds.storage_key)
    cube = arrs["hsi_cube"]
    wl = arrs["wavelengths_nm"]
    fwhm = arrs.get("fwhm_nm")
    return ds, cube, wl, fwhm


@router.get("/{dataset_id}/overview")
def hsi_overview(
    dataset_id: str,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> dict[str, Any]:
    ds, cube, wl, fwhm = _load_hsi_dataset(db, dataset_id)
    qa = validate_hsi_cube(cube, wl)
    band_means = np.mean(cube, axis=(1, 2))
    band_stds = np.std(cube, axis=(1, 2))
    return {
        "dataset_id": ds.id,
        "name": ds.name,
        "origin": ds.origin,
        "shape": {"bands": int(cube.shape[0]), "rows": int(cube.shape[1]), "cols": int(cube.shape[2])},
        "wavelengths_nm": [round(float(x), 2) for x in wl],
        "fwhm_nm": [round(float(x), 2) for x in fwhm] if fwhm is not None else [],
        "band_means": [round(float(x), 5) for x in band_means],
        "band_stds": [round(float(x), 5) for x in band_stds],
        "qa": qa.to_dict(),
    }


@router.get("/{dataset_id}/band/{band_idx}")
def hsi_band_slice(
    dataset_id: str,
    band_idx: int,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> dict[str, Any]:
    ds, cube, wl, _ = _load_hsi_dataset(db, dataset_id)
    if band_idx < 0 or band_idx >= cube.shape[0]:
        raise TerraDomainError(
            code="HSI_BAND_OUT_OF_RANGE",
            title="Band Index Out of Range",
            detail=f"Band index {band_idx} outside [0, {cube.shape[0] - 1}].",
            status_code=400,
        )
    band = cube[band_idx]
    return {
        "dataset_id": ds.id,
        "origin": ds.origin,
        "band_idx": band_idx,
        "wavelength_nm": round(float(wl[band_idx]), 2),
        "min": round(float(np.min(band)), 5),
        "max": round(float(np.max(band)), 5),
        "matrix": np.round(band, 4).tolist(),
    }


@router.post("/{dataset_id}/composite")
def hsi_composite(
    dataset_id: str,
    body: HSICompositeRequest,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> dict[str, Any]:
    ds, cube, wl, _ = _load_hsi_dataset(db, dataset_id)
    b = cube.shape[0]
    for idx in (body.red_band, body.green_band, body.blue_band):
        if idx < 0 or idx >= b:
            raise TerraDomainError(
                code="HSI_BAND_OUT_OF_RANGE",
                title="Composite Band Out of Range",
                detail=f"Band {idx} outside [0, {b - 1}].",
                status_code=400,
            )

    def _stretch(arr: np.ndarray, pct: float) -> np.ndarray:
        lo = np.percentile(arr, pct)
        hi = np.percentile(arr, 100.0 - pct)
        return np.clip((arr - lo) / max(hi - lo, 1e-6), 0.0, 1.0)

    r = _stretch(cube[body.red_band], body.stretch_pct)
    g = _stretch(cube[body.green_band], body.stretch_pct)
    bl = _stretch(cube[body.blue_band], body.stretch_pct)
    rgb = (np.stack([r, g, bl], axis=-1) * 255).astype(np.uint8)
    return {
        "dataset_id": ds.id,
        "origin": ds.origin,
        "wavelengths_nm": {
            "red": round(float(wl[body.red_band]), 1),
            "green": round(float(wl[body.green_band]), 1),
            "blue": round(float(wl[body.blue_band]), 1),
        },
        "rows": int(cube.shape[1]),
        "cols": int(cube.shape[2]),
        "rgb": rgb.tolist(),
    }


@router.get("/{dataset_id}/spectrum")
def hsi_pixel_spectrum(
    dataset_id: str,
    row: int = Query(ge=0),
    col: int = Query(ge=0),
    radius: int = Query(default=0, ge=0, le=5),
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> dict[str, Any]:
    ds, cube, wl, _ = _load_hsi_dataset(db, dataset_id)
    res = extract_pixel_spectrum(cube, wl, row=row, col=col, radius=radius)
    res["origin"] = ds.origin
    return res


@router.post("/{dataset_id}/run")
def hsi_run_analysis(
    dataset_id: str,
    body: HSIRunRequest,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> dict[str, Any]:
    ds, cube, wl, _ = _load_hsi_dataset(db, dataset_id)
    stages = None
    if body.stages:
        stages = [
            HSICorrectionStage(
                name=str(s["name"]),
                enabled=bool(s.get("enabled", True)),
                params=dict(s.get("params", {})),
            )
            for s in body.stages
        ]
    res = run_hsi_pipeline(
        cube,
        wl,
        stages=stages,
        rx_mode=body.rx_mode,
        n_components=body.n_components,
    )
    derived_origin = "synthetic" if ds.origin == "synthetic" else "derived"
    inferred_origin = "synthetic" if ds.origin == "synthetic" else "inferred"
    return {
        "dataset_id": ds.id,
        "dataset_origin": ds.origin,
        "derived_origin": derived_origin,
        "inferred_origin": inferred_origin,
        "qa": res.qa.to_dict(),
        "good_wavelengths_nm": [round(float(x), 1) for x in res.good_wavelengths_nm],
        "pca_explained_variance_ratio": [round(x, 5) for x in res.pca_explained_variance_ratio],
        "mnf_eigenvalues": [round(x, 3) for x in res.mnf_eigenvalues],
        "pca_components": [np.round(res.pca_components[i], 4).tolist() for i in range(res.pca_components.shape[0])],
        "mnf_components": [np.round(res.mnf_components[i], 4).tolist() for i in range(res.mnf_components.shape[0])],
        "indices": {k: np.round(v, 4).tolist() for k, v in res.indices.items()},
        "rx_probability_map": np.round(res.rx_probability_map, 4).tolist(),
        "rx_band_contributions": [round(float(x), 5) for x in res.rx_band_contributions],
    }
