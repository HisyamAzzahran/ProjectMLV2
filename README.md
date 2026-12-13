# SAEWS

Smart Academic Early Warning System is a local academic intelligence workspace built with Next.js, FastAPI, PyTorch, DuckDB, and SQLite. It estimates course-level failure or future withdrawal from historical Open University Learning Analytics Dataset (OULAD) observations.

## Start on Windows

From the project root, use Python 3.11 and Node.js 24.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd --prefix apps/web ci
.\.venv\Scripts\python.exe run_project.py --resume
npm.cmd --prefix apps/web run build
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\start.ps1
```

In this prepared workspace, the dataset, dependencies, and model artifacts are already present. Run `./start.ps1` from a PowerShell session that permits scripts. The command above permits the script in its child PowerShell process only. The script launches the applications in the background and checks that the website reaches the API. Add `-Dev` before startup to use Next.js development mode. Progress and service errors are written to `logs`.

- Website [http://127.0.0.1:3000](http://127.0.0.1:3000)
- API and OpenAPI operations [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)

Use the **Demo advisor** role to create and update prototype academic support cases. Cases, notes, support plans, and case history persist under `data/local`. The app is local and single-workspace. Theme and saved view preferences persist in browser storage.

## Offline research

The standard CPU run trains LSTM, GRU, logistic regression, random forest, XGBoost, and a prior-only dummy baseline at Weeks 2, 4, 6, and 8. `--resume` validates source provenance, reuses compatible prepared features and completed experiments, and resumes recurrent training at epoch checkpoints. Website startup loads local, checksummed artifacts for online inference.

```powershell
.\.venv\Scripts\python.exe run_project.py --config config/standard.yaml --resume
.\.venv\Scripts\python.exe run_project.py --config config/smoke.yaml --replicate smoke --resume
.\.venv\Scripts\python.exe run_project.py --config config/seed-7.yaml --replicate seed-7 --resume
```

Data and model artifacts are maintained locally in `data` and `artifacts`. The pipeline downloads and verifies the official archive, writes checksums, records missing values and relational checks, and generates Parquet tables. The primary experiment uses seed 42 and a fixed student grouping with a separate partition seed of 1729. Replicate runs appear in Experiment Registry and preserve the serving artifacts.

OULAD is attributed to Jakub Kuzilek, Martin Hlosta, and Zdenek Zdrahal under CC BY 4.0. [UCI data source](https://archive.ics.uci.edu/dataset/349/open+university+learning+analytics+dataset) · [Data descriptor](https://pubmed.ncbi.nlm.nih.gov/29182599/)

## Verify

Run these after preparing the dataset and artifacts. Playwright uses installed Chrome by default. Set `$env:SAEWS_BROWSER_CHANNEL='msedge'` to use Microsoft Edge. For browser QA with disposable case records, set `$env:SAEWS_DB_PATH='data/local/qa.sqlite3'` before starting the API.

```powershell
.\.venv\Scripts\python.exe -m pytest -q
npm.cmd --prefix apps/web test
npm.cmd --prefix apps/web run build
npm.cmd --prefix apps/web run test:e2e
```

Real browser captures are in `outputs/screenshots`. Design and technical decisions are in `design/design-system.md`, `docs/skills_usage_report.md`, and `PROJECT_STATUS.md`.

## Other local launchers

On Linux or macOS, create `.venv` and use `bash start.sh` after installing dependencies with the platform’s appropriate PyTorch wheel. Windows CPU wheels were used for the verified run.

With prepared `data/processed` and `artifacts`, the optional loopback-bound Compose configuration builds both web and API containers with `docker compose up --build`. The native Windows commands are the verified deployment path.

## Research boundaries

Predictions support advisor review. The trained target is failure or future withdrawal from a specific course enrollment. Models use available educational observations at each cutoff. Course outcomes, grades, and sensitive demographic attributes stay outside the model input. The study uses historical UK distance-learning data and a student-grouped holdout. Out-of-time and external validation are outstanding.
