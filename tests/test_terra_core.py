"""Unit and scientific regression tests for terra-core."""

from __future__ import annotations

import io
import json
import numpy as np
import pytest

from terra_core.fusion.engine import evaluate_against_ground_truth, run_fusion_engine
from terra_core.geo.crs import (
    BoundingBox,
    compute_overlap_ratio,
    dd_to_dms,
    dd_to_utm,
    parse_coordinate_query,
)
from terra_core.gpr.pipeline import (
    compute_gpr_grid_anomaly,
    compute_hyperbola_curve,
    dielectric_to_velocity,
    process_radargram,
    velocity_to_dielectric,
)
from terra_core.hsi.pipeline import extract_pixel_spectrum, run_hsi_pipeline
from terra_core.io.export import (
    SYNTHETIC_WATERMARK_TEXT,
    export_anomalies_csv,
    export_anomalies_geojson,
    export_intelligence_pdf,
)
from terra_core.io.validation import safe_resolve_path, validate_uploaded_file
from terra_core.provenance import DataOrigin, ProvenanceRecord, SyntheticMetadata, propagate_origin
from terra_core.synth.generator import generate_synthetic_survey


def test_provenance_synthetic_taint_propagation():
    synth = ProvenanceRecord(
        artefact_id="raw-synth",
        origin=DataOrigin.SYNTHETIC,
        synthetic_meta=SyntheticMetadata("gen", seed=42),
    )
    derived_origin, meta = propagate_origin([synth], DataOrigin.DERIVED)
    assert derived_origin == DataOrigin.SYNTHETIC
    assert meta is not None
    assert meta.seed == 42

    measured = ProvenanceRecord(artefact_id="raw-meas", origin=DataOrigin.MEASURED)
    m_origin, m_meta = propagate_origin([measured], DataOrigin.INFERRED)
    assert m_origin == DataOrigin.INFERRED
    assert m_meta is None


def test_geo_coordinate_conversions_and_overlap():
    pt = parse_coordinate_query("51.1789, -1.8262")
    assert abs(pt.lat - 51.1789) < 1e-6
    assert abs(pt.lon - (-1.8262)) < 1e-6

    utm = dd_to_utm(pt.lon, pt.lat)
    assert utm["epsg"] == "EPSG:32630"
    pt_utm = parse_coordinate_query(f"{utm['zone']} {utm['easting_m']} {utm['northing_m']}")
    assert abs(pt_utm.lon - pt.lon) < 1e-4
    assert abs(pt_utm.lat - pt.lat) < 1e-4

    dms_lat = dd_to_dms(pt.lat, is_lat=True)
    dms_lon = dd_to_dms(pt.lon, is_lat=False)
    pt_dms = parse_coordinate_query(f"{dms_lat} {dms_lon}")
    assert abs(pt_dms.lat - pt.lat) < 1e-4

    b1 = BoundingBox(0.0, 0.0, 2.0, 2.0)
    b2 = BoundingBox(1.0, 1.0, 3.0, 3.0)
    ov = compute_overlap_ratio(b1, b2)
    assert pytest.approx(ov["iou"], rel=1e-4) == 1.0 / 7.0


def test_synthetic_hsi_gpr_and_joint_fusion_detects_planted_targets():
    bundle = generate_synthetic_survey(seed=42, grid_size=48, n_bands=60, n_gpr_lines=11)
    assert bundle.hsi_cube.shape == (60, 48, 48)
    assert len(bundle.gpr_lines) == 11
    assert bundle.hsi_provenance is not None and bundle.hsi_provenance.is_synthetic

    hsi_res = run_hsi_pipeline(bundle.hsi_cube, bundle.wavelengths_nm, rx_mode="global")
    assert hsi_res.qa.qa_pass is True
    assert hsi_res.qa.bad_band_count > 0 if hasattr(hsi_res.qa, "bad_band_count") else len(hsi_res.qa.bad_band_indices) > 0
    assert hsi_res.rx_probability_map.shape == (48, 48)
    assert len(hsi_res.pca_explained_variance_ratio) == 5

    spec = extract_pixel_spectrum(hsi_res.corrected_cube, hsi_res.good_wavelengths_nm, 16, 31)
    assert len(spec["library_matches"]) == 4

    gpr_grid = compute_gpr_grid_anomaly(
        bundle.gpr_lines,
        grid_width_m=bundle.width_m,
        grid_height_m=bundle.height_m,
        grid_rows=48,
        grid_cols=48,
        antenna_mhz=bundle.gpr_antenna_mhz,
        dielectric=bundle.gpr_dielectric,
    )
    assert gpr_grid["prob_grid"].shape == (48, 48)

    fusion = run_fusion_engine(
        mode="joint_fusion",
        origin_lon=bundle.origin_lon,
        origin_lat=bundle.origin_lat,
        cell_size_m=bundle.hsi_resolution_m,
        hsi_prob_map=hsi_res.rx_probability_map,
        hsi_wavelengths_nm=hsi_res.good_wavelengths_nm,
        hsi_band_contributions=hsi_res.rx_band_contributions,
        hsi_indices=hsi_res.indices,
        gpr_prob_map=gpr_grid["prob_grid"],
        gpr_uncertainty_map=gpr_grid["uncertainty_grid"],
        gpr_depth_map=gpr_grid["depth_grid"],
        threshold=0.55,
        origin_tag="synthetic",
    )
    assert len(fusion.candidates) >= 2
    for cand in fusion.candidates:
        assert "requires field validation" in cand.classification_hypothesis.lower()

    eval_metrics = evaluate_against_ground_truth(
        fusion.probability_map,
        bundle.planted_targets,
        cell_size_m=bundle.hsi_resolution_m,
        dataset_name=bundle.site_name,
        origin="synthetic",
        threshold=0.55,
    )
    assert eval_metrics["available"] is True
    assert eval_metrics["roc_auc"] > 0.75


def test_gpr_velocity_and_hyperbola_physics():
    v = dielectric_to_velocity(9.0)
    assert pytest.approx(v, abs=1e-3) == 0.09993
    assert pytest.approx(velocity_to_dielectric(v), abs=1e-4) == 9.0

    curve = compute_hyperbola_curve([10.0, 12.0, 14.0], apex_x_m=12.0, apex_twt_ns=20.0, dielectric=9.0)
    assert curve["twt_ns"][1] == 20.0
    assert curve["twt_ns"][0] > 20.0 and curve["twt_ns"][2] > 20.0

    bundle = generate_synthetic_survey(seed=42, grid_size=32, n_bands=30, n_gpr_lines=5)
    line = bundle.gpr_lines[2]
    rad_res = process_radargram(
        np.asarray(line["traces"]),
        np.asarray(line["twt_ns"]),
        antenna_mhz=400.0,
        dielectric=9.0,
    )
    assert rad_res.qa.qa_pass is True
    assert rad_res.envelope.shape == rad_res.raw_traces.shape


def test_validation_and_mandatory_synthetic_watermarks(tmp_path):
    # Path traversal guard
    with pytest.raises(ValueError):
        safe_resolve_path(tmp_path, "../../etc/passwd")

    # Unsafe / invalid upload quarantined
    bad_rep = validate_uploaded_file("evil.exe", b"MZ\x90\x00")
    assert bad_rep.valid is False
    assert bad_rep.quarantined is True

    # Valid NPZ HSI upload (allow_pickle=False)
    buf = io.BytesIO()
    np.savez(
        buf,
        hsi_cube=np.random.rand(10, 8, 8).astype(np.float32),
        wavelengths_nm=np.linspace(450, 2200, 10),
    )
    good_rep = validate_uploaded_file("survey_hsi.npz", buf.getvalue(), declared_crs="EPSG:4326")
    assert good_rep.valid is True
    assert good_rep.modality_hint == "hsi"

    # Synthetic export watermarking
    synth_prov = ProvenanceRecord(
        artefact_id="s1",
        origin=DataOrigin.SYNTHETIC,
        synthetic_meta=SyntheticMetadata("gen", seed=7),
    )
    anoms = [
        {
            "anomaly_code": "ANOM-001",
            "origin": "synthetic",
            "centroid_lon": -1.82,
            "centroid_lat": 51.18,
            "area_m2": 12.0,
            "depth_min_m": 0.9,
            "depth_max_m": 1.4,
            "fusion_confidence": 0.88,
            "uncertainty": 0.14,
            "modality_agreement": 0.72,
            "classification_hypothesis": "Probabilistic Subsurface Void Indicator (requires field validation)",
            "validation_status": "unreviewed",
        }
    ]
    geojson_str = export_anomalies_geojson(anoms, [synth_prov])
    parsed = json.loads(geojson_str)
    assert parsed["contains_synthetic"] is True
    assert parsed["watermark"] == SYNTHETIC_WATERMARK_TEXT

    csv_str = export_anomalies_csv(anoms, [synth_prov])
    assert SYNTHETIC_WATERMARK_TEXT in csv_str

    pdf_bytes = export_intelligence_pdf(
        "Test Report",
        "Demo Project",
        "Tester",
        anoms,
        [synth_prov],
        summary_notes="Synthetic regression check.",
    )
    assert pdf_bytes.startswith(b"%PDF")
    assert len(pdf_bytes) > 1000
