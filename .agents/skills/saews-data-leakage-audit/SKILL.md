---
name: saews-data-leakage-audit
description: Use when changing any SAEWS feature, enrollment eligibility, data split, or temporal join.
---

# saews data leakage audit

Enforce the exclusive day cutoff for VLE and submissions. Join by student, module, and presentation together. Exclude unknown registration dates, withdrawn-at-cutoff enrollments, unavailable grades, final outcomes, and demographic variables from prediction inputs.

Extend the future-record invariance tests in `tests/test_data_and_models.py` for changed observation paths.
