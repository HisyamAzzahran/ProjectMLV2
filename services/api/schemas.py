"""Public write and filter contracts."""
from datetime import date
from enum import Enum
from typing import Annotated, Literal

from fastapi import Query
from pydantic import BaseModel, ConfigDict, Field

Model = Literal["lstm", "gru", "logistic", "forest", "dummy", "xgboost"]
Week = Literal[2, 4, 6, 8]
Partition = Literal["validation", "test"]
EnrollmentId = Annotated[str, Field(pattern=r"^EN-[0-9A-F]{16}$")]
Count = Annotated[int, Field(ge=0, le=100_000)]
Category = Literal["Low", "Moderate", "High"]
Status = Literal["New", "Under Review", "Support Planned", "Follow-up", "Closed"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


def horizon(week: Annotated[int, Query()] = 4) -> Week:
    from fastapi import HTTPException
    if week not in (2, 4, 6, 8):
        raise HTTPException(422, "Week must be 2, 4, 6, or 8")
    return week


class ModelContext(Strict):
    model: Model = "lstm"
    week: Week = 4


class Observation(Strict):
    clicks: Count
    active_days: Annotated[int, Field(ge=0, le=7)]
    resources: Count
    inactive_tail: Annotated[int, Field(ge=0, le=7)]
    due: Count
    submitted: Count
    late: Count = 0
    overdue: Count
    mean_delay: Annotated[float, Field(ge=-365, le=365)] = 0
    resource_type: Annotated[str, Field(min_length=1, max_length=30)] = "homepage"


class Manual(Strict):
    rows: Annotated[list[Observation], Field(min_length=2, max_length=8)]
    previous_attempts: Annotated[int, Field(ge=0, le=20)] = 0
    studied_credits: Annotated[int, Field(ge=0, le=1000)] = 60
    course_days: Annotated[int, Field(ge=56, le=1000)] = 240


class Prediction(ModelContext):
    enrollment_id: EnrollmentId | None = None
    manual: Manual | None = None


class Batch(ModelContext):
    csv_text: Annotated[str, Field(min_length=10, max_length=260_000)]


class Scenario(ModelContext):
    enrollment_id: EnrollmentId
    clicks: Annotated[list[Count], Field(min_length=2, max_length=8)]


class Simulation(ModelContext):
    partition: Partition = "validation"
    threshold: Annotated[float, Field(ge=0, le=1)] | None = None
    capacity: Annotated[int, Field(ge=0, le=20_000)] | None = None
    module: Annotated[str, Field(pattern=r"^[A-Z]{3}$")] | None = None


class NewCase(Strict):
    enrollment_id: EnrollmentId
    week: Week = 4
    advisor: Literal["Demo advisor", "Research liaison"] = "Demo advisor"
    note: Annotated[str, Field(max_length=2000)] = ""
    support: Annotated[str, Field(max_length=500)] = ""
    follow_up: date | None = None


class CaseUpdate(Strict):
    status: Status
    note: Annotated[str, Field(max_length=2000)] = ""
    support: Annotated[str, Field(max_length=500)] | None = None
    follow_up: date | None = None
    advisor: Literal["Demo advisor", "Research liaison"] | None = None


class DemoRole(str, Enum):
    advisor = "advisor"
    researcher = "researcher"


class SessionRequest(Strict):
    role: DemoRole = DemoRole.advisor


class Health(BaseModel):
    status: str
    dataset_ready: bool
    completed_experiments: int


class RiskPrediction(BaseModel):
    probability: float
    category: Category
    threshold: float
    model: str
    version: str
    week: Week
    input: str
    recommendations: list[str]
