"""SAEWS FastAPI application.

The service is bound to loopback for a local, single-workspace research prototype.
"""
from contextlib import asynccontextmanager
import csv
import hashlib
import hmac
import io
import os
import secrets
import time
from typing import Annotated, Literal

import numpy as np
from fastapi import APIRouter, Cookie, Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from starlette.middleware.trustedhost import TrustedHostMiddleware

from ml.data import DATA
from ml.features import HORIZONS, label
from ml.models import NAMES, load_predictor
from services.api import analytics as a
from services.api import schemas as s
from services.api import store as st

ORIGINS = {"http://localhost:3000", "http://127.0.0.1:3000"}
WO = Annotated[s.Week, Depends(s.horizon)]
Module = Annotated[str | None, Query(pattern=r"^[A-Z]{3}$")]
Presentation = Annotated[str | None, Query(pattern=r"^20[0-9]{2}[BJ]$")]
Search = Annotated[str | None, Query(max_length=48)]
Page = Annotated[int, Query(ge=1, le=1_000_000)]
Size = Annotated[int, Query(ge=1, le=100)]
COOKIE = "saews_session"


@asynccontextmanager
async def lifespan(app):
    st.Base.metadata.create_all(st.engine)
    supplied = os.getenv("SAEWS_SESSION_SECRET")
    app.state.signing_key = supplied.encode() if supplied else secrets.token_bytes(32)
    yield


app = FastAPI(title="SAEWS Research API", version="1.0", lifespan=lifespan)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=os.getenv("SAEWS_ALLOWED_HOSTS", "127.0.0.1,localhost,testserver").split(","))
app.add_middleware(CORSMiddleware, allow_origins=list(ORIGINS), allow_credentials=True,
                   allow_methods=["GET", "POST", "PATCH", "OPTIONS"], allow_headers=["Content-Type"])
api = APIRouter(prefix="/api/v1")


def local_write(request: Request):
    origin = request.headers.get("origin")
    if origin and origin not in ORIGINS:
        raise HTTPException(403, "Use the local SAEWS workspace origin")
    expected_size = request.headers.get("content-length")
    if expected_size and int(expected_size) > 300_000:
        raise HTTPException(413, "Request exceeds the local upload limit")
    if request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(403, "Cross-site requests are blocked")


def sign(request, token):
    return hmac.new(request.app.state.signing_key, token.encode(), hashlib.sha256).hexdigest()


def get_role(request, token):
    if token:
        pieces = token.split(".")
        if len(pieces) == 3:
            role, expires, signature = pieces
            if expires.isdigit() and int(expires) >= time.time() and hmac.compare_digest(signature, sign(request, f"{role}.{expires}")):
                return role
    return "researcher"


def advisor(request: Request, saews_session: Annotated[str | None, Cookie()] = None):
    local_write(request)
    if get_role(request, saews_session) != "advisor":
        raise HTTPException(403, "Enable the local demo advisor role before editing a case")


@api.post("/session", dependencies=[Depends(local_write)])
def start_session(payload: s.SessionRequest, response: Response, request: Request):
    token = f"{payload.role.value}.{int(time.time())+36_000}"
    response.set_cookie(COOKIE, f"{token}.{sign(request, token)}", max_age=36_000,
                        httponly=True, samesite="strict", secure=False, path="/api/v1")
    return {"role": payload.role.value}


@api.get("/session")
def session_status(request: Request, saews_session: Annotated[str | None, Cookie()] = None):
    return {"role": get_role(request, saews_session)}


@api.get("/health", response_model=s.Health)
def health():
    return {"status": "ok", "dataset_ready": (DATA / "features.json").is_file(),
            "completed_experiments": sum(x["status"] == "Completed" for x in st.experiments(include_replicates=True))}


@api.get("/data/status")
def data_status():
    return health()


@api.get("/data/summary")
def data_summary():
    return st.data_read("dataset.json")


@api.get("/data/schema")
def data_schema():
    return st.data_read("features.json")


@api.get("/data/tables/{table}")
def data_table(table: str, module: Module = None, search: Search = None, page: Page = 1, size: Size = 20):
    return st.table_rows(table, module, search, page, size)


@api.get("/dashboard/overview")
def dashboard(week: WO, model: s.Model = "lstm", module: Module = None, presentation: Presentation = None):
    result = a.overview(model, week, module, presentation)
    result["cases"] = len(st.case_statuses())
    return result


@api.get("/dashboard/engagement")
def engagement(week: WO, model: s.Model = "lstm", module: Module = None):
    return a.overview(model, week, module, None)["activity"]


@api.get("/dashboard/risk-distribution")
def distribution(week: WO, model: s.Model = "lstm", module: Module = None):
    return a.overview(model, week, module, None)["distribution"]


def risk_rows(model, week, module, presentation, search, category, review, sort, descending):
    frame, _ = a.filtered(model, week, module, presentation, search, category)
    statuses = st.case_statuses()
    frame = frame[a.PUBLIC_COLUMNS].assign(review=frame.enrollment_id.map(statuses).astype("string").fillna("Unreviewed"))
    if review:
        frame = frame[frame.review.eq(review)]
    keys, orders = [], []
    for raw in sort.split(","):
        key = a.SORT.get(raw.lstrip("-"))
        if key and key not in keys:
            keys.append(key)
            orders.append(not raw.startswith("-") if "," in sort or raw.startswith("-") else not descending)
    return frame.sort_values(keys or ["probability"], ascending=orders or [False], kind="stable")


@api.get("/students")
def students(week: WO, model: s.Model = "lstm", module: Module = None, presentation: Presentation = None,
             search: Search = None, category: s.Category | None = None, review: s.Status | Literal["Unreviewed"] | None = None,
             sort: Annotated[str, Query(max_length=60)] = "risk", descending: bool = True, page: Page = 1, size: Size = 20):
    frame = risk_rows(model, week, module, presentation, search, category, review, sort, descending)
    return {"items": st.serial(frame.iloc[(page-1)*size:page*size]), "total": len(frame), "page": page, "size": size}


@api.get("/students/export")
def export_students(week: WO, model: s.Model = "lstm", module: Module = None, presentation: Presentation = None,
                    search: Search = None, category: s.Category | None = None,
                    review: s.Status | Literal["Unreviewed"] | None = None,
                    sort: Annotated[str, Query(max_length=60)] = "risk", descending: bool = True):
    frame = risk_rows(model, week, module, presentation, search, category, review, sort, descending)
    return a.as_csv(st.serial(frame), a.PUBLIC_COLUMNS + ["review"], "saews-enrollments.csv")


@api.get("/students/{student_id}/enrollments")
def student_enrollments(student_id: str):
    rows = st.data_read("enrollments.parquet", "parquet")
    return st.serial(rows.loc[rows.student.eq(student_id), ["student", "enrollment_id", "code_module", "code_presentation"]])


@api.get("/enrollments/{enrollment_id}")
def enrollment(enrollment_id: s.EnrollmentId, week: WO, model: s.Model = "lstm"):
    entry = st.enrollment(enrollment_id)
    eligible = bool(entry[f"eligible_{week}"])
    result = {key: str(entry[key]) for key in ("enrollment_id", "student", "code_module", "code_presentation")}
    result.update(eligible=eligible, week=week, model=model)
    if eligible:
        result["prediction"] = a.online(model, week, a.checked_input(enrollment_id, week), "Observed OULAD enrollment")
    else:
        result["prediction"] = None
    rows = st.data_read("enrollments.parquet", "parquet")
    result["related"] = st.serial(rows.loc[rows.student.eq(entry.student), ["enrollment_id", "code_module", "code_presentation"]])
    return result


@api.get("/enrollments/{enrollment_id}/activity")
def enrollment_activity(enrollment_id: s.EnrollmentId, week: WO):
    st.enrollment(enrollment_id)
    activity = st.data_read("weekly.parquet", "parquet")
    return st.serial(activity.loc[activity.enrollment_id.eq(enrollment_id) & activity.week.le(week)])


@api.get("/enrollments/{enrollment_id}/predictions")
def trajectory(enrollment_id: s.EnrollmentId, model: s.Model = "lstm"):
    item = st.enrollment(enrollment_id)
    series = []
    for week in HORIZONS:
        point = {"week": week, "probability": None}
        if item[f"eligible_{week}"]:
            try:
                data, _ = st.predictions(model, week)
                row = data.loc[data.enrollment_id.eq(enrollment_id)]
                if not row.empty:
                    point["probability"] = float(row.probability.iloc[0])
            except HTTPException as error:
                if error.status_code != 503:
                    raise
        series.append(point)
    return series


@api.get("/enrollments/{enrollment_id}/explanations")
def explanation(enrollment_id: s.EnrollmentId, week: WO, model: s.Model = "lstm"):
    inputs = a.checked_input(enrollment_id, week)
    st.completed(model, week)
    return load_predictor(model, week).explain(inputs, st.data_read("features.json")["names"])


@api.get("/enrollments/{enrollment_id}/walkthrough")
def walkthrough(enrollment_id: s.EnrollmentId, week: WO, model: s.Model = "lstm"):
    inputs = a.checked_input(enrollment_id, week)
    st.completed(model, week)
    engine = load_predictor(model, week)
    return {"layers": engine.walkthrough(inputs), "features": st.data_read("features.json")["features"],
            "sequence": inputs[0].tolist(), "result": a.online(model, week, inputs, "Observed OULAD enrollment")}


@api.get("/cohorts")
def cohorts(week: WO, model: s.Model = "lstm"):
    rows = a.overview(model, week, None, None)
    return rows["modules"]


@api.get("/cohorts/compare")
def compare(week: WO, model: s.Model = "lstm", left: Module = "AAA", right: Module = "BBB",
            left_presentation: Presentation = None, right_presentation: Presentation = None):
    groups = []
    weekly = st.data_read("weekly.parquet", "parquet")
    enrollments = st.data_read("enrollments.parquet", "parquet")
    resources = st.data_read("features.json")["resources"]
    for module, presentation in ((left, left_presentation), (right, right_presentation)):
        frame, _ = a.filtered(model, week, module, presentation)
        rows = weekly.loc[weekly.enrollment_id.isin(frame.enrollment_id) & weekly.week.le(week)]
        subset = enrollments.loc[enrollments.enrollment_id.isin(frame.enrollment_id)]
        outcomes = {str(key): int(val) for key, val in subset.outcome.value_counts().items()}
        groups.append({"module": module, "presentation": presentation,
                       "summary": a.overview(model, week, module, presentation),
                       "outcomes": outcomes,
                       "resources": [{"name": label(n), "per_enrollment": float(rows[n].sum()/max(1, len(frame)))}
                                     for n in resources]})
    return groups


def brief(meta):
    keys = ("id", "model", "name", "horizon", "seed", "dataset_version", "features", "status", "started_at",
            "threshold", "validation", "test", "duration_seconds", "parameters", "inference_ms", "config", "best_epoch", "replicate")
    return {key: meta[key] for key in keys if key in meta}


@api.get("/models")
def models():
    return [brief(meta) for meta in st.experiments()]


@api.get("/experiments")
def experiment_list():
    return [brief(meta) for meta in st.experiments(include_replicates=True)]


@api.get("/experiments/{experiment_id}")
def experiment(experiment_id: str):
    selected = next((meta for meta in st.experiments(include_replicates=True) if meta["id"] == experiment_id), None)
    if not selected:
        raise HTTPException(404, "Unknown experiment")
    return selected


@api.get("/models/{model}")
def model_details(model: s.Model, week: WO):
    return st.completed(model, week)


@api.get("/models/{model}/metrics")
def model_metrics(model: s.Model, week: WO):
    meta = st.completed(model, week)
    return {key: meta[key] for key in ("validation", "test", "roc", "pr", "threshold", "groups")}


@api.get("/models/{model}/training-history")
def history(model: s.Model, week: WO):
    return st.completed(model, week)["history"]


@api.get("/models/{model}/calibration")
def calibration(model: s.Model, week: WO):
    rows, meta = st.predictions(model, week)
    probabilities = rows.loc[rows.partition.eq("test"), "probability"]
    counts, edges = np.histogram(probabilities, bins=np.linspace(0, 1, 11))
    bins = [{"lo": float(lo), "hi": float(hi), "count": int(count)} for lo, hi, count in zip(edges, edges[1:], counts)]
    return {key: meta[key] for key in ("calibration", "raw_calibration", "calibrator")} | {"bins": bins}


@api.get("/models/{model}/architecture")
def architecture(model: s.Model, week: WO):
    meta = st.completed(model, week)
    return {"model": meta["name"], "parameters": meta["parameters"], "hidden": meta["config"]["hidden"],
            "features": len(st.data_read("features.json")["names"]), "steps": week,
            "recurrent_layers": 1 if model in ("lstm", "gru") else 0, "dropout": .25 if model in ("lstm", "gru") else None}


@api.post("/predictions", dependencies=[Depends(local_write)], response_model=s.RiskPrediction)
def predict(payload: s.Prediction):
    if (payload.enrollment_id is None) == (payload.manual is None):
        raise HTTPException(422, "Choose one input source")
    if payload.enrollment_id:
        inputs = a.checked_input(payload.enrollment_id, payload.week)
        kind = "Observed OULAD enrollment"
    else:
        inputs = a.manual_inputs(payload.manual, payload.week)
        kind = "User-entered scenario"
    return a.online(payload.model, payload.week, inputs, kind)


@api.get("/predictions/template")
def template(week: WO):
    columns = ["case_id", "week", *s.Observation.model_fields]
    rows = [{"case_id": "EXAMPLE1", "week": index+1, "clicks": 10, "active_days": 1,
             "resources": 1, "inactive_tail": 0, "due": 0, "submitted": 0, "late": 0,
             "overdue": 0, "mean_delay": 0, "resource_type": "homepage"} for index in range(week)]
    return a.as_csv(rows, columns, "saews-input-template.csv")


@api.post("/predictions/batch", dependencies=[Depends(local_write)])
def batch(payload: s.Batch):
    groups = {}
    try:
        parser = csv.DictReader(io.StringIO(payload.csv_text.lstrip("\ufeff")), strict=True)
        expected = {"case_id", "week", *s.Observation.model_fields}
        if parser.fieldnames is None or len(parser.fieldnames) != len(expected) or set(parser.fieldnames) != expected:
            raise ValueError("CSV headers must match the provided template")
        for index, item in enumerate(parser):
            if index >= 400 or None in item or None in item.values():
                raise ValueError("CSV row limit or field count exceeded")
            case_id = item.pop("case_id")
            if not (1 <= len(case_id) <= 32 and case_id.isascii() and case_id.replace("_", "").isalnum()):
                raise ValueError("Case ID must contain 1 to 32 ASCII letters, digits or underscores")
            week = int(item.pop("week"))
            rows = groups.setdefault(case_id, {})
            if week in rows or not 1 <= week <= payload.week:
                raise ValueError("Each case needs one row for every observed week")
            rows[week] = s.Observation.model_validate(item)
        if not groups:
            raise ValueError("CSV contains no observation rows")
    except (csv.Error, ValueError, ValidationError) as error:
        raise HTTPException(422, str(error)[:250]) from error
    results = []
    for key, rows in groups.items():
        if len(rows) != payload.week:
            raise HTTPException(422, f"Case {key} must include all observed weeks")
        inputs = a.manual_inputs(s.Manual(rows=[rows[i] for i in sorted(rows)]), payload.week)
        result = a.online(payload.model, payload.week, inputs, "User-entered CSV scenario")
        results.append({"case_id": key, **result})
    return {"items": results}


@api.post("/predictions/what-if", dependencies=[Depends(local_write)])
def what_if(payload: s.Scenario):
    return a.what_if(payload)


@api.post("/simulation/threshold", dependencies=[Depends(local_write)])
@api.post("/simulation/capacity", dependencies=[Depends(local_write)])
def threshold(payload: s.Simulation):
    return a.simulation(payload)


@api.get("/interventions")
def interventions(enrollment_id: s.EnrollmentId | None = None):
    return st.list_cases(enrollment_id)


@api.post("/interventions", status_code=201, dependencies=[Depends(advisor)])
def new_case(payload: s.NewCase):
    a.checked_input(payload.enrollment_id, payload.week)
    try:
        with Session(st.engine, expire_on_commit=False) as db, db.begin():
            case = st.Case(enrollment_id=payload.enrollment_id, status="New", advisor=payload.advisor,
                           support=payload.support, follow_up=payload.follow_up.isoformat() if payload.follow_up else None)
            db.add(case)
            st.add_event(db, case, payload.note)
        return st.record(case)
    except IntegrityError as error:
        raise HTTPException(409, "A review case already exists for this enrollment") from error


@api.patch("/interventions/{case_id}", dependencies=[Depends(advisor)])
def update_case(case_id: int, payload: s.CaseUpdate):
    with Session(st.engine, expire_on_commit=False) as db, db.begin():
        case = db.get(st.Case, case_id)
        if not case:
            raise HTTPException(404, "Review case does not exist")
        case.status = payload.status
        if payload.advisor:
            case.advisor = payload.advisor
        if payload.support is not None:
            case.support = payload.support
        if "follow_up" in payload.model_fields_set:
            case.follow_up = payload.follow_up.isoformat() if payload.follow_up else None
        st.add_event(db, case, payload.note)
    return st.record(case)


app.include_router(api)
