"""Read-only analytical access and local transactional case management."""
from datetime import datetime, timezone
from functools import lru_cache
import json
import os
from pathlib import Path

import numpy as np
import pandas as pd
from fastapi import HTTPException
from sqlalchemy import DateTime, ForeignKey, String, Text, create_engine, event, select
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column

from ml.data import ARTIFACTS, DATA, ROOT, TABLES, connect, read_json, sql_path
from ml.models import NAMES, context_dir, manifest
from ml.features import HORIZONS

LOCAL = ROOT / "data" / "local"
LOCAL.mkdir(exist_ok=True, parents=True)


def required(path):
    if not path.is_file():
        raise HTTPException(503, "Run the offline pipeline to prepare the required data")
    return path


@lru_cache(maxsize=24)
def _read(path, version, format):
    return read_json(path) if format == "json" else pd.read_parquet(path)


def data_read(name, format="json"):
    path = required(DATA / name)
    return _read(path, path.stat().st_mtime_ns, format)


def experiments(include_replicates=False):
    results = []
    for model, name in NAMES.items():
        for week in HORIZONS:
            file = context_dir(model, week) / "manifest.json"
            if file.is_file():
                value = _read(file, file.stat().st_mtime_ns, "json")
                results.append(value)
    if include_replicates:
        for file in sorted((ARTIFACTS / "replicates").glob("*/*/manifest.json")):
            results.append(_read(file, file.stat().st_mtime_ns, "json"))
    return results


def completed(model, week):
    file = context_dir(model, week) / "manifest.json"
    if file.is_file():
        value = _read(file, file.stat().st_mtime_ns, "json")
        if value["status"] == "Completed" and value["dataset_version"] == data_read("dataset.json")["sha256"]:
            return value
    raise HTTPException(503, "The selected model and horizon have no completed experiment")


def predictions(model, week):
    meta = completed(model, week)
    file = required(context_dir(model, week) / meta["predictions"]["file"])
    return _read(file, file.stat().st_mtime_ns, "parquet"), meta


def enrollment(id):
    data = data_read("enrollments.parquet", "parquet")
    matches = data.loc[data.enrollment_id == id]
    if matches.empty:
        raise HTTPException(404, "Enrollment does not exist")
    return matches.iloc[0]


@lru_cache(maxsize=2)
def _matrix(path, version):
    return np.load(path, mmap_mode="r", allow_pickle=False)


def matrix():
    path = required(DATA / "features.npy")
    return _matrix(path, path.stat().st_mtime_ns)


def serial(frame):
    return json.loads(frame.to_json(orient="records"))


SAFE_TABLE = {
    "courses": ["code_module", "code_presentation", "module_presentation_length"],
    "vle": ["code_module", "code_presentation", "activity_type", "week_from", "week_to"],
    "assessments": ["code_module", "code_presentation", "assessment_type", "date", "weight"],
    "studentInfo": ["student", "enrollment_id", "code_module", "code_presentation", "studied_credits", "previous_attempts"],
    "studentRegistration": ["student", "enrollment_id", "code_module", "code_presentation", "date_registration"],
    "studentAssessment": ["student", "enrollment_id", "code_module", "code_presentation", "date_submitted", "is_banked"],
    "studentVle": ["student", "enrollment_id", "code_module", "code_presentation", "date", "sum_click"],
}
# Explorer views intentionally omit raw personal and target fields.
EXPLORER = {
    "studentInfo": "enrollments e",
    "studentRegistration": "enrollments e",
    "studentAssessment": "(studentAssessment s JOIN assessments a USING(id_assessment)) JOIN enrollments e USING (code_module, code_presentation, id_student)",
    "studentVle": "studentVle v JOIN enrollments e USING (code_module, code_presentation, id_student)",
}


def table_rows(name, module, search, page, size):
    if name not in SAFE_TABLE:
        raise HTTPException(404, "Unknown OULAD table")
    where, params = [], []
    if module:
        where.append("code_module = ?")
        params.append(module)
    if search:
        search_columns = [c for c in ("student", "enrollment_id", "code_presentation", "activity_type", "assessment_type") if c in SAFE_TABLE[name]]
        where.append("(" + " OR ".join(f"contains(lower({col}),lower(?))" for col in search_columns) + ")")
        params.extend([search] * len(search_columns))
    filtered = " WHERE " + " AND ".join(where) if where else ""
    with connect() as db:
        for table in {name, "enrollments", *({"assessments"} if name == "studentAssessment" else set())}:
            path = required(DATA / f"{table}.parquet")
            db.execute(f'CREATE VIEW "{table}" AS SELECT * FROM read_parquet({sql_path(path)})')
        query = f"FROM {EXPLORER.get(name, name)}{filtered}"
        columns = SAFE_TABLE[name]
        total = db.execute(f"SELECT count(*) {query}", params).fetchone()[0]
        records = db.execute(f"SELECT {','.join(columns)} {query} LIMIT ? OFFSET ?", [*params, size, (page-1)*size]).fetchall()
    return {"columns": columns, "total": total, "page": page, "size": size,
            "items": [dict(zip(columns, row)) for row in records]}


def utc():
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class Case(Base):
    __tablename__ = "cases"
    id: Mapped[int] = mapped_column(primary_key=True)
    enrollment_id: Mapped[str] = mapped_column(String(25), index=True, unique=True)
    status: Mapped[str] = mapped_column(String(25))
    advisor: Mapped[str] = mapped_column(String(50))
    support: Mapped[str] = mapped_column(String(500))
    follow_up: Mapped[str | None] = mapped_column(String(10))
    created: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc)


class CaseEvent(Base):
    __tablename__ = "case_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    case_id: Mapped[int] = mapped_column(ForeignKey("cases.id"), index=True)
    status: Mapped[str] = mapped_column(String(25))
    note: Mapped[str] = mapped_column(Text)
    advisor: Mapped[str] = mapped_column(String(50))
    support: Mapped[str] = mapped_column(String(500))
    follow_up: Mapped[str | None] = mapped_column(String(10))
    created: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc)


database_path = Path(os.getenv("SAEWS_DB_PATH", LOCAL / "saews.sqlite3"))
database_path.parent.mkdir(parents=True, exist_ok=True)
engine = create_engine(f"sqlite:///{database_path.as_posix()}", connect_args={"timeout": 10})


@event.listens_for(engine, "connect")
def configure_sqlite(connection, _):
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute("PRAGMA journal_mode = WAL")


def list_cases(enrollment_id=None):
    with Session(engine) as session:
        query = select(Case).order_by(Case.id.desc())
        if enrollment_id:
            query = query.where(Case.enrollment_id == enrollment_id)
        records = session.scalars(query).all()
        if not records:
            return []
        events = session.scalars(select(CaseEvent).where(CaseEvent.case_id.in_([row.id for row in records]))
                                 .order_by(CaseEvent.id.desc())).all()
        history = {}
        for value in events:
            history.setdefault(value.case_id, []).append(record(value))
        return [record(case) | {"history": history.get(case.id, [])} for case in records]


def case_statuses():
    with Session(engine) as session:
        return dict(session.execute(select(Case.enrollment_id, Case.status)).all())


def record(obj):
    result = {col.name: getattr(obj, col.name) for col in obj.__table__.columns}
    result["created"] = obj.created.replace(tzinfo=timezone.utc).isoformat()
    return result


def add_event(session, case, note):
    session.flush()
    session.add(CaseEvent(case_id=case.id, status=case.status, note=note, advisor=case.advisor,
                          support=case.support, follow_up=case.follow_up))
