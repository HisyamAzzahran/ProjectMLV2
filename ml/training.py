"""Train, calibrate and evaluate one frozen student-grouped experiment per model and horizon."""
from copy import deepcopy
from datetime import datetime, timezone
from hashlib import sha256
import json
import time

import joblib
import numpy as np
import pandas as pd
from scipy.special import expit
from sklearn import metrics
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from threadpoolctl import threadpool_limits
import torch
from torch import nn
from torch.utils.data import DataLoader, TensorDataset

from ml.data import ARTIFACTS, DATA, checksum, read_json, write_json
from ml.features import label
from ml.models import NAMES, Recurrent, context_dir, logits


def as_metrics(y, p, cutoff, raw=None):
    predicted = p >= cutoff
    tn, fp, fn, tp = metrics.confusion_matrix(y, predicted, labels=[0, 1]).ravel()
    has_both = len(np.unique(y)) == 2
    return {
        "n": len(y), "positives": int(y.sum()), "alerts": int(predicted.sum()), "coverage": float(predicted.mean()),
        "accuracy": metrics.accuracy_score(y, predicted),
        "balanced_accuracy": metrics.balanced_accuracy_score(y, predicted),
        "precision": metrics.precision_score(y, predicted, zero_division=0),
        "recall": metrics.recall_score(y, predicted, zero_division=0),
        "f1": metrics.f1_score(y, predicted, zero_division=0),
        "macro_f1": metrics.f1_score(y, predicted, average="macro", zero_division=0),
        "roc_auc": metrics.roc_auc_score(y, p) if has_both else None,
        "average_precision": metrics.average_precision_score(y, p) if has_both else None,
        "brier": metrics.brier_score_loss(y, p), "raw_brier": metrics.brier_score_loss(y, raw) if raw is not None else None,
        "false_positive_rate": float(fp/max(tn+fp, 1)), "false_negative_rate": float(fn/max(tp+fn, 1)),
        "tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp),
    }


def summarize_points(x, y, limit=160):
    ix = np.unique(np.linspace(0, len(x)-1, min(len(x), limit)).astype(int))
    return [[float(x[i]), float(y[i])] for i in ix]


def calibration_curve(y, p):
    bins = np.minimum((p*10).astype(int), 9)
    return [{"predicted": float(p[bins == j].mean()), "observed": float(y[bins == j].mean()),
             "n": int((bins == j).sum())} for j in range(10) if (bins == j).sum()]


def select_threshold(y, p):
    precision, recall, threshold = metrics.precision_recall_curve(y, p)
    f1 = 2 * precision[:-1] * recall[:-1] / np.maximum(precision[:-1] + recall[:-1], 1e-9)
    return float(threshold[np.argmax(f1)])


def deep_fit(model, config, x, y, train_mask, validation, checkpoint):
    fitted = Recurrent(model, x.shape[-1], config["hidden"])
    criterion = nn.BCEWithLogitsLoss()
    optimizer = torch.optim.AdamW(fitted.parameters(), lr=config["learning_rate"])
    loader = DataLoader(TensorDataset(torch.from_numpy(x[train_mask]), torch.FloatTensor(y[train_mask])),
                        batch_size=config["batch"], shuffle=True, num_workers=0)
    validation_x = torch.from_numpy(x[validation])
    validation_y = torch.FloatTensor(y[validation])
    history, best_weights, best_ap, wait, start_epoch = [], None, -1., 0, 1
    if checkpoint.is_file():
        progress = torch.load(checkpoint, map_location="cpu", weights_only=True)
        fitted.load_state_dict(progress["current"])
        optimizer.load_state_dict(progress["optimizer"])
        torch.set_rng_state(progress["rng"])
        history, best_weights, best_ap, wait = (progress[k] for k in ("history", "best", "ap", "wait"))
        start_epoch = len(history) + 1
    for epoch in range(start_epoch, config["epochs"]+1):
        if wait >= config["patience"]:
            break
        fitted.train()
        training_loss = []
        for batch, target in loader:
            optimizer.zero_grad(set_to_none=True)
            loss = criterion(fitted(batch), target)
            loss.backward()
            nn.utils.clip_grad_norm_(fitted.parameters(), 1.)
            optimizer.step()
            training_loss.append(float(loss.detach()) * len(batch))
        fitted.eval()
        with torch.inference_mode():
            output = torch.cat([fitted(batch) for batch in validation_x.split(512)])
        ap = float(metrics.average_precision_score(validation_y, output.numpy()))
        history.append({"epoch": epoch, "train_loss": sum(training_loss)/train_mask.sum(),
                        "validation_loss": float(criterion(output, validation_y)), "validation_ap": ap,
                        "learning_rate": optimizer.param_groups[0]["lr"]})
        history[-1]["train_loss"] = float(history[-1]["train_loss"])
        if ap > best_ap + 1e-4:
            best_ap, best_weights, wait = ap, deepcopy(fitted.state_dict()), 0
        else:
            wait += 1
        pending = checkpoint.with_suffix(".tmp")
        torch.save({"current": fitted.state_dict(), "best": best_weights, "optimizer": optimizer.state_dict(),
                    "rng": torch.get_rng_state(), "history": history, "ap": best_ap, "wait": wait}, pending)
        pending.replace(checkpoint)
    fitted.load_state_dict(best_weights)
    fitted.eval()
    return fitted, history, sum(p.numel() for p in fitted.parameters())


def baseline(model, config):
    if model == "xgboost":
        from xgboost import XGBClassifier
        return XGBClassifier(n_estimators=220, max_depth=4, learning_rate=.055, subsample=.85,
                             colsample_bytree=.85, random_state=config["seed"], n_jobs=config["threads"])
    return {
        "logistic": LogisticRegression(max_iter=500, random_state=config["seed"]),
        "forest": RandomForestClassifier(n_estimators=100, max_depth=12, min_samples_leaf=10,
                                         n_jobs=config["threads"], random_state=config["seed"]),
        "dummy": DummyClassifier(strategy="prior"),
    }[model]


def descriptor(path):
    return {"file": path.name, "sha256": checksum(path)}


def experiment(model, week, config, spec, x, cohort, resume, replicate):
    primary = context_dir(model, week)
    directory = ARTIFACTS / "replicates" / replicate / primary.name if replicate else primary
    directory.mkdir(parents=True, exist_ok=True)
    manifest_path = directory / "manifest.json"
    identity = sha256(json.dumps([model, week, config, spec["dataset_version"], spec["version"]],
                                 sort_keys=True).encode()).hexdigest()[:12]
    previous = read_json(manifest_path) if manifest_path.exists() else {}
    if (resume and previous.get("id") == identity and previous["status"] == "Completed" and
        all((directory / previous[k]["file"]).is_file() for k in ("checkpoint", "preprocessor", "predictions"))):
        print(f"Reuse {model} W{week}", flush=True)
        return
    in_progress = directory / f"resume-{identity}.pt"
    if in_progress.exists() and not resume:
        in_progress.unlink()
    meta = {"id": identity, "model": model, "name": NAMES[model], "horizon": week, "seed": config["seed"],
            "dataset_version": spec["dataset_version"], "features": spec["version"], "config": config,
            "replicate": replicate,
            "status": "Running", "started_at": datetime.now(timezone.utc).isoformat()}
    write_json(manifest_path, meta)
    feature_entry = directory / f"preprocessor-{identity}.json"
    try:
        result = fit_evaluate(model, week, config, spec, x, cohort, in_progress, directory, identity, feature_entry)
        write_json(manifest_path, meta | result | {"status": "Completed"})
        in_progress.unlink(missing_ok=True)
        print(f'{model:8} W{week}: test AP {result["test"]["average_precision"]:.4f} / AUC {result["test"]["roc_auc"]:.4f}', flush=True)
    except (KeyboardInterrupt, Exception) as error:
        write_json(manifest_path, meta | {"status": "Interrupted" if isinstance(error, KeyboardInterrupt) else "Failed",
                                         "error": str(error)})
        raise


def fit_evaluate(model, week, config, spec, x, cohort, resume, directory, identity, feature_entry):
    torch.manual_seed(config["seed"])
    y = cohort.target.to_numpy(dtype=int)
    train_mask = (cohort.partition == "train").to_numpy(dtype=bool)
    validation = (cohort.partition == "validation").to_numpy(dtype=bool)
    test = (cohort.partition == "test").to_numpy(dtype=bool)
    mean = x[train_mask].mean(axis=(0, 1))
    scale = x[train_mask].std(axis=(0, 1))
    scale[scale < 1e-5] = 1.
    z = ((x-mean)/scale).astype(np.float32)
    write_json(feature_entry, {"mean": mean.tolist(), "scale": scale.tolist(), "features": spec["names"]})
    started = time.perf_counter()
    if model in ("lstm", "gru"):
        fitted, history, parameters = deep_fit(model, config, z, y, train_mask, validation, resume)
        checkpoint = directory / f"weights-{identity}.pt"
        torch.save(fitted.state_dict(), checkpoint)
    else:
        fitted = baseline(model, config)
        fitted.fit(z[train_mask].reshape(int(train_mask.sum()), -1), y[train_mask])
        history, parameters = [], int(fitted.coef_.size+fitted.intercept_.size) if model == "logistic" else None
        if model == "xgboost":
            checkpoint = directory / f"weights-{identity}.json"
            fitted.save_model(checkpoint)
        else:
            checkpoint = directory / f"weights-{identity}.joblib"
            joblib.dump(fitted, checkpoint)
    duration = time.perf_counter() - started
    output = logits(fitted, model, z)
    validator = LogisticRegression(C=10).fit(output[validation, None], y[validation])
    a, b = float(validator.coef_[0, 0]), float(validator.intercept_[0])
    p = expit(output * a + b)
    raw_p = expit(output)
    threshold = select_threshold(y[validation], p[validation])
    precision, recall, _ = metrics.precision_recall_curve(y[test], p[test])
    fpr, tpr, _ = metrics.roc_curve(y[test], p[test])
    start = time.perf_counter()
    for _ in range(16):
        logits(fitted, model, z[:1])
    latency = (time.perf_counter() - start)*1000/16
    subsample = np.random.default_rng(config["seed"]).choice(np.flatnonzero(test), 700, replace=False)
    importance = []
    if model in ("lstm", "gru", "xgboost", "logistic"):
        importance = permutation_importance(fitted, model, z[subsample], y[subsample], spec["names"], config["seed"])
    groups = []
    indices = cohort.reset_index(drop=True)
    for field in ("code_module", "age_band", "disability"):
        for value, subset in indices[test].groupby(field, observed=True):
            ix = subset.index.to_numpy()
            group = {"dimension": field, "group": value, "n": len(ix)}
            if len(ix) >= 100 and min(y[ix].sum(), len(ix)-y[ix].sum()) >= 20:
                group["metrics"] = as_metrics(y[ix], p[ix], threshold)
            groups.append(group)
    stored = cohort[["enrollment_id", "student", "code_module", "code_presentation", "partition", "target"]].copy()
    stored["probability"] = p
    stored["raw_probability"] = raw_p
    prediction_path = directory / f"predictions-{identity}.parquet"
    stored.to_parquet(prediction_path, index=False)
    return {
        "checkpoint": descriptor(checkpoint), "preprocessor": descriptor(feature_entry),
        "predictions": descriptor(prediction_path), "calibrator": {"method": "Platt scaling", "coefficient": a, "intercept": b},
        "threshold": threshold, "threshold_selection": "Maximum validation F1",
        "duration_seconds": duration, "inference_ms": latency, "parameters": parameters,
        "validation": as_metrics(y[validation], p[validation], threshold, raw_p[validation]),
        "test": as_metrics(y[test], p[test], threshold, raw_p[test]),
        "history": history, "best_epoch": max(history, key=lambda h: h["validation_ap"])["epoch"] if history else None,
        "roc": summarize_points(fpr, tpr), "pr": summarize_points(recall, precision),
        "calibration": calibration_curve(y[test], p[test]), "raw_calibration": calibration_curve(y[test], raw_p[test]),
        "groups": groups, "importance": importance,
    }


def permutation_importance(fitted, model, x, y, names, seed):
    rng = np.random.default_rng(seed)
    base = metrics.average_precision_score(y, logits(fitted, model, x))
    result = []
    for index, name in enumerate(names):
        drops = []
        for _ in range(2):
            modified = x.copy()
            modified[:, :, index] = x[rng.permutation(len(x)), :, index]
            drops.append(base - metrics.average_precision_score(y, logits(fitted, model, modified)))
        result.append({"name": name, "label": label(name), "ap_drop": float(np.mean(drops)), "n": len(x)})
    return sorted(result, key=lambda value: -value["ap_drop"])


def train(config, resume, replicate=None):
    torch.set_num_threads(config["threads"])
    spec = read_json(DATA / "features.json")
    x = np.load(DATA / "features.npy", mmap_mode="r", allow_pickle=False)
    cohort = pd.read_parquet(DATA / "enrollments.parquet")
    with threadpool_limits(limits=config["threads"]):
        for week in config["horizons"]:
            mask = cohort[f"eligible_{week}"].fillna(False).to_numpy(dtype=bool)
            for model in config["models"]:
                experiment(model, week, config, spec, x[mask, :week], cohort[mask], resume, replicate)
