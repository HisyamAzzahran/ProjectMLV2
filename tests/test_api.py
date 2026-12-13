import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine

from services.api import store
from services.api.main import app

ROOT = "/api/v1"


@pytest.fixture
def client(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{(tmp_path / 'tests.sqlite3').as_posix()}")
    monkeypatch.setattr(store, "engine", engine)
    with TestClient(app) as browser:
        yield browser
    engine.dispose()


def find(client):
    response = client.get(ROOT + "/students", params={"week": 4, "model": "gru", "size": 100})
    assert response.status_code == 200
    return next(row for row in response.json()["items"] if row["clicks"] > 0)


def test_overview_pagination_safe_records_and_eligibility(client):
    summary = client.get(ROOT + "/dashboard/overview").json()
    assert summary["eligible"] == sum(summary["distribution"].values())
    assert summary["eligible"] >= summary["students"]
    assert summary["test"]["n"] > 1000
    one = client.get(ROOT + "/students", params={"size": 2}).json()
    two = client.get(ROOT + "/students", params={"size": 2, "page": 2}).json()
    assert all(row not in two["items"] for row in one["items"])
    tables = client.get(ROOT + "/data/tables/studentAssessment?size=3").json()
    assert {"id_student", "final_result", "score"}.isdisjoint(tables["columns"])
    enrollment = store.data_read("enrollments.parquet", "parquet")
    ineligible = enrollment.loc[~enrollment.eligible_4].iloc[0].enrollment_id
    reply = client.post(ROOT + "/predictions", json={"enrollment_id": ineligible, "week": 4})
    assert reply.status_code == 409
    assert client.get(ROOT + "/students?week=3").status_code == 422


def test_prediction_attribution_and_what_if_consistency(client):
    row = find(client)
    base = ROOT + "/enrollments/" + row["enrollment_id"]
    params = {"week": 4, "model": "gru"}
    recognized = client.get(base + "/explanations", params=params).json()
    assert recognized["method"] == "Integrated Gradients"
    assert len(recognized["features"][0]["weekly"]) == 4
    assert abs(recognized["residual"]) < .05
    assert {row["group"] for row in recognized["ablations"]} == {"VLE behavior", "Assessment behavior", "Course context"}
    assert all(0 <= row["probability"] <= 1 for row in recognized["ablations"])
    data = client.get(base + "/activity", params=params).json()
    counts = [item["clicks"] for item in data]
    request = params | {"enrollment_id": row["enrollment_id"], "clicks": counts}
    same = client.post(ROOT + "/predictions/what-if", json=request)
    assert same.status_code == 200, same.text
    assert same.json()["delta"] == pytest.approx(0, abs=1e-6)
    request["clicks"][-1] += 50
    changed = client.post(ROOT + "/predictions/what-if", json=request)
    assert changed.status_code == 200, changed.text
    assert changed.json()["simulated"]["probability"] != changed.json()["original"]["probability"]


def test_csv_validates_rows_and_upload_size(client):
    template = client.get(ROOT + "/predictions/template?week=2").text
    response = client.post(ROOT + "/predictions/batch", json={"csv_text": template, "model": "lstm", "week": 2})
    assert response.status_code == 200, response.text
    assert response.json()["items"][0]["case_id"] == "EXAMPLE1"
    for malformed in (template.replace("EXAMPLE1", "=run()"), template.rsplit("\r\n", 2)[0], "bad,header\nx,z\n"):
        response = client.post(ROOT + "/predictions/batch", json={"csv_text": malformed, "week": 2})
        assert response.status_code == 422
    big = client.post(ROOT + "/predictions/batch", json={"csv_text": "x" * 310_000, "week": 2})
    assert big.status_code in (413, 422)


def test_capacity_and_retro_split(client):
    request = {"model": "gru", "week": 4, "partition": "test", "threshold": .2, "capacity": 12}
    response = client.post(ROOT + "/simulation/capacity", json=request)
    assert response.status_code == 200
    reply = response.json()
    assert reply["partition"] == "test"
    assert reply["metrics"]["alerts"] == 12
    assert reply["metrics"]["tp"] + reply["metrics"]["fp"] == 12
    assert reply["metrics"]["n"] > 1000


def test_intervention_permissions_persistence_and_audit(client):
    case = {"enrollment_id": find(client)["enrollment_id"], "week": 4, "note": "Historical case fixture"}
    assert client.post(ROOT + "/interventions", json=case).status_code == 403
    assert client.post(ROOT + "/session", json={"role": "advisor"}, headers={"Origin": "https://outside.example.com"}).status_code == 403
    assert client.post(ROOT + "/session", json={"role": "advisor"}).status_code == 200
    created = client.post(ROOT + "/interventions", json=case)
    assert created.status_code == 201
    assert client.post(ROOT + "/interventions", json=case).status_code == 409
    response = client.patch(ROOT + f"/interventions/{created.json()['id']}", json={"status": "Under Review", "note": "Plan academic support", "follow_up": "2026-12-07"})
    assert response.status_code == 200
    rows = client.get(ROOT + "/interventions").json()
    assert len(rows) == 1 and rows[0]["status"] == "Under Review"
    assert [event["status"] for event in rows[0]["history"]] == ["Under Review", "New"]
    assert rows[0]["follow_up"] == "2026-12-07"
