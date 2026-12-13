"""Temporal primitives and feature derivation shared by the batch and online paths."""
from hashlib import sha256
import re

import numpy as np
import pandas as pd

from ml.data import COURSE, DATA, KEY, sql_path, write_json

HORIZONS = (2, 4, 6, 8)
SCHEMA_VERSION = "weekly-v2"
STATIC = ("previous_attempts", "studied_credits", "course_days")
PRIMITIVES = ("clicks", "active_days", "resources", "last_active_day", "inactive_tail",
              "due", "submitted", "on_time", "late", "overdue", "due_completed",
              "mean_delay", "last_submission_day")
DERIVED = ("clicks_per_active_day", "cumulative_clicks", "cumulative_active_days", "inactivity_streak",
           "days_since_click", "weekly_click_change", "rolling_mean_clicks", "click_variability",
           "resource_diversity", "completion_ratio", "days_since_submission")
LABELS = {
    "last_active_day": "Latest active course day", "inactive_tail": "Inactive days at end of week",
    "due": "Assessments due to date", "submitted": "Submissions observed to date",
    "on_time": "On-time submissions to date", "late": "Late submissions to date",
    "overdue": "Past-due assessments without submission", "due_completed": "Due assessments completed",
    "mean_delay": "Mean submission day minus deadline", "last_submission_day": "Latest observed submission day",
    "clicks": "Recorded clicks", "resources": "Unique resources accessed", "course_days": "Course duration",
    "click_variability": "Observed weekly click variability",
}


def label(name):
    if name.startswith("resource_") and name != "resource_diversity":
        return f"{name.removeprefix('resource_').replace('_', ' ').capitalize()} clicks"
    return LABELS.get(name, name.replace("_", " ").capitalize())


def eligible(registration, withdrawal, weeks):
    cutoff = weeks * 7
    return ((registration < cutoff).fillna(False) & ((withdrawal >= cutoff) | pd.isna(withdrawal))).astype(bool)


def pseudonym(kind, *values):
    code = ":".join(map(str, values))
    return kind + "-" + sha256(f"saews-oulad-v1:{kind}:{code}".encode()).hexdigest()[:16].upper()


def split_students(students, seed=1729):
    groups = np.unique(students)
    rng = np.random.default_rng(seed)
    rng.shuffle(groups)
    first, second = int(len(groups) * .7), int(len(groups) * .85)
    return dict(zip(groups, ["train"] * first + ["validation"] * (second-first) + ["test"] * (len(groups)-second)))


def feature_names(resource_names):
    return list(PRIMITIVES + STATIC + DERIVED) + resource_names


def derive(raw, resource_names):
    """Vectorize one or many chronological prefixes over the first two axes."""
    days = np.arange(1, raw["clicks"].shape[1] + 1) * 7
    clicks, active = raw["clicks"], raw["active_days"]
    latest_click = np.maximum.accumulate(raw["last_active_day"], axis=1)
    since_click = days - 1 - latest_click
    cumulative_clicks = np.cumsum(clicks, axis=1)
    cumulative_active = np.cumsum(active, axis=1)
    counts = np.stack([raw[name] for name in resource_names], axis=-1)
    shares = counts / np.maximum(clicks[..., None], 1)
    entropy = -(shares * np.log(np.maximum(shares, 1e-12))).sum(axis=-1)
    rolling = np.stack([clicks[:, max(i-2, 0):i+1].mean(axis=1) for i in range(len(days))], axis=1)
    variability = np.stack([clicks[:, :i+1].std(axis=1) for i in range(len(days))], axis=1)
    extra = (clicks / np.maximum(active, 1), cumulative_clicks, cumulative_active, since_click,
             since_click, np.diff(clicks, prepend=clicks[:, :1], axis=1), rolling, variability,
             entropy, raw["due_completed"] / np.maximum(raw["due"], 1),
             np.where(raw["last_submission_day"] == -999, days, days - 1 - raw["last_submission_day"]))
    columns = [raw[name] for name in PRIMITIVES + STATIC] + list(extra) + [raw[n] for n in resource_names]
    return np.stack(columns, axis=-1).astype(np.float32)


def activity_sql(types, cutoff=56):
    # Resource names in the archive must be identifier-safe before constructing SQL.
    if not all(re.fullmatch(r"[a-z][a-z0-9_]*", n) for n in types):
        raise ValueError("Unexpected resource category")
    categories = "".join(
        f",sum(CASE WHEN v.activity_type='{name}' THEN s.sum_click ELSE 0 END) AS resource_{name}"
        for name in types
    )
    return f"""
        SELECT {KEY}, floor(s.date/7)::INTEGER + 1 AS week,
            sum(s.sum_click) clicks, count(DISTINCT s.date) active_days,
            count(DISTINCT s.id_site) resources, max(s.date) last_active_day {categories}
        FROM studentVle s JOIN vle v USING(code_module,code_presentation,id_site)
        WHERE s.date >= 0 AND s.date < {int(cutoff)} AND s.sum_click > 0
        GROUP BY ALL
    """


def assessment_sql(weeks=8):
    return f"""
        WITH scheduled AS (
            SELECT {COURSE}, id_assessment, date deadline
            FROM assessments WHERE assessment_type <> 'Exam' AND date IS NOT NULL
        ), observed AS (
            SELECT id_assessment,id_student,min(date_submitted) submission
            FROM studentAssessment WHERE is_banked=0 AND date_submitted < {weeks*7}
            GROUP BY ALL
        )
        SELECT {KEY}, w.week,
            count(*) FILTER (WHERE a.deadline < w.week*7) due,
            count(*) FILTER (WHERE b.submission < w.week*7) submitted,
            count(*) FILTER (WHERE b.submission < w.week*7 AND b.submission <= a.deadline) on_time,
            count(*) FILTER (WHERE b.submission < w.week*7 AND b.submission > a.deadline) late,
            count(*) FILTER (WHERE a.deadline < w.week*7 AND (b.submission IS NULL OR b.submission >= w.week*7)) overdue,
            count(*) FILTER (WHERE a.deadline < w.week*7 AND b.submission < w.week*7) due_completed,
            avg(b.submission-a.deadline) FILTER (WHERE b.submission < w.week*7) mean_delay,
            max(b.submission) FILTER (WHERE b.submission < w.week*7) last_submission_day
        FROM studentInfo i JOIN scheduled a USING(code_module,code_presentation)
        LEFT JOIN observed b USING(id_assessment,id_student)
        CROSS JOIN range(1,{weeks+1}) w(week)
        GROUP BY ALL
    """


def prepare(connection, meta):
    types = meta["resource_types"]
    resources = [f"resource_{value}" for value in types]
    enrollment = connection.execute(f"""
        SELECT {KEY}, s.final_result outcome, s.num_of_prev_attempts previous_attempts,
            s.studied_credits, c.module_presentation_length course_days, s.age_band, s.disability,
            r.date_registration, r.date_unregistration
        FROM studentInfo s JOIN studentRegistration r USING(code_module,code_presentation,id_student)
        JOIN courses c USING(code_module,code_presentation)
        ORDER BY {KEY}
    """).df()
    enrollment["enrollment_id"] = [pseudonym("EN", *row) for row in enrollment[list(KEY.split(","))].itertuples(index=False, name=None)]
    enrollment["student"] = [pseudonym("ST", value) for value in enrollment.id_student]
    enrollment["partition"] = enrollment.id_student.map(split_students(enrollment.id_student))
    enrollment["target"] = enrollment.outcome.isin(["Fail", "Withdrawn"]).astype(int)
    for week in HORIZONS:
        enrollment[f"eligible_{week}"] = eligible(enrollment.date_registration, enrollment.date_unregistration, week)
    enrollment["row_id"] = np.arange(len(enrollment))
    key_fields = KEY.split(",") + ["week"]
    index = pd.MultiIndex.from_frame(enrollment.loc[enrollment.index.repeat(8), KEY.split(",")].assign(
        week=np.tile(np.arange(1, 9), len(enrollment))))
    weekly = connection.execute(activity_sql(types)).df().set_index(key_fields).reindex(index)
    assessments = connection.execute(assessment_sql()).df().set_index(key_fields).reindex(index)
    weekly = weekly.join(assessments)
    weekly["last_active_day"] = weekly["last_active_day"].fillna(-1)
    weekly["last_submission_day"] = weekly["last_submission_day"].fillna(-999)
    weekly = weekly.fillna(0)
    weekly["inactive_tail"] = (index.get_level_values("week")*7 - 1 - weekly.last_active_day).clip(lower=0, upper=7)
    raw = {name: weekly[name].to_numpy(dtype=np.float32).reshape(-1, 8) for name in PRIMITIVES + tuple(resources)}
    raw.update({name: np.repeat(enrollment[name].to_numpy(dtype=np.float32)[:, None], 8, axis=1) for name in STATIC})
    matrix = derive(raw, resources)
    if not np.isfinite(matrix).all():
        raise ValueError("Non-finite model features")
    np.save(DATA / "features.npy", matrix, allow_pickle=False)
    enrollment.to_parquet(DATA / "enrollments.parquet", index=False)
    display = weekly[["clicks", "active_days", "resources", "submitted", "due", "overdue", *resources]].reset_index()
    display["enrollment_id"] = np.repeat(enrollment.enrollment_id.to_numpy(), 8)
    display.drop(columns=KEY.split(",")).to_parquet(DATA / "weekly.parquet", index=False)
    names = feature_names(resources)
    spec = {
        "version": SCHEMA_VERSION, "dataset_version": meta["sha256"],
        "names": names, "features": [{"name": name, "label": label(name)} for name in names],
        "resources": resources, "primitives": list(PRIMITIVES), "static": list(STATIC),
        "horizons": list(HORIZONS),
        "partition_students": enrollment.groupby("partition").student.nunique().to_dict(),
        "eligible": {str(week): int(enrollment[f"eligible_{week}"].sum()) for week in HORIZONS},
    }
    write_json(DATA / "features.json", spec)
    return spec
