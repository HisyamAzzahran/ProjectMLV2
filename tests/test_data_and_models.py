import hashlib
import numpy as np
import pandas as pd
import pytest
import torch

from ml.data import DATA, RAW, TABLES, checksum, connect, read_json
from ml.features import HORIZONS, assessment_sql, activity_sql, derive, eligible, split_students
from ml.models import Recurrent, context_dir, load_predictor, manifest


def test_oulad_dimensions_and_provenance():
    report = read_json(DATA / "dataset.json")
    assert checksum(RAW / "oulad.zip") == report["sha256"]
    assert report["license"] == "CC BY 4.0"
    assert set(report["tables"]) == set(TABLES)
    assert (report["students"], report["enrollments"], report["vle_interactions"]) == (28785, 32593, 10655280)
    assert report["tables"]["studentRegistration"]["columns"][-1]["missing"] > 100
    assert not any(report["unmatched_keys"].values())


def test_exclusive_enrollment_cutoff():
    r = pd.Series([-10, -10, 14, -10, None, 13])
    w = pd.Series([13, 14, None, None, None, 15])
    assert eligible(r, w, 2).tolist() == [False, True, False, True, False, True]


def test_fixed_group_split_prevents_student_overlap():
    enrollment = pd.read_parquet(DATA / "enrollments.parquet")
    assert (enrollment.groupby("student").partition.nunique() == 1).all()
    sets = [set(enrollment.loc[enrollment.partition.eq(name), "student"]) for name in ("train", "validation", "test")]
    assert not sets[0].intersection(sets[1] | sets[2]) and not sets[1].intersection(sets[2])
    assert 0.69 <= len(sets[0]) / enrollment.student.nunique() <= 0.71
    ids = [10, 1, 2, 3, 10, 6, 8, 9, 5, 7, 11]
    assert split_students(ids) == split_students(ids[::-1])


def test_future_activity_assessments_and_grades_cannot_change_earlier_prefix():
    with connect() as db:
        db.execute("""
            CREATE TABLE studentInfo(code_module VARCHAR, code_presentation VARCHAR, id_student INTEGER);
            INSERT INTO studentInfo VALUES ('AAA','2013J',1);
            CREATE TABLE studentVle(code_module VARCHAR, code_presentation VARCHAR,id_student INTEGER,id_site INTEGER,date INTEGER,sum_click INTEGER);
            CREATE TABLE vle(code_module VARCHAR, code_presentation VARCHAR,id_site INTEGER,activity_type VARCHAR);
            INSERT INTO vle VALUES ('AAA','2013J',1,'homepage');
            INSERT INTO studentVle VALUES ('AAA','2013J',1,1,0,3), ('AAA','2013J',1,1,13,10);
            CREATE TABLE assessments(code_module VARCHAR, code_presentation VARCHAR,id_assessment INTEGER,assessment_type VARCHAR,date INTEGER);
            INSERT INTO assessments VALUES ('AAA','2013J',1,'TMA',13), ('AAA','2013J',2,'TMA',14),
                ('AAA','2013J',3,'Exam',12), ('AAA','2013J',4,'TMA',NULL), ('AAA','2013J',5,'TMA',10);
            CREATE TABLE studentAssessment(id_assessment INTEGER,id_student INTEGER,date_submitted INTEGER,is_banked INTEGER,score INTEGER);
            INSERT INTO studentAssessment VALUES (1,1,13,0,100), (3,1,8,0,90), (4,1,7,0,30), (5,1,6,1,95);
        """)
        select_a = "SELECT * FROM (" + assessment_sql(2) + ") ORDER BY week"
        select_v = "SELECT * FROM (" + activity_sql(["homepage"], 14) + ") ORDER BY week"
        prior_a, prior_v = db.execute(select_a).fetchall(), db.execute(select_v).fetchall()
        db.execute("""
            INSERT INTO studentVle VALUES ('AAA','2013J',1,1,14,9000), ('AAA','2013J',1,1,30,7000),
                                          ('BBB','2013J',1,1,1,6000);
            INSERT INTO studentAssessment VALUES (2,1,14,0,12), (5,1,18,0,5);
            UPDATE studentAssessment SET score=1 WHERE id_assessment=1;
        """)
        assert db.execute(select_a).fetchall() == prior_a
        assert db.execute(select_v).fetchall() == prior_v
        # One real submission and one past-due banked case withheld from the submission count.
        assert prior_a[-1][4:10] == (2, 1, 1, 0, 1, 1)
        assert sum(row[4] for row in prior_v) == 13


@pytest.mark.parametrize("model", ["lstm", "gru"])
def test_forward_and_safe_checkpoint(model, tmp_path):
    network = Recurrent(model, 10, 8).eval()
    input = torch.rand((5, 4, 10))
    output = network(input).detach()
    assert output.shape == (5,)
    path = tmp_path / "weights.pt"
    torch.save(network.state_dict(), path)
    clone = Recurrent(model, 10, 8).eval()
    clone.load_state_dict(torch.load(path, weights_only=True))
    torch.testing.assert_close(output, clone(input).detach())


@pytest.mark.parametrize("model", ["lstm", "gru", "logistic", "dummy", "forest", "xgboost"])
def test_primary_artifacts_match_saved_predictions(model):
    spec = read_json(DATA / "features.json")
    assert not ({"final_result", "outcome", "target", "date_unregistration", "score", "age_band", "disability"} & set(spec["names"]))
    cohort = pd.read_parquet(DATA / "enrollments.parquet")
    matrix = np.load(DATA / "features.npy", mmap_mode="r", allow_pickle=False)
    for week in HORIZONS:
        meta = manifest(model, week)
        assert meta["status"] == "Completed"
        for entry in ("checkpoint", "preprocessor", "predictions"):
            assert checksum(context_dir(model, week) / meta[entry]["file"]) == meta[entry]["sha256"]
        scores = pd.read_parquet(context_dir(model, week) / meta["predictions"]["file"])
        assert set(scores.enrollment_id) == set(cohort.loc[cohort[f"eligible_{week}"], "enrollment_id"])
        sample = scores.loc[scores.partition.eq("test")].sample(n=10, random_state=2).merge(cohort[["enrollment_id", "row_id"]], on="enrollment_id")
        predicted = load_predictor(model, week).probability(matrix[sample.row_id.to_numpy(), :week])
        np.testing.assert_allclose(predicted, sample.probability, atol=1e-5)
        assert meta["test"]["n"] == int(scores.partition.eq("test").sum())
