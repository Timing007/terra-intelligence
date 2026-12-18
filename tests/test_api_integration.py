"""End-to-end API integration tests for Terra Intelligence FastAPI backend."""

from __future__ import annotations

import io
import json
import time
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from terra_core.io.export import SYNTHETIC_WATERMARK_TEXT


@pytest.fixture()
def client(tmp_path: Path):
    # Isolate DB and storage per test run
    from app.db import session as db_session
    from app.services.storage import storage
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    db_file = tmp_path / "test_terra.db"
    test_engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False},
        future=True,
    )
    db_session.engine = test_engine
    db_session.SessionLocal = sessionmaker(
        bind=test_engine, autoflush=False, autocommit=False, expire_on_commit=False
    )
    storage.base_dir = tmp_path / "storage"
    storage.base_dir.mkdir(parents=True, exist_ok=True)
    settings.storage_dir = storage.base_dir

    with TestClient(app) as c:
        yield c


def test_health_auth_demo_seed_fusion_anomalies_and_watermarked_reports(client: TestClient):
    r_health = client.get("/api/v1/health")
    assert r_health.status_code == 200
    assert r_health.json()["status"] == "ok"

    # Login with seeded analyst
    r_login = client.post(
        "/api/v1/auth/login",
        json={"email": "analyst@terra.local", "password": "terra-analyst-dev"},
    )
    assert r_login.status_code == 200
    token = r_login.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Launch Demo Mode project
    r_demo = client.post(
        "/api/v1/projects/demo",
        json={"project_name": "Integration Demo Alpha", "seed": 42},
        headers=headers,
    )
    assert r_demo.status_code == 200
    proj_id = r_demo.json()["project"]["id"]
    job_id = r_demo.json()["job_id"]

    # Poll job until succeeded
    job_data = None
    for _ in range(60):
        rj = client.get(f"/api/v1/jobs/{job_id}", headers=headers)
        assert rj.status_code == 200
        job_data = rj.json()
        if job_data["status"] in ("succeeded", "failed"):
            break
        time.sleep(0.15)
    assert job_data is not None
    assert job_data["status"] == "succeeded", f"Demo seed failed: {job_data}"

    hsi_id = job_data["result"]["hsi_dataset_id"]
    gpr_id = job_data["result"]["gpr_dataset_id"]
    run_id = job_data["result"]["analysis_run_id"]

    # Overview stats
    r_ov = client.get(f"/api/v1/projects/{proj_id}/overview", headers=headers)
    assert r_ov.status_code == 200
    ov = r_ov.json()
    assert ov["stats"]["total_datasets"] == 2
    assert ov["stats"]["total_anomalies"] >= 2

    # HSI Lab endpoints
    r_hsi_ov = client.get(f"/api/v1/hsi/{hsi_id}/overview", headers=headers)
    assert r_hsi_ov.status_code == 200
    assert r_hsi_ov.json()["shape"]["bands"] == 60

    r_spec = client.get(f"/api/v1/hsi/{hsi_id}/spectrum?row=16&col=31", headers=headers)
    assert r_spec.status_code == 200
    assert len(r_spec.json()["library_matches"]) == 4

    r_hsi_run = client.post(
        f"/api/v1/hsi/{hsi_id}/run",
        json={"rx_mode": "global", "n_components": 4},
        headers=headers,
    )
    assert r_hsi_run.status_code == 200
    assert len(r_hsi_run.json()["pca_explained_variance_ratio"]) == 4

    # GPR Lab endpoints
    r_gpr_ov = client.get(f"/api/v1/gpr/{gpr_id}/overview", headers=headers)
    assert r_gpr_ov.status_code == 200
    assert len(r_gpr_ov.json()["lines"]) == 11

    r_gpr_line = client.post(
        f"/api/v1/gpr/{gpr_id}/line/3",
        json={"dielectric": 9.0},
        headers=headers,
    )
    assert r_gpr_line.status_code == 200
    assert len(r_gpr_line.json()["processed_traces"]) == 192

    # Fusion run detail & 3D scene
    r_fdet = client.get(f"/api/v1/fusion/runs/{run_id}", headers=headers)
    assert r_fdet.status_code == 200
    assert r_fdet.json()["evaluation"]["available"] is True

    r_3d = client.get(f"/api/v1/fusion/runs/{run_id}/subsurface-3d", headers=headers)
    assert r_3d.status_code == 200
    assert len(r_3d.json()["dem_m"]) == 48

    # Anomalies & Export watermark
    r_anom = client.get(f"/api/v1/anomalies?project_id={proj_id}", headers=headers)
    assert r_anom.status_code == 200
    anomalies = r_anom.json()
    assert len(anomalies) >= 2

    first_id = anomalies[0]["id"]
    r_patch = client.patch(
        f"/api/v1/anomalies/{first_id}",
        json={"validation_status": "needs_field_check", "analyst_notes": "Schedule EM verification."},
        headers=headers,
    )
    assert r_patch.status_code == 200
    assert r_patch.json()["validation_status"] == "needs_field_check"

    r_gj = client.get(f"/api/v1/anomalies/export?project_id={proj_id}&format=geojson", headers=headers)
    assert r_gj.status_code == 200
    gj = json.loads(r_gj.text)
    assert gj["contains_synthetic"] is True
    assert gj["watermark"] == SYNTHETIC_WATERMARK_TEXT

    # Intelligence Report PDF + GeoJSON
    r_rep = client.post(
        "/api/v1/reports",
        json={"project_id": proj_id, "title": "Site Alpha Brief", "summary_notes": "Demo run"},
        headers=headers,
    )
    assert r_rep.status_code == 200
    rep_id = r_rep.json()["id"]
    assert r_rep.json()["contains_synthetic"] is True

    r_pdf = client.get(f"/api/v1/reports/{rep_id}/pdf", headers=headers)
    assert r_pdf.status_code == 200
    assert r_pdf.content.startswith(b"%PDF")

    # Quarantine invalid file upload
    r_bad = client.post(
        "/api/v1/datasets/upload",
        data={"project_id": proj_id, "name": "BadPayload", "crs": "EPSG:4326"},
        files={"file": ("malware.exe", b"MZ\x90\x00", "application/octet-stream")},
        headers=headers,
    )
    assert r_bad.status_code == 200
    assert r_bad.json()["validation_report"]["quarantined"] is True

    # Valid upload
    buf = io.BytesIO()
    np.savez(
        buf,
        hsi_cube=np.random.rand(8, 12, 12).astype(np.float32),
        wavelengths_nm=np.linspace(450, 2100, 8),
    )
    r_good = client.post(
        "/api/v1/datasets/upload",
        data={"project_id": proj_id, "name": "Field_HSI_Test", "crs": "EPSG:4326"},
        files={"file": ("field.npz", buf.getvalue(), "application/octet-stream")},
        headers=headers,
    )
    assert r_good.status_code == 200
    assert r_good.json()["dataset"]["status"] == "ready"
    assert r_good.json()["dataset"]["origin"] == "measured"
