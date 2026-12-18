# Terra Intelligence — System Architecture

## Overview
Terra Intelligence is an Earth-observation and subsurface-intelligence platform fusing Hyperspectral Imaging (HSI) and Ground Penetrating Radar (GPR) into georeferenced, provenance-tracked, uncertainty-aware anomaly indicators.

## Monorepo Layout
```text
terra-intelligence/
  apps/web/                 # Next.js App Router frontend (10 modules)
  services/api/             # FastAPI REST + SSE service (OpenAPI-first)
  services/worker/          # Background task runner (Celery/Redis + local runner)
  packages/terra-core/      # Pure Python scientific core (framework-free)
  packages/ui/              # Shared React UI component library & design tokens
  packages/types/           # OpenAPI-derived TypeScript types & Zod schemas
  infra/                    # docker-compose.yml, k8s/, terraform/ stubs
  docs/                     # ASSUMPTIONS, ARCHITECTURE, SCIENCE_NOTES, CONTRAST_AUDIT
  data/sample/              # Reproducible seeded sample datasets
  tests/                    # Unit, scientific regression, integration, e2e tests
```

## Architectural Boundaries
1. **Scientific Core (`packages/terra-core`)**: Zero dependencies on FastAPI, SQLAlchemy, or web frameworks. Pure NumPy / SciPy / Rasterio / Shapely scientific pipelines.
2. **API Layer (`services/api`)**: Thin routers validating Pydantic v2 payloads, delegating to `services/`, persisting via `repositories/`, and emitting RFC 7807 `ProblemDetail` errors with correlation IDs.
3. **Provenance DAG**: Every dataset, intermediate processing product, model inference layer, anomaly record, and exported report stores:
   - `origin`: `measured | derived | inferred | synthetic`
   - `parent_ids`: upstream artefact IDs
   - `pipeline_version`, `parameters`, `checksum` (SHA-256), `created_by`, `created_at`
   - `synthetic_meta` (generator, seed, config) when synthetic.
4. **Job & SSE Streaming**: Long-running ingestion, HSI/GPR pipelines, fusion inference, and report builds execute asynchronously via jobs (`queued -> running -> succeeded | failed | cancelled`) with real-time progress pushed over `/api/v1/jobs/{id}/events` (SSE).
