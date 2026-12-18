"""GPR Laboratory endpoints: line browser, radargram chain, hyperbola fit, time-slice."""

from __future__ import annotations

from typing import Any

import numpy as np
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.errors import TerraDomainError
from app.core.security import Principal, get_current_principal
from app.db.models import DatasetRecord
from app.db.session import get_db
from app.schemas.api import GPRHyperbolaRequest, GPRProcessRequest
from app.services.pipeline_service import load_gpr_lines_from_dataset
from terra_core.gpr.pipeline import (
    GPRProcessingStage,
    compute_gpr_grid_anomaly,
    compute_hyperbola_curve,
    process_radargram,
)

router = APIRouter(prefix="/gpr", tags=["gpr"])


def _load_gpr_dataset(db: Session, dataset_id: str) -> tuple[DatasetRecord, list[dict[str, Any]]]:
    ds = db.query(DatasetRecord).filter(DatasetRecord.id == dataset_id).first()
    if not ds or ds.modality != "gpr":
        raise TerraDomainError(
            code="GPR_DATASET_NOT_FOUND",
            title="GPR Dataset Not Found",
            detail=f"No GPR dataset found with id '{dataset_id}'.",
            status_code=404,
        )
    return ds, load_gpr_lines_from_dataset(ds)


@router.get("/{dataset_id}/overview")
def gpr_overview(
    dataset_id: str,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> dict[str, Any]:
    ds, lines = _load_gpr_dataset(db, dataset_id)
    return {
        "dataset_id": ds.id,
        "name": ds.name,
        "origin": ds.origin,
        "antenna_mhz": ds.metadata_json.get("antenna_mhz", 400.0),
        "dielectric": ds.metadata_json.get("dielectric", 9.0),
        "width_m": ds.metadata_json.get("width_m", 48.0),
        "height_m": ds.metadata_json.get("height_m", 48.0),
        "qa": ds.qa_report_json,
        "lines": [
            {
                "index": idx,
                "line_id": l["line_id"],
                "y_m": l["y_m"],
                "trace_count": len(l["x_positions_m"]),
                "sample_count": len(l["twt_ns"]),
                "start_lonlat": l["start_lonlat"],
                "end_lonlat": l["end_lonlat"],
            }
            for idx, l in enumerate(lines)
        ],
    }


@router.post("/{dataset_id}/line/{line_idx}")
def gpr_process_line(
    dataset_id: str,
    line_idx: int,
    body: GPRProcessRequest,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> dict[str, Any]:
    ds, lines = _load_gpr_dataset(db, dataset_id)
    if line_idx < 0 or line_idx >= len(lines):
        raise TerraDomainError(
            code="GPR_LINE_OUT_OF_RANGE",
            title="GPR Line Out of Range",
            detail=f"Line index {line_idx} outside [0, {len(lines) - 1}].",
            status_code=400,
        )
    line = lines[line_idx]
    stages = None
    if body.stages:
        stages = [
            GPRProcessingStage(
                name=str(s["name"]),
                enabled=bool(s.get("enabled", True)),
                params=dict(s.get("params", {})),
            )
            for s in body.stages
        ]
    ant = float(ds.metadata_json.get("antenna_mhz", 400.0))
    res = process_radargram(
        np.asarray(line["traces"]),
        np.asarray(line["twt_ns"]),
        antenna_mhz=ant,
        dielectric=body.dielectric,
        stages=stages,
    )
    derived_origin = "synthetic" if ds.origin == "synthetic" else "derived"
    inferred_origin = "synthetic" if ds.origin == "synthetic" else "inferred"
    return {
        "dataset_id": ds.id,
        "line_id": line["line_id"],
        "y_m": line["y_m"],
        "raw_origin": ds.origin,
        "derived_origin": derived_origin,
        "inferred_origin": inferred_origin,
        "qa": res.qa.to_dict(),
        "x_positions_m": [round(float(x), 3) for x in line["x_positions_m"]],
        "twt_ns": [round(float(t), 3) for t in res.twt_ns],
        "depth_m": [round(float(d), 4) for d in res.depth_m],
        "raw_traces": np.round(res.raw_traces, 4).tolist(),
        "processed_traces": np.round(res.processed_traces, 4).tolist(),
        "envelope": np.round(res.envelope, 4).tolist(),
        "anomaly_energy_map": np.round(res.anomaly_energy_map, 3).tolist(),
        "inferred_regions": res.inferred_regions,
    }


@router.post("/hyperbola")
def gpr_hyperbola(body: GPRHyperbolaRequest) -> dict[str, Any]:
    return compute_hyperbola_curve(
        x_positions_m=body.x_positions_m,
        apex_x_m=body.apex_x_m,
        apex_twt_ns=body.apex_twt_ns,
        dielectric=body.dielectric,
    )


@router.get("/{dataset_id}/timeslice")
def gpr_timeslice(
    dataset_id: str,
    target_depth_m: float = Query(default=1.1, ge=0.1, le=10.0),
    dielectric: float = Query(default=9.0, ge=1.0, le=80.0),
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_current_principal),
) -> dict[str, Any]:
    ds, lines = _load_gpr_dataset(db, dataset_id)
    ant = float(ds.metadata_json.get("antenna_mhz", 400.0))
    w_m = float(ds.metadata_json.get("width_m", 48.0))
    h_m = float(ds.metadata_json.get("height_m", 48.0))

    # Extract amplitude slice at closest depth across lines and interpolate onto 48x48 grid
    line_ys: list[float] = []
    line_vals: list[np.ndarray] = []
    x_grid = (np.arange(48, dtype=np.float64) + 0.5) * (w_m / 48.0)

    for line in lines:
        res = process_radargram(
            np.asarray(line["traces"]),
            np.asarray(line["twt_ns"]),
            antenna_mhz=ant,
            dielectric=dielectric,
        )
        s_idx = int(np.argmin(np.abs(res.depth_m - target_depth_m)))
        s0, s1 = max(0, s_idx - 2), min(res.envelope.shape[1], s_idx + 3)
        slice_1d = np.mean(res.envelope[:, s0:s1], axis=1)
        line_ys.append(float(line["y_m"]))
        line_vals.append(np.interp(x_grid, np.asarray(line["x_positions_m"]), slice_1d))

    order = np.argsort(line_ys)
    sorted_y = np.asarray(line_ys)[order]
    mat = np.asarray(line_vals)[order]
    y_grid = (np.arange(48, dtype=np.float64) + 0.5) * (h_m / 48.0)
    grid = np.zeros((48, 48), dtype=np.float32)
    for c in range(48):
        grid[:, c] = np.interp(y_grid, sorted_y, mat[:, c])

    return {
        "dataset_id": ds.id,
        "origin": "synthetic" if ds.origin == "synthetic" else "derived",
        "target_depth_m": target_depth_m,
        "dielectric": dielectric,
        "grid": np.round(grid, 4).tolist(),
    }
