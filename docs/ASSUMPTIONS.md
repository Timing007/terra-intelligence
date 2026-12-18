# Terra Intelligence — Architectural & Scope Assumptions

This document records assumptions made during implementation in accordance with Section 0 Rule 6 ("Ask nothing unless blocked; record assumptions in `docs/ASSUMPTIONS.md`").

## 1. Truncated Prompt Sections (Sections 6–17)
- The Master Development Prompt supplied to the agent ends at Section 5.6 (`Authentication and access`) and references Sections 6 (HSI Laboratory), 7 (GPR Laboratory), 10 (3D Subsurface View), and 17 (Delivery Phases).
- Rather than halting to ask for the missing sections, the agent synthesized rigorous, physically grounded specifications for Sections 6, 7, 10, and 17 consistent with Sections 0–5:
  - **HSI Laboratory (Section 6)**: Wavelength/FWHM band metadata, bad-band flagging (water-vapor absorption windows near 1350–1450 nm and 1800–1950 nm), reversible preprocessing stages (bad-band mask, continuum removal, Savitzky-Golay smoothing), spectral indices (NDVI, NDWI, Clay Alteration 2200 nm, Iron Oxide), PCA/MNF dimensionality reduction with scree plot, Global & Local RX anomaly detection, and spectral library comparison.
  - **GPR Laboratory (Section 7)**: Trace/sample/TWT-ns/antenna-MHz metadata, reversible processing chain (Dewow, Time-Zero offset, Bandpass filter, Background subtraction, SEC gain), dielectric permittivity ($\varepsilon_r$) to velocity ($v = c / \sqrt{\varepsilon_r}$) conversion, hyperbola moveout fitting overlay, Hilbert envelope & instantaneous phase, A-scan inspector, gridded C-scan time-slices, and strict separation between `MEASURED`/`DERIVED` radargram signals and `INFERRED` anomaly outlines.
  - **3D Subsurface View (Section 10)**: Interactive Three.js terrain + subsurface 3D workspace combining surface DEM & HSI/fusion drape with intersecting GPR B-scan vertical curtains, depth C-scan slices, and 3D probabilistic anomaly indicator ellipsoids/voxels, respecting `prefers-reduced-motion`.
  - **Phased Execution (Section 17)**: Organized into 6 sequential phases with explicit acceptance criteria verified before advancing:
    1. Monorepo layout, docs, provenance model, and seeded synthetic generator (`terra-core`).
    2. Scientific processing core (`hsi`, `gpr`, `fusion`, `geo`, `io`) + unit/scientific regression tests.
    3. FastAPI service, auth/RBAC, audit log, async job/SSE engine, storage, DB migrations + API integration tests.
    4. Design system tokens, WCAG AA contrast audit, OpenAPI TS types, and reusable `@terra/ui` component library + Vitest/Storybook verification.
    5. All 10 Next.js App Router modules (`01`–`10`) wired to real backend endpoints and SSE job updates.
    6. Full-stack verification (pytest, tsc, lint, vitest, Next.js build, and live browser/e2e walkthrough).

## 2. Local Runtime & Infrastructure Defaults
- **Local Machine Tooling**: Docker, `pnpm`, PostgreSQL, and Redis are not assumed to be running during local development.
- **Database Dual-Mode**: `services/api` uses SQLAlchemy 2.0 with full PostgreSQL + PostGIS (GeoAlchemy2) support configured in `infra/docker-compose.yml` and Alembic migrations, while defaulting cleanly to a local SQLite database (`terra_dev.db`) with WKT/GeoJSON spatial indexing in Python/Shapely when `DATABASE_URL` points to SQLite.
- **Worker & Queue Dual-Mode**: `services/worker` provides Celery/Dramatiq-compatible task definitions for Redis deployments and automatically runs via an in-process thread/async job runner when `REDIS_URL` is unset or `JOB_RUNNER_MODE=local`, ensuring SSE job progress streaming works identically out of the box.
- **Object Storage Dual-Mode**: `S3_ENDPOINT_URL` supports MinIO/S3 in production/Docker; when unset, `STORAGE_BACKEND=local` stores immutable content-addressed blobs under `.terra_storage/` with SHA-256 checksums.
- **Package Management**: Root JS monorepo uses `npm` workspaces (`apps/web`, `packages/ui`, `packages/types`) because `npm` is installed natively (`pnpm` is not installed). Python uses a project `.venv` with `pyproject.toml`.

## 3. Scientific Honesty & Evaluation Policy
- **Zero Invented Metrics**: Precision, recall, F1, and ROC-AUC are **never** hardcoded or fabricated. For unlabelled field surveys, evaluation panels explicitly report `"Evaluation metrics not available — unlabelled survey"`.
- **Synthetic Benchmark Metrics**: In Demo Mode, because the seeded synthetic generator (`SyntheticSiteGenerator`) produces known planted subsurface geometry (pipe, void, disturbed trench), evaluation metrics *can* be computed deterministically against that synthetic ground truth — and whenever displayed, they are explicitly labelled with the dataset name (`Synthetic Benchmark Site Alpha — Seed 42`) and a `SYNTHETIC` badge.
- **Mandatory Synthetic Watermark**: Any export (GeoJSON, CSV, PNG, PDF) whose provenance DAG contains any ancestor with `origin == "synthetic"` automatically embeds a non-removable `SYNTHETIC DATA — DEMONSTRATION ONLY` watermark and provenance block.

## 4. 2D/3D Mapping & Offline Capability
- **Basemaps**: MapLibre GL JS is configured with an offline-capable procedural/vector-grid terrain style by default (so the workstation renders crisp terrain contours, graticules, and survey footprints even without internet access) plus toggleable online satellite/topographic tile sources in System Configuration.
- **3D Visualization**: Three.js (`@react-three/fiber` or direct Three.js canvas controller) is used for `07 3D Subsurface View` and the 3D mode in `02 Earth Explorer`, avoiding heavy external Cesium Ion token dependencies in offline/local installs while keeping full camera/terrain/subsurface control.

## 5. Authentication & Demo Access
- Local Argon2id authentication (`admin@terra.local`, `scientist@terra.local`, `analyst@terra.local`, `reviewer@terra.local`) is seeded only when `TERRA_SEED_DEMO_USERS=true` (enabled in local dev config, disabled by default in production settings).
- Every user session and API request carries RBAC role enforcement (`Analyst`, `Scientist`, `Reviewer`, `Administrator`), classification markings (`UNCLASSIFIED`, `RESTRICTED`), and append-only audit logging.
