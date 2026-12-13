"""Dashboard, retrospective metrics, prediction scenarios and safe exports."""
from functools import lru_cache
import csv
import io

from fastapi import HTTPException
import numpy as np
import pandas as pd

from ml.data import DATA
from ml.features import PRIMITIVES, STATIC, derive
from ml.models import load_predictor, risk
from ml.training import as_metrics
from services.api.store import completed, data_read, enrollment, matrix, predictions, required, serial

PUBLIC_COLUMNS = ["enrollment_id", "student", "code_module", "code_presentation", "probability",
                  "category", "clicks", "click_change", "days_inactive", "completion", "overdue"]
SORT = dict(risk="probability", clicks="clicks", change="click_change", completion="completion",
            inactivity="days_inactive", student="student", module="code_module")


def recommendations(row):
    names = []
    if row["days_inactive"] >= 7:
        names.append("Offer an academic check-in and review resource access.")
    if row["overdue"] > 0:
        names.append("Offer assignment planning for overdue work.")
    if row.get("click_change", 0) < -20:
        names.append("Discuss whether tutorial or resource support would help.")
    return names or ["Review the timeline and confirm whether support would be helpful."]


@lru_cache(maxsize=16)
def risk_frame(model, week, _prediction_checksum):
    data, meta = predictions(model, week)
    columns = data_read("features.json")["names"]
    enrollment_data = data_read("enrollments.parquet", "parquet")
    match = enrollment_data.loc[enrollment_data[f"eligible_{week}"], ["enrollment_id", "row_id"]]
    result = data.merge(match, on="enrollment_id", validate="one_to_one")
    x = matrix()[result.row_id.to_numpy(), week-1, :]
    for name, feature in (("clicks", "clicks"), ("click_change", "weekly_click_change"),
                          ("days_inactive", "days_since_click"), ("completion", "completion_ratio"),
                          ("overdue", "overdue")):
        result[name] = x[:, columns.index(feature)]
    p = result.probability
    threshold = meta["threshold"]
    result["category"] = np.select([p >= threshold, p >= threshold/2], ["High", "Moderate"], "Low")
    return result


def filtered(model, week, module=None, presentation=None, search=None, category=None):
    meta = completed(model, week)
    result = risk_frame(model, week, meta["predictions"]["sha256"])
    for key, value in (("code_module", module), ("code_presentation", presentation), ("category", category)):
        if value:
            result = result[result[key] == value]
    if search:
        token = search.strip().upper()
        result = result[result.student.str.contains(token, regex=False) | result.enrollment_id.str.contains(token, regex=False)]
    return result, meta


def overview(model, week, module, presentation):
    meta = completed(model, week)
    weekly_stamp = required(DATA / "weekly.parquet").stat().st_mtime_ns
    cache_key = (meta["id"], meta["predictions"]["sha256"], weekly_stamp)
    return _overview(model, week, module, presentation, cache_key).copy()


@lru_cache(maxsize=48)
def _overview(model, week, module, presentation, _cache_key):
    frame, meta = filtered(model, week, module, presentation)
    threshold = meta["threshold"]
    if frame.empty:
        activity = []
    else:
        weekly = data_read("weekly.parquet", "parquet")
        activity = weekly.loc[(weekly.week <= week) & weekly.enrollment_id.isin(frame.enrollment_id)]
        activity = serial(activity.groupby("week", as_index=False).agg(
            clicks=("clicks", "mean"), active_days=("active_days", "mean"),
            submitted=("submitted", "mean"), overdue=("overdue", "mean")))
    counts = frame.category.value_counts()
    by_module = frame.assign(high=frame.category.eq("High")).groupby("code_module", as_index=False).agg(
        population=("student", "size"), high=("high", "sum"), mean_risk=("probability", "mean"))
    queue = serial(frame.nlargest(5, "probability")[PUBLIC_COLUMNS])
    for row in queue:
        row["recommendation"] = recommendations(row)[0]
    return {
        "eligible": len(frame), "students": frame.student.nunique(), "threshold": threshold,
        "coverage": float(frame.category.eq("High").mean()) if len(frame) else 0,
        "distribution": {cat: int(counts.get(cat, 0)) for cat in ("High", "Moderate", "Low")},
        "activity": activity, "modules": serial(by_module), "queue": queue, "test": meta["test"],
        "version": meta["id"], "dataset_version": meta["dataset_version"], "model": meta["name"], "week": week,
    }


def checked_input(id, week):
    item = enrollment(id)
    if not item[f"eligible_{week}"]:
        raise HTTPException(409, "This enrollment was ineligible at the selected cutoff")
    return matrix()[int(item.row_id):int(item.row_id)+1, :week].copy()


def online(model, week, inputs, source):
    spec = data_read("features.json")
    completed(model, week)
    predictor = load_predictor(model, week)
    p = float(predictor.probability(inputs)[0])
    meta = predictor.metadata
    row = dict(zip(spec["names"], inputs[0, -1]))
    return {"probability": p, "category": risk(p, meta["threshold"]), "threshold": meta["threshold"],
            "model": meta["name"], "version": meta["id"], "week": week, "input": source,
            "recommendations": recommendations({"days_inactive": row["days_since_click"], "overdue": row["overdue"],
                                                "click_change": row["weekly_click_change"]})}


def raw_inputs(inputs, spec):
    names = spec["names"]
    return {n: inputs[:, :, names.index(n)].copy() for n in (*PRIMITIVES, *STATIC, *spec["resources"])}


def manual_inputs(payload, week):
    spec = data_read("features.json")
    resources = spec["resources"]
    if len(payload.rows) != week:
        raise HTTPException(422, f"Enter exactly {week} weeks of observations")
    data = {name: [] for name in (*PRIMITIVES, *STATIC, *resources)}
    previous_due, previous_submitted, previous_late, last_submission = 0, 0, 0, -999
    for index, row in enumerate(payload.rows, 1):
        resource = f"resource_{row.resource_type}"
        if resource not in resources:
            raise HTTPException(422, f"Week {index}: unknown OULAD resource category")
        if (
            row.clicks < max(row.active_days, row.resources)
            or bool(row.clicks) != bool(row.active_days) or bool(row.clicks) != bool(row.resources)
            or row.active_days + row.inactive_tail > 7 or (not row.clicks and row.inactive_tail != 7)
            or row.submitted < previous_submitted or row.due < previous_due or row.late < previous_late
            or row.late > row.submitted or row.late-previous_late > row.submitted-previous_submitted
            or row.overdue > row.due or row.due-row.overdue > row.submitted
        ):
            raise HTTPException(422, f"Week {index}: activity or cumulative assessment values conflict")
        if row.submitted > previous_submitted:
            last_submission = index*7 - 1
        values = row.model_dump() | {
            "last_active_day": index*7 - 1 - row.inactive_tail if row.active_days else -1,
            "on_time": row.submitted-row.late, "due_completed": row.due-row.overdue,
            "last_submission_day": last_submission,
            **{key: getattr(payload, key) for key in STATIC},
            **{key: row.clicks if key == resource else 0 for key in resources},
        }
        for name in data:
            data[name].append(values[name])
        previous_due, previous_submitted, previous_late = row.due, row.submitted, row.late
    return derive({key: np.asarray([val], dtype=np.float32) for key, val in data.items()}, resources)


def what_if(payload):
    x = checked_input(payload.enrollment_id, payload.week)
    spec = data_read("features.json")
    resources = spec["resources"]
    raw = raw_inputs(x, spec)
    if len(payload.clicks) != payload.week:
        raise HTTPException(422, "Scenario requires one click count per observed week")
    observed = raw["clicks"][0].astype(int).tolist()
    for i, count in enumerate(payload.clicks):
        if count == observed[i]:
            continue
        minimum = int(max(raw["active_days"][0, i], raw["resources"][0, i]))
        if not observed[i] or count < minimum:
            raise HTTPException(422, f"Week {i+1}: preserve recorded days and resources (minimum {minimum} clicks); inactive weeks require an observed resource mix")
        counts = np.array([raw[n][0, i] for n in resources])
        present = counts > 0
        proportional = present + (count-present.sum()) * counts / counts.sum()
        allocation = proportional.astype(int)
        difference = count-allocation.sum()
        if difference:
            allocation[np.argsort(-(proportional-allocation))[:difference]] += 1
        for name, value in zip(resources, allocation):
            raw[name][0, i] = value
        raw["clicks"][0, i] = count
    altered = derive(raw, resources)
    before = online(payload.model, payload.week, x, "Observed")
    after = online(payload.model, payload.week, altered, "Hypothetical")
    predictor = load_predictor(payload.model, payload.week)
    old = predictor.explain(x, spec["names"])
    new = predictor.explain(altered, spec["names"])
    return {"original": before, "simulated": after, "delta": after["probability"]-before["probability"],
            "observed": observed, "hypothetical": payload.clicks, "before": old, "after": new}


def simulation(payload):
    data, meta = predictions(payload.model, payload.week)
    subset = data.loc[data.partition.eq(payload.partition)]
    if payload.module:
        subset = subset.loc[subset.code_module.eq(payload.module)]
    threshold = meta["threshold"] if payload.threshold is None else payload.threshold
    if subset.empty:
        raise HTTPException(404, "No eligible evaluation enrollments match the filters")
    y, p = subset.target.to_numpy(), subset.probability.to_numpy()
    score = as_metrics(y, p, threshold)
    if payload.capacity is not None:
        # Stable pseudonymous order breaks ties at the capacity boundary.
        ordered = subset.sort_values(["probability", "enrollment_id"], ascending=[False, True])
        alert_ids = ordered.loc[ordered.probability.ge(threshold), "enrollment_id"].iloc[:payload.capacity]
        picked = subset.enrollment_id.isin(alert_ids).to_numpy()
        score = as_metrics(y, picked.astype(float), .5)
    curve = []
    for cut in np.linspace(0, 1, 26):
        positive = p >= cut
        tp = int(y[positive].sum())
        alerts = int(positive.sum())
        curve.append({"threshold": float(cut), "precision": tp/max(alerts, 1), "recall": tp/max(int(y.sum()), 1),
                      "alerts": alerts, "coverage": alerts/len(y)})
    return {"partition": payload.partition, "threshold": threshold, "official_threshold": meta["threshold"],
            "capacity": payload.capacity, "metrics": score, "curve": curve}


def as_csv(rows, columns, filename):
    from fastapi.responses import Response
    output = io.StringIO()
    writer = csv.DictWriter(output, fieldnames=columns, extrasaction="ignore")
    writer.writeheader()
    writer.writerows(rows)
    return Response(output.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})
