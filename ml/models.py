"""Model definitions and checkpoint-backed inference."""
from dataclasses import dataclass
from functools import lru_cache

import numpy as np
from scipy.special import expit
import torch
from torch import nn

from ml.data import ARTIFACTS, checksum, read_json
from ml.features import HORIZONS

NAMES = {"lstm": "LSTM", "gru": "GRU", "logistic": "Logistic Regression",
         "dummy": "Dummy Classifier", "forest": "Random Forest", "xgboost": "XGBoost"}


class Recurrent(nn.Module):
    def __init__(self, model, features, hidden, dropout=.25):
        super().__init__()
        self.kind = model
        self.recurrent = {"lstm": nn.LSTM, "gru": nn.GRU}[model](features, hidden, batch_first=True)
        self.head = nn.Sequential(nn.LayerNorm(hidden), nn.Linear(hidden, hidden // 2),
                                  nn.GELU(), nn.Dropout(dropout), nn.Linear(hidden // 2, 1))

    def forward(self, sequence):
        hidden, _ = self.recurrent(sequence)
        return self.head(hidden[:, -1]).squeeze(-1)


def context_dir(model, week):
    if model not in NAMES or week not in HORIZONS:
        raise ValueError("Unknown model or observation horizon")
    return ARTIFACTS / f"{model}-w{week}"


def manifest(model, week):
    path = context_dir(model, week) / "manifest.json"
    if not path.is_file():
        raise FileNotFoundError(f"{NAMES[model]} Week {week} has no experiment")
    return read_json(path)


def logit(probability):
    p = np.clip(probability, 1e-6, 1-1e-6)
    return np.log(p / (1-p))


def logits(built, model, values):
    if model in ("lstm", "gru"):
        with torch.inference_mode():
            batches = torch.from_numpy(values).split(512)
            return torch.cat([built(batch) for batch in batches]).numpy()
    return logit(built.predict_proba(values.reshape(len(values), -1))[:, 1])


@dataclass
class Predictor:
    model: str
    metadata: dict
    fitted: object
    mean: np.ndarray
    scale: np.ndarray

    def standardize(self, inputs):
        return ((inputs-self.mean)/self.scale).astype(np.float32)

    def probability(self, inputs):
        return self.calibrated(self.standardize(inputs))

    def calibrated(self, standardized):
        raw = logits(self.fitted, self.model, standardized)
        calibrator = self.metadata["calibrator"]
        return expit(raw * calibrator["coefficient"] + calibrator["intercept"])

    def walkthrough(self, inputs):
        if self.model not in ("lstm", "gru"):
            return None
        sequence = torch.from_numpy(self.standardize(inputs))
        with torch.inference_mode():
            hidden, _ = self.fitted.recurrent(sequence)
            output = self.fitted(sequence)
        return {"shape": list(sequence.shape), "hidden": hidden[0].numpy().tolist(),
                "logit": float(output[0]), "raw_sigmoid": float(torch.sigmoid(output[0]))}

    def explain(self, inputs, names):
        from ml.features import label

        values = self.standardize(inputs)
        if self.model in ("lstm", "gru"):
            from captum.attr import IntegratedGradients
            output, delta = IntegratedGradients(self.fitted).attribute(
                torch.from_numpy(values), n_steps=32, return_convergence_delta=True
            )
            attrs = output.detach().numpy()[0]
            method, unit = "Integrated Gradients", "raw logit"
            with torch.inference_mode():
                baseline = float(self.fitted(torch.zeros_like(torch.from_numpy(values)))[0])
            residual = float(delta[0])
        else:
            # Group replacement is evaluated one (week, feature) at a time, in one batch.
            rows = np.repeat(values, values.shape[1]*values.shape[2], axis=0)
            weeks, features = np.indices(values.shape[1:]).reshape(2, -1)
            rows[np.arange(len(rows)), weeks, features] = 0
            actual = logits(self.fitted, self.model, values)[0]
            attrs = (actual-logits(self.fitted, self.model, rows)).reshape(values.shape[1:])
            method, unit, baseline, residual = "Feature replacement", "raw logit difference", None, None
        ranking = np.argsort(-np.abs(attrs).sum(axis=0))[:10]
        ablations = self.ablate(values, names)
        return {"method": method, "unit": unit, "baseline": baseline, "residual": residual,
                "features": [{"name": names[i], "label": label(names[i]), "contribution": float(attrs[:, i].sum()),
                              "weekly": attrs[:, i].tolist()} for i in ranking],
                "ablations": ablations}

    def ablate(self, values, names):
        from ml.features import STATIC

        assessment = {"due", "submitted", "on_time", "late", "overdue", "due_completed",
                      "mean_delay", "last_submission_day", "completion_ratio", "days_since_submission"}
        groups = {"VLE behavior": [], "Assessment behavior": [], "Course context": []}
        for index, name in enumerate(names):
            group = "Assessment behavior" if name in assessment else "Course context" if name in STATIC else "VLE behavior"
            groups[group].append(index)
        scenarios = np.repeat(values, len(groups) + 1, axis=0)
        for index, columns in enumerate(groups.values(), start=1):
            scenarios[index, :, columns] = 0
        scores = self.calibrated(scenarios)
        return [{"group": group, "probability": float(value), "change": float(value-scores[0])}
                for group, value in zip(groups, scores[1:])]


def _check(directory, entry):
    path = directory / entry["file"]
    if path.resolve().parent != directory.resolve() or not path.is_file() or checksum(path) != entry["sha256"]:
        raise ValueError(f"Invalid local artifact: {path.name}")
    return path


@lru_cache(maxsize=18)
def _load(model, week, manifest_version):
    import joblib

    directory = context_dir(model, week)
    meta = manifest(model, week)
    model_path = _check(directory, meta["checkpoint"])
    prep = read_json(_check(directory, meta["preprocessor"]))
    if model in ("lstm", "gru"):
        torch.set_num_threads(2)
        fitted = Recurrent(model, len(prep["mean"]), meta["config"]["hidden"])
        fitted.load_state_dict(torch.load(model_path, map_location="cpu", weights_only=True))
        fitted.eval()
    elif model == "xgboost":
        from xgboost import XGBClassifier
        fitted = XGBClassifier(n_jobs=2)
        fitted.load_model(model_path)
    else:
        # Scikit-learn files originate exclusively in the local offline training command.
        fitted = joblib.load(model_path)
    return Predictor(model, meta, fitted, np.asarray(prep["mean"], dtype=np.float32),
                     np.asarray(prep["scale"], dtype=np.float32))


def load_predictor(model, week):
    path = context_dir(model, week) / "manifest.json"
    if not path.is_file() or manifest(model, week)["status"] != "Completed":
        raise FileNotFoundError("The selected experiment has no completed checkpoint")
    return _load(model, week, path.stat().st_mtime_ns)


def risk(probability, threshold):
    if probability >= threshold:
        return "High"
    if probability >= threshold / 2:
        return "Moderate"
    return "Low"
