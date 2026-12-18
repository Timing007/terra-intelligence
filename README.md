# Terra Intelligence

**Earth Above. Intelligence Below.**
AI-Powered Underground Buried Anomaly Detection Using Hyperspectral Imaging (HSI) and Ground Penetrating Radar (GPR).

## Scientific Principles
1. **Scientific Honesty**: Every anomaly detection is a probabilistic indicator requiring field validation, never a definitive identification of a buried object. Metrics appear only when computed from an explicit labelled reference set.
2. **Provenance Labelling**: Every artefact carries `MEASURED`, `DERIVED`, `INFERRED`, or `SYNTHETIC` lineage. `SYNTHETIC` exports always embed a non-removable watermark.
3. **Demo Mode**: Driven by `terra_core.synth.generate_synthetic_survey(seed=42)`, simulating a 48 m × 48 m survey with a buried metallic conduit, subsurface void, and disturbed soil trench.

## Quickstart (Local Development)

### 1. Backend API (FastAPI + terra-core)
```powershell
.\.venv\Scripts\uvicorn.exe app.main:app --app-dir services/api --host 127.0.0.1 --port 8000
```
*(Or with `PYTHONPATH=packages/terra-core;services/api` if running outside editable install.)*

### 2. Frontend Workstation (Next.js App Router)
```powershell
npm run dev:web
```
Open `http://127.0.0.1:3000`. Click **Load Demo Project (Seed 42)** on `01 Intelligence Overview` to synthesize HSI + GPR data and run the full Joint Fusion pipeline end-to-end.

### 3. Tests
```powershell
.\.venv\Scripts\pytest.exe tests/ -v
npm run test:ui
npm run typecheck
npm run build:web
```

## Deploying to Netlify (Frontend)
This repo includes [netlify.toml](netlify.toml) configured for the Next.js monorepo (`apps/web`) via `@netlify/plugin-nextjs`.

1. Push this repository to GitHub.
2. In **Netlify**, choose **Add new site → Import an existing project** and select the repo.
   - Base directory: *(leave blank / repo root)*
   - Build command: `npm run build:web` (auto-read from `netlify.toml`)
   - Publish directory: `apps/web/.next` (auto-read from `netlify.toml`)
3. Set the environment variable in **Netlify UI → Site configuration → Environment variables** (scope: **Builds** and **Functions**):
   - `TERRA_API_URL` = URL of your deployed FastAPI backend (`services/api` + `packages/terra-core`, e.g. on Railway, Render, Fly.io, or Docker via `infra/docker-compose.yml`).
   - Do **not** put secrets in `NEXT_PUBLIC_*` variables or `netlify.toml`.

