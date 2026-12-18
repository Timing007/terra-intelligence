"""Business logic orchestrating terra-core pipelines, DB persistence, and storage."""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any

import numpy as np
from sqlalchemy.orm import Session

from app.db.models import (
    AnalysisRunRecord,
    AnomalyRecord,
    DatasetRecord,
    ModelRegistryRecord,
    ProjectRecord,
    ReportRecord,
)
from app.db import session as db_session
from app.jobs.runner import job_broker
from app.services.storage import storage
from terra_core.fusion.engine import evaluate_against_ground_truth, run_fusion_engine
from terra_core.gpr.pipeline import GPRProcessingStage, compute_gpr_grid_anomaly
from terra_core.hsi.pipeline import HSICorrectionStage, run_hsi_pipeline, validate_hsi_cube
from terra_core.io.export import (
    SYNTHETIC_WATERMARK_TEXT,
    export_anomalies_csv,
    export_anomalies_geojson,
    export_intelligence_pdf,
)
from terra_core.provenance import (
    DataOrigin,
    ProvenanceRecord,
    SyntheticMetadata,
    compute_sha256_bytes,
    compute_sha256_json,
    propagate_origin,
)
from terra_core.synth.generator import generate_synthetic_survey


def _prov_from_dict(d: dict[str, Any]) -> ProvenanceRecord:
    sm = d.get("synthetic_meta")
    return ProvenanceRecord(
        artefact_id=d["artefact_id"],
        origin=DataOrigin(d["origin"]),
        parent_ids=tuple(d.get("parent_ids", [])),
        pipeline_version=d.get("pipeline_version", "terra-core/0.1.0"),
        parameters=d.get("parameters", {}),
        checksum=d.get("checksum", ""),
        created_by=d.get("created_by", "system"),
        created_at=d.get("created_at", ""),
        synthetic_meta=(
            SyntheticMetadata(
                generator_name=sm["generator_name"],
                seed=sm["seed"],
                config=sm.get("config", {}),
            )
            if sm
            else None
        ),
    )


def run_demo_seed_job(job_id: str, project_id: str, seed: int, actor: str) -> None:
    """Generate seeded synthetic HSI + GPR + DEM project and run initial fusion pipeline."""
    db = db_session.SessionLocal()
    try:
        job_broker.update_job(
            job_id,
            progress=15,
            stage_name="Generating synthetic HSI & GPR survey",
            log_line=f"Running seeded SyntheticSurveyGenerator (seed={seed})",
        )
        bundle = generate_synthetic_survey(seed=seed)

        project = db.query(ProjectRecord).filter(ProjectRecord.id == project_id).first()
        if not project:
            raise ValueError("Project not found")
        project.bbox_json = bundle.bbox.to_dict()
        project.crs = bundle.crs
        project.is_demo = True
        project.demo_seed = seed

        # Store HSI NPZ
        hsi_id = str(uuid.uuid4())
        hsi_key = f"projects/{project_id}/datasets/{hsi_id}_hsi.npz"
        _, hsi_chk, hsi_size = storage.save_npz(
            hsi_key,
            hsi_cube=bundle.hsi_cube,
            wavelengths_nm=bundle.wavelengths_nm,
            fwhm_nm=bundle.fwhm_nm,
            dem_m=bundle.dem_m,
        )
        hsi_qa = validate_hsi_cube(bundle.hsi_cube, bundle.wavelengths_nm).to_dict()
        hsi_prov = bundle.hsi_provenance.to_dict()  # type: ignore[union-attr]
        hsi_ds = DatasetRecord(
            id=hsi_id,
            project_id=project_id,
            name=f"{bundle.site_name} — HSI Cube (60 bands)",
            modality="hsi",
            origin=DataOrigin.SYNTHETIC.value,
            handling_marking="UNCLASSIFIED",
            crs=bundle.crs,
            version=1,
            status="ready",
            storage_key=hsi_key,
            checksum_sha256=hsi_chk,
            size_bytes=hsi_size,
            bbox_json=bundle.bbox.to_dict(),
            qa_report_json=hsi_qa,
            provenance_json=hsi_prov,
            metadata_json={
                "origin_lon": bundle.origin_lon,
                "origin_lat": bundle.origin_lat,
                "width_m": bundle.width_m,
                "height_m": bundle.height_m,
                "resolution_m": bundle.hsi_resolution_m,
                "band_count": int(bundle.hsi_cube.shape[0]),
                "rows": int(bundle.hsi_cube.shape[1]),
                "cols": int(bundle.hsi_cube.shape[2]),
                "planted_targets": [t.to_dict() for t in bundle.planted_targets],
            },
            created_by=actor,
        )
        db.add(hsi_ds)

        # Store GPR NPZ (packed lines)
        job_broker.update_job(
            job_id,
            progress=40,
            stage_name="Archiving synthetic GPR survey lines",
            log_line=f"Saving {len(bundle.gpr_lines)} GPR B-scan profiles (400 MHz)",
        )
        gpr_id = str(uuid.uuid4())
        gpr_key = f"projects/{project_id}/datasets/{gpr_id}_gpr.npz"
        traces_stack = np.stack([np.asarray(l["traces"]) for l in bundle.gpr_lines], axis=0)
        line_ys = np.asarray([l["y_m"] for l in bundle.gpr_lines], dtype=np.float64)
        x_pos = np.asarray(bundle.gpr_lines[0]["x_positions_m"], dtype=np.float64)
        twt_ns = np.asarray(bundle.gpr_lines[0]["twt_ns"], dtype=np.float64)
        line_ids = np.asarray([l["line_id"] for l in bundle.gpr_lines])

        _, gpr_chk, gpr_size = storage.save_npz(
            gpr_key,
            traces_stack=traces_stack,
            line_ys=line_ys,
            x_positions_m=x_pos,
            twt_ns=twt_ns,
            line_ids=line_ids,
        )
        gpr_prov = bundle.gpr_provenance.to_dict()  # type: ignore[union-attr]
        gpr_ds = DatasetRecord(
            id=gpr_id,
            project_id=project_id,
            name=f"{bundle.site_name} — GPR Grid ({len(bundle.gpr_lines)} lines @ 400 MHz)",
            modality="gpr",
            origin=DataOrigin.SYNTHETIC.value,
            handling_marking="UNCLASSIFIED",
            crs=bundle.crs,
            version=1,
            status="ready",
            storage_key=gpr_key,
            checksum_sha256=gpr_chk,
            size_bytes=gpr_size,
            bbox_json=bundle.bbox.to_dict(),
            qa_report_json={
                "line_count": len(bundle.gpr_lines),
                "traces_per_line": int(traces_stack.shape[1]),
                "samples_per_trace": int(traces_stack.shape[2]),
                "antenna_mhz": bundle.gpr_antenna_mhz,
                "dielectric": bundle.gpr_dielectric,
                "trace_coverage_ratio": 1.0,
                "qa_pass": True,
            },
            provenance_json=gpr_prov,
            metadata_json={
                "origin_lon": bundle.origin_lon,
                "origin_lat": bundle.origin_lat,
                "width_m": bundle.width_m,
                "height_m": bundle.height_m,
                "antenna_mhz": bundle.gpr_antenna_mhz,
                "dielectric": bundle.gpr_dielectric,
                "line_count": len(bundle.gpr_lines),
                "lines_meta": [
                    {
                        "line_id": l["line_id"],
                        "y_m": l["y_m"],
                        "start_lonlat": l["start_lonlat"],
                        "end_lonlat": l["end_lonlat"],
                    }
                    for l in bundle.gpr_lines
                ],
            },
            created_by=actor,
        )
        db.add(gpr_ds)
        db.commit()

        # Run initial joint fusion
        job_broker.update_job(
            job_id,
            progress=65,
            stage_name="Running initial Joint HSI + GPR Fusion",
            log_line="Computing RX spectral anomaly, GPR Hilbert envelope, and log-odds fusion",
        )
        run_id = execute_fusion_pipeline(
            db=db,
            project_id=project_id,
            mode="joint_fusion",
            model_id="terra-fusion-logodds-v1",
            hsi_dataset_id=hsi_id,
            gpr_dataset_id=gpr_id,
            threshold=0.55,
            actor=actor,
            job_id=job_id,
        )

        job_broker.update_job(
            job_id,
            status="succeeded",
            progress=100,
            stage_name="Demo workspace ready",
            log_line=f"Demo project seeded with HSI ({hsi_id}), GPR ({gpr_id}), Fusion ({run_id})",
            result={
                "project_id": project_id,
                "hsi_dataset_id": hsi_id,
                "gpr_dataset_id": gpr_id,
                "analysis_run_id": run_id,
            },
        )
    finally:
        db.close()


def load_gpr_lines_from_dataset(ds: DatasetRecord) -> list[dict[str, Any]]:
    arrs = storage.load_npz(ds.storage_key)
    traces_stack = arrs["traces_stack"]
    line_ys = arrs["line_ys"]
    x_pos = arrs["x_positions_m"]
    twt_ns = arrs["twt_ns"]
    line_ids = arrs["line_ids"]
    lines_meta = ds.metadata_json.get("lines_meta", [])
    lines: list[dict[str, Any]] = []
    for i in range(traces_stack.shape[0]):
        meta_i = lines_meta[i] if i < len(lines_meta) else {}
        lines.append(
            {
                "line_id": str(line_ids[i]),
                "y_m": float(line_ys[i]),
                "x_positions_m": x_pos.tolist(),
                "twt_ns": twt_ns.tolist(),
                "traces": traces_stack[i],
                "start_lonlat": meta_i.get("start_lonlat", [0.0, 0.0]),
                "end_lonlat": meta_i.get("end_lonlat", [0.0, 0.0]),
            }
        )
    return lines


def execute_fusion_pipeline(
    db: Session,
    project_id: str,
    mode: str,
    model_id: str,
    hsi_dataset_id: str | None,
    gpr_dataset_id: str | None,
    threshold: float = 0.56,
    rx_mode: str = "global",
    dielectric: float | None = None,
    actor: str = "system",
    job_id: str | None = None,
) -> str:
    """Execute HSI-only, GPR-only, or Joint Fusion and persist run + anomaly records."""
    parents: list[ProvenanceRecord] = []
    hsi_ds = db.query(DatasetRecord).filter(DatasetRecord.id == hsi_dataset_id).first() if hsi_dataset_id else None
    gpr_ds = db.query(DatasetRecord).filter(DatasetRecord.id == gpr_dataset_id).first() if gpr_dataset_id else None

    hsi_prob = None
    hsi_unc = None
    hsi_wl = None
    hsi_contrib = None
    hsi_indices = None
    planted_targets = None
    origin_lon = -1.8262
    origin_lat = 51.1789
    cell_size_m = 1.0
    grid_rows, grid_cols = 48, 48
    width_m, height_m = 48.0, 48.0

    if hsi_ds:
        parents.append(_prov_from_dict(hsi_ds.provenance_json))
        hsi_arrs = storage.load_npz(hsi_ds.storage_key)
        cube = hsi_arrs["hsi_cube"]
        wl = hsi_arrs["wavelengths_nm"]
        hsi_res = run_hsi_pipeline(cube, wl, rx_mode=rx_mode)
        hsi_prob = hsi_res.rx_probability_map
        hsi_unc = np.full(hsi_prob.shape, 0.14 + 0.3 * hsi_res.qa.bad_band_ratio, dtype=np.float32)
        hsi_wl = hsi_res.good_wavelengths_nm
        hsi_contrib = hsi_res.rx_band_contributions
        hsi_indices = hsi_res.indices
        grid_rows, grid_cols = hsi_prob.shape
        meta = hsi_ds.metadata_json
        origin_lon = float(meta.get("origin_lon", origin_lon))
        origin_lat = float(meta.get("origin_lat", origin_lat))
        cell_size_m = float(meta.get("resolution_m", cell_size_m))
        width_m = float(meta.get("width_m", grid_cols * cell_size_m))
        height_m = float(meta.get("height_m", grid_rows * cell_size_m))
        planted_targets = meta.get("planted_targets")

    gpr_prob = None
    gpr_unc = None
    gpr_depth = None
    if gpr_ds:
        parents.append(_prov_from_dict(gpr_ds.provenance_json))
        meta = gpr_ds.metadata_json
        origin_lon = float(meta.get("origin_lon", origin_lon))
        origin_lat = float(meta.get("origin_lat", origin_lat))
        width_m = float(meta.get("width_m", width_m))
        height_m = float(meta.get("height_m", height_m))
        lines = load_gpr_lines_from_dataset(gpr_ds)
        eps = dielectric or float(meta.get("dielectric", 9.0))
        ant = float(meta.get("antenna_mhz", 400.0))
        gpr_grid = compute_gpr_grid_anomaly(
            lines,
            grid_width_m=width_m,
            grid_height_m=height_m,
            grid_rows=grid_rows,
            grid_cols=grid_cols,
            antenna_mhz=ant,
            dielectric=eps,
        )
        gpr_prob = gpr_grid["prob_grid"]
        gpr_unc = gpr_grid["uncertainty_grid"]
        gpr_depth = gpr_grid["depth_grid"]

    out_origin, synth_meta = propagate_origin(parents, DataOrigin.INFERRED)
    fusion_res = run_fusion_engine(
        mode=mode,
        origin_lon=origin_lon,
        origin_lat=origin_lat,
        cell_size_m=cell_size_m,
        hsi_prob_map=hsi_prob,
        hsi_uncertainty_map=hsi_unc,
        hsi_wavelengths_nm=hsi_wl,
        hsi_band_contributions=hsi_contrib,
        hsi_indices=hsi_indices,
        gpr_prob_map=gpr_prob,
        gpr_uncertainty_map=gpr_unc,
        gpr_depth_map=gpr_depth,
        threshold=threshold,
        origin_tag=out_origin.value,
    )

    eval_metrics: dict[str, Any] | None = None
    if planted_targets:
        eval_metrics = evaluate_against_ground_truth(
            fusion_res.probability_map,
            planted_targets,
            cell_size_m=cell_size_m,
            dataset_name=f"Synthetic Benchmark ({hsi_ds.name if hsi_ds else 'Demo'})",
            origin=out_origin.value,
            threshold=threshold,
        )
        # Update model registry entry only with explicitly labelled evaluation reference
        mod_rec = db.query(ModelRegistryRecord).filter(ModelRegistryRecord.id == model_id).first()
        if mod_rec:
            mod_rec.evaluation_json = eval_metrics

    run_id = str(uuid.uuid4())
    run_key = f"projects/{project_id}/runs/{run_id}_fusion.npz"
    _, chk, _ = storage.save_npz(
        run_key,
        probability_map=fusion_res.probability_map,
        uncertainty_map=fusion_res.uncertainty_map,
        agreement_map=fusion_res.agreement_map,
        hsi_contribution_map=fusion_res.hsi_contribution_map,
        gpr_contribution_map=fusion_res.gpr_contribution_map,
        hsi_probability_map=hsi_prob if hsi_prob is not None else np.zeros_like(fusion_res.probability_map),
        gpr_probability_map=gpr_prob if gpr_prob is not None else np.zeros_like(fusion_res.probability_map),
        gpr_depth_map=gpr_depth if gpr_depth is not None else np.zeros_like(fusion_res.probability_map),
    )

    prov = ProvenanceRecord(
        artefact_id=run_id,
        origin=out_origin,
        parent_ids=tuple(p.artefact_id for p in parents),
        parameters={"mode": mode, "model_id": model_id, "threshold": threshold, "rx_mode": rx_mode},
        checksum=chk,
        created_by=actor,
        synthetic_meta=synth_meta,
    )

    run_rec = AnalysisRunRecord(
        id=run_id,
        project_id=project_id,
        job_id=job_id,
        mode=mode,
        model_id=model_id,
        hsi_dataset_id=hsi_dataset_id,
        gpr_dataset_id=gpr_dataset_id,
        origin=out_origin.value,
        storage_key=run_key,
        provenance_json=prov.to_dict(),
        evaluation_json=eval_metrics,
        summary_json={
            "anomaly_count": len(fusion_res.candidates),
            "max_probability": round(float(np.max(fusion_res.probability_map)), 4),
            "mean_uncertainty": round(float(np.mean(fusion_res.uncertainty_map)), 4),
            "grid_rows": grid_rows,
            "grid_cols": grid_cols,
            "origin_lon": origin_lon,
            "origin_lat": origin_lat,
            "cell_size_m": cell_size_m,
        },
        created_by=actor,
    )
    db.add(run_rec)

    for idx, cand in enumerate(fusion_res.candidates):
        anom_prov = ProvenanceRecord(
            artefact_id=f"{run_id}:{cand.anomaly_code}",
            origin=out_origin,
            parent_ids=(run_id,),
            parameters={"threshold": threshold},
            checksum=compute_sha256_json(cand.to_dict()),
            created_by=actor,
            synthetic_meta=synth_meta,
        )
        anom = AnomalyRecord(
            project_id=project_id,
            analysis_run_id=run_id,
            anomaly_code=f"{cand.anomaly_code}-{run_id[:4].upper()}",
            origin=out_origin.value,
            centroid_lon=cand.centroid_lon,
            centroid_lat=cand.centroid_lat,
            local_x_m=cand.local_x_m,
            local_y_m=cand.local_y_m,
            area_m2=cand.area_m2,
            depth_min_m=cand.depth_min_m,
            depth_max_m=cand.depth_max_m,
            fusion_confidence=cand.fusion_confidence,
            uncertainty=cand.uncertainty,
            modality_agreement=cand.modality_agreement,
            hsi_contribution=cand.hsi_contribution,
            gpr_contribution=cand.gpr_contribution,
            classification_hypothesis=cand.classification_hypothesis,
            validation_status="unreviewed",
            polygon_geojson=cand.polygon_geojson,
            explainability_json=cand.explainability,
            provenance_json=anom_prov.to_dict(),
            assigned_analyst=actor,
        )
        db.add(anom)

    db.commit()
    return run_id


def create_intelligence_report(
    db: Session,
    project: ProjectRecord,
    title: str,
    anomaly_ids: list[str],
    summary_notes: str,
    actor: str,
) -> ReportRecord:
    anomalies = (
        db.query(AnomalyRecord)
        .filter(AnomalyRecord.project_id == project.id, AnomalyRecord.id.in_(anomaly_ids))
        .all()
        if anomaly_ids
        else db.query(AnomalyRecord).filter(AnomalyRecord.project_id == project.id).all()
    )

    anom_dicts: list[dict[str, Any]] = []
    provs: list[ProvenanceRecord] = []
    eval_metrics = None
    seen_runs: set[str] = set()

    for a in anomalies:
        anom_dicts.append(
            {
                "anomaly_code": a.anomaly_code,
                "origin": a.origin,
                "centroid_lon": a.centroid_lon,
                "centroid_lat": a.centroid_lat,
                "area_m2": a.area_m2,
                "depth_min_m": a.depth_min_m,
                "depth_max_m": a.depth_max_m,
                "fusion_confidence": a.fusion_confidence,
                "uncertainty": a.uncertainty,
                "modality_agreement": a.modality_agreement,
                "classification_hypothesis": a.classification_hypothesis,
                "validation_status": a.validation_status,
                "polygon_geojson": a.polygon_geojson,
            }
        )
        if a.provenance_json:
            provs.append(_prov_from_dict(a.provenance_json))
        if a.analysis_run_id not in seen_runs:
            seen_runs.add(a.analysis_run_id)
            run = db.query(AnalysisRunRecord).filter(AnalysisRunRecord.id == a.analysis_run_id).first()
            if run and run.evaluation_json:
                eval_metrics = run.evaluation_json

    is_synth = any(p.is_synthetic for p in provs) or project.is_demo
    if not provs and project.is_demo:
        provs.append(
            ProvenanceRecord(
                artefact_id=f"project:{project.id}",
                origin=DataOrigin.SYNTHETIC,
                synthetic_meta=SyntheticMetadata("demo_project", project.demo_seed or 42),
            )
        )

    pdf_bytes = export_intelligence_pdf(
        report_title=title,
        project_name=project.name,
        analyst_name=actor,
        anomalies=anom_dicts,
        provenances=provs,
        summary_notes=summary_notes,
        evaluation_metrics=eval_metrics,
    )
    geojson_str = export_anomalies_geojson(anom_dicts, provs, report_title=title)

    rep_id = str(uuid.uuid4())
    existing_count = db.query(ReportRecord).filter(ReportRecord.project_id == project.id).count()
    pdf_key, pdf_chk = storage.put_bytes(f"projects/{project.id}/reports/{rep_id}.pdf", pdf_bytes)
    gj_key, _ = storage.put_bytes(
        f"projects/{project.id}/reports/{rep_id}.geojson", geojson_str.encode("utf-8")
    )

    rep = ReportRecord(
        id=rep_id,
        project_id=project.id,
        title=title,
        version=existing_count + 1,
        contains_synthetic=is_synth,
        watermark_text=SYNTHETIC_WATERMARK_TEXT if is_synth else None,
        snapshot_hash=pdf_chk,
        pdf_storage_key=pdf_key,
        geojson_storage_key=gj_key,
        anomaly_ids_json=[a.id for a in anomalies],
        summary_notes=summary_notes,
        created_by=actor,
    )
    db.add(rep)
    db.commit()
    db.refresh(rep)
    return rep
