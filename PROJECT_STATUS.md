# SAEWS project status

## Implemented

- Official OULAD archive and metadata. DuckDB validates the source joins and stores compact Parquet tables. Weekly modeling artifacts contain 47 features at four eligible observation horizons.
- Six trained model families and 24 primary experiments. Eight recurrent repeat-seed experiments are saved separately. Calibration, threshold selection, test predictions, and artifact checksums are available through the application.
- Next.js and FastAPI workspace with overview, risk monitoring, student profiles, cohort comparison, prototype SQLite interventions, alert simulation, and manual, enrollment, CSV, and what-if inference.
- Deep Learning Lab, Integrated Gradients, global permutation importance, held-out model comparisons, probability calibration, sufficiency-filtered aggregate group performance, experiment inspection, and safe dataset browsing.

## Reproduction state

Run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\start.ps1` to launch the prepared local workspace under the current Windows execution policy. Use the commands in README to reproduce the data or training artifacts. The status log for each experiment is embedded in its manifest.

## Held-out primary experiments

Average precision for the seed-42 runs. The test cohorts contain 4,260, 4,180, 4,108, and 4,026 eligible enrollments respectively.

| Model | Week 2 | Week 4 | Week 6 | Week 8 |
| --- | ---: | ---: | ---: | ---: |
| LSTM | .6483 | .7065 | .7354 | .7631 |
| GRU | .6500 | .7137 | .7375 | .7649 |
| XGBoost | .6503 | .7107 | .7372 | .7646 |
| Random Forest | .6412 | .7000 | .7237 | .7496 |
| Logistic Regression | .6329 | .6894 | .7180 | .7466 |
| Dummy | .4462 | .4356 | .4258 | .4141 |

Week 8 ROC-AUC was .7968 for LSTM, .7979 for GRU, and .7959 for XGBoost. The GRU Week 8 Brier score was .1764. The short Week 2 horizon favored XGBoost on held-out AP.

## Verification

- The production Next.js build and Windows launch passed. The live health endpoint reports 32 completed experiments.
- Pytest passed 17 tests for source integrity, temporal leakage, split isolation, serialization, prediction consistency, CSV validation, thresholds, authorization, and case persistence. Vitest passed 3 component and query-contract tests.
- Playwright passed 3 suites against the running production build. The advisor journey exercised the real data APIs, Integrated Gradients, temporal heatmap, sample inference, CSV inference, what-if simulation, case creation and persistence, exports, and theme switching. The Overview audit reported zero axe violations for the checked WCAG 2.0 and 2.1 A/AA rules.
- Screenshots capture 1920, 1440, 1280, 820, and 390 px layouts and the dark theme. Core routes were also checked for viewport overflow at 390 px.
- The cached Week 4 LSTM Overview request had a 4.5 ms median over five warm loopback requests after the final API restart. This is a local sample.
- Docker packaging was added for optional use. Container execution remains unverified on this workstation.

## Scope limits

Validation is retrospective and student-grouped within OULAD. A time-based holdout and Indonesian institutional validation remain open. The role selector represents a local demonstration authorization model. Regional or institutional identity management, PostgreSQL, and public deployment remain outside the verified setup. Manual inference approximates submission timing by the end of the reported submission week. What-if edits preserve recorded active days, unique resources, and assessment observations.

Eligibility uses observed registration and withdrawal dates. OULAD contains 45 records with missing registration dates and 93 records labeled Withdrawn without a withdrawal date. Unknown registration dates exclude a record. Unknown withdrawal timing is treated as no observed withdrawal by the cutoff because retrospective outcomes are unavailable at prediction time.
