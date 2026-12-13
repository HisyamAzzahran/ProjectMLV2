# SAEWS engineering guide

SAEWS is a local research prototype for estimating historical course-level academic risk with OULAD. The normal entry point is `./start.ps1`. Train offline with `run_project.py`.

- `apps/web` contains the Next.js App Router, TanStack Query, accessible Radix UI controls, CSS tokens, and locally bundled fonts. Shared UI belongs in `components`. Feature work belongs in `features`.
- `services/api` contains FastAPI routes and Pydantic validation. Analytical views are read-only Parquet and DuckDB. Transactional cases and audit history use SQLite and SQLAlchemy.
- `ml` normalizes raw OULAD, constructs weekly inputs, trains and calibrates models, and produces immutable-version experiment artifacts.
- Use the composite enrollment key throughout analytical joins. Use pseudonymous IDs in public APIs. Keep grades, demographic inputs, outcomes, and withdrawal dates out of predictors.
- Honor the exclusive cutoff and fixed student split. Fit transformations, threshold selection, and calibration without consulting held-out test labels.
- Preserve real-data provenance. Show a useful unavailable state for missing results. Only show observed outcomes in clearly labeled retrospective analyses.
- Follow `design/design-system.md`. Check focus, touch targets, overflow, both themes, and color plus textual encoding in browser automation.
- Run relevant Pytest, Vitest, and Playwright tests before reporting readiness. Screenshots must come from the running application.

## Project skills

Use the skills in `.agents/skills` for local design, dashboard implementation, accessibility and testing, temporal feature validation, training, and API work. See `docs/skills_registry.md` for provenance.
