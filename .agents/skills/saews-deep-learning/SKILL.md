---
name: saews-deep-learning
description: Use when training SAEWS recurrent models, calibrating predictions, or adding versioned experiments.
---

# saews deep learning

Train offline with `run_project.py`. Use LSTM and GRU under consistent inputs and splits. Select by validation AP, calibrate on validation, and store test scores from the frozen checkpoint and threshold. Keep reproducibility runs under `artifacts/replicates`.

Check actual checkpoint checksums, probability consistency, epoch history, and experiment manifests before using a model in the application.
