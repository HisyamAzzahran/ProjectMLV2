"""Acquire and validate OULAD. Raw archives and CSVs are kept intact."""
from datetime import datetime, timezone
from hashlib import file_digest
import json
from pathlib import Path
import shutil
from urllib.request import urlopen
from zipfile import ZipFile

import duckdb

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
DATA = ROOT / "data" / "processed"
ARTIFACTS = ROOT / "artifacts"
URL = "https://archive.ics.uci.edu/static/public/349/open%2Buniversity%2Blearning%2Banalytics%2Bdataset.zip"
SOURCE = "https://archive.ics.uci.edu/dataset/349/open+university+learning+analytics+dataset"
TABLES = {
    "courses": "code_module code_presentation module_presentation_length",
    "studentInfo": "code_module code_presentation id_student gender region highest_education imd_band age_band num_of_prev_attempts studied_credits disability final_result",
    "studentRegistration": "code_module code_presentation id_student date_registration date_unregistration",
    "assessments": "code_module code_presentation id_assessment assessment_type date weight",
    "studentAssessment": "id_assessment id_student date_submitted is_banked score",
    "vle": "id_site code_module code_presentation activity_type week_from week_to",
    "studentVle": "code_module code_presentation id_student id_site date sum_click",
}
KEY = "code_module,code_presentation,id_student"
COURSE = "code_module,code_presentation"


def sql_path(path):
    return "'" + Path(path).as_posix().replace("'", "''") + "'"


def checksum(path):
    with Path(path).open("rb") as file:
        return file_digest(file, "sha256").hexdigest()


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(value, indent=2, allow_nan=False), encoding="utf-8")
    temp.replace(path)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def acquire():
    RAW.mkdir(parents=True, exist_ok=True)
    archive = RAW / "oulad.zip"
    pending = RAW / "oulad.download"
    if not archive.exists():
        if not pending.exists():
            with urlopen(URL, timeout=60) as response, pending.with_suffix(".partial").open("wb") as target:
                shutil.copyfileobj(response, target)
            pending.with_suffix(".partial").replace(pending)
        with ZipFile(pending) as zipped:
            if zipped.testzip() is not None:
                raise ValueError("OULAD archive CRC validation failed")
        pending.replace(archive)
    digest = checksum(archive)
    provenance = RAW / "provenance.json"
    previous = read_json(provenance) if provenance.exists() else None
    if previous and previous["sha256"] != digest:
        raise ValueError("Raw OULAD archive checksum differs from its manifest")
    sources = {}
    with ZipFile(archive) as zipped:
        for name in TABLES:
            member = zipped.getinfo(f"{name}.csv")
            if member.is_dir() or member.file_size > 600_000_000:
                raise ValueError(f"Unexpected archive member {name}")
            path = RAW / member.filename
            if not path.exists():
                with zipped.open(member) as source, path.with_suffix(".tmp").open("wb") as target:
                    shutil.copyfileobj(source, target)
                path.with_suffix(".tmp").replace(path)
            sources[member.filename] = checksum(path)
    if previous and previous["files"] != sources:
        raise ValueError("Raw CSVs differ from their provenance manifest")
    result = previous or {
        "name": "Open University Learning Analytics Dataset",
        "source": SOURCE, "download_url": URL, "publication": "https://doi.org/10.1038/sdata.2017.171",
        "license": "CC BY 4.0", "license_url": "https://creativecommons.org/licenses/by/4.0/",
        "attribution": "Jakub Kuzilek, Martin Hlosta and Zdenek Zdrahal",
        "downloaded_at": datetime.fromtimestamp(archive.stat().st_mtime, tz=timezone.utc).isoformat(),
        "sha256": digest, "files": sources,
    }
    write_json(provenance, result)
    return result


def convert(connection, provenance):
    DATA.mkdir(parents=True, exist_ok=True)
    manifest = DATA / "dataset.json"
    current = read_json(manifest) if manifest.exists() else None
    regenerate = not current or current["sha256"] != provenance["sha256"] or current.get("normalization") != 1
    summary = {}
    for name, schema in TABLES.items():
        parquet = DATA / f"{name}.parquet"
        if regenerate or not parquet.exists():
            pending = parquet.with_suffix(".tmp")
            connection.execute(f"COPY (SELECT * FROM read_csv_auto({sql_path(RAW / (name + '.csv'))}, sample_size=-1, nullstr=['','?'])) TO {sql_path(pending)} (FORMAT PARQUET, COMPRESSION ZSTD)")
            pending.replace(parquet)
        connection.execute(f'CREATE OR REPLACE VIEW "{name}" AS SELECT * FROM read_parquet({sql_path(parquet)})')
        columns = connection.execute(f'DESCRIBE "{name}"').fetchall()
        if [col[0] for col in columns] != schema.split():
            raise ValueError(f"Unexpected OULAD schema in {name}")
        counts = connection.execute("SELECT count(*)," + ",".join(f'count(*)-count("{col[0]}")' for col in columns) + f' FROM "{name}"').fetchone()
        if not counts[0]:
            raise ValueError(f"Empty source table {name}")
        summary[name] = {"rows": counts[0], "columns": [
            {"name": col[0], "type": col[1], "missing": missing} for col, missing in zip(columns, counts[1:])
        ]}
    primary = {
        "courses": COURSE, "studentInfo": KEY, "studentRegistration": KEY,
        "vle": "id_site", "assessments": "id_assessment",
        "studentAssessment": "id_assessment,id_student",
        "studentVle": KEY + ",id_site,date",
    }
    duplicates = {name: connection.execute(
        f'SELECT count(*) FROM (SELECT {keys} FROM "{name}" GROUP BY {keys} HAVING count(*) > 1)'
    ).fetchone()[0] for name, keys in primary.items()}
    # Some source logs repeat a student/resource/day key. Preserve the CSV and sum recorded clicks.
    if any(value for name, value in duplicates.items() if name != "studentVle"):
        raise ValueError(f"Duplicate relational keys: {duplicates}")
    relations = [
        ("registration_without_enrollment", "studentRegistration s ANTI JOIN studentInfo i USING(code_module,code_presentation,id_student)"),
        ("enrollment_without_registration", "studentInfo s ANTI JOIN studentRegistration i USING(code_module,code_presentation,id_student)"),
        ("enrollment_without_course", "studentInfo s ANTI JOIN courses c USING(code_module,code_presentation)"),
        ("vle_without_enrollment", "studentVle s ANTI JOIN studentInfo i USING(code_module,code_presentation,id_student)"),
        ("vle_without_resource", "studentVle s ANTI JOIN vle v USING(code_module,code_presentation,id_site)"),
        ("submission_without_assessment", "studentAssessment s ANTI JOIN assessments a USING(id_assessment)"),
        ("submission_without_enrollment", "(studentAssessment s JOIN assessments a USING (id_assessment)) ANTI JOIN studentInfo i USING(code_module,code_presentation,id_student)"),
        ("assessment_without_course", "assessments a ANTI JOIN courses c USING(code_module,code_presentation)"),
        ("resource_without_course", "vle v ANTI JOIN courses c USING(code_module,code_presentation)"),
    ]
    orphans = {name: connection.execute("SELECT count(*) FROM " + query).fetchone()[0] for name, query in relations}
    students, enrollments, modules, presentations = connection.execute(
        "SELECT count(DISTINCT id_student),count(*),count(DISTINCT code_module),count(DISTINCT (code_module,code_presentation)) FROM studentInfo"
    ).fetchone()
    if any(orphans[name] for name in ("enrollment_without_course", "enrollment_without_registration", "vle_without_enrollment", "vle_without_resource", "submission_without_assessment")):
        raise ValueError(f"Core data integrity violations: {orphans}")
    metadata = provenance | {
        "tables": summary, "normalization": 1, "students": students, "enrollments": enrollments, "modules": modules,
        "presentations": presentations, "vle_interactions": summary["studentVle"]["rows"],
        "assessment_records": summary["studentAssessment"]["rows"],
        "duplicate_keys": duplicates, "unmatched_keys": orphans,
        "resource_types": [r[0] for r in connection.execute("SELECT DISTINCT activity_type FROM vle ORDER BY 1").fetchall()],
        "module_codes": [r[0] for r in connection.execute("SELECT DISTINCT code_module FROM courses ORDER BY 1").fetchall()],
    }
    write_json(manifest, metadata)
    return metadata


def connect():
    return duckdb.connect(config={"threads": "4", "memory_limit": "4GB"})
