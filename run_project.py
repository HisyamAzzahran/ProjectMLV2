"""Run the offline pipeline independently of the local application."""
import argparse
from pathlib import Path
import re

import yaml

from ml.data import DATA, ROOT, acquire, connect, convert, read_json
from ml.features import SCHEMA_VERSION, prepare


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=ROOT / "config" / "standard.yaml")
    parser.add_argument("--resume", action="store_true", help="Reuse matching prepared features and completed model artifacts")
    parser.add_argument("--prepare-only", action="store_true")
    parser.add_argument("--replicate", help="Store reproducibility runs separately from serving checkpoints")
    args = parser.parse_args()
    if args.replicate and not re.fullmatch(r"[a-z0-9-]{1,40}", args.replicate):
        parser.error("--replicate requires 1–40 lowercase letters, digits, or hyphens")
    config = yaml.safe_load(args.config.read_text(encoding="utf-8"))
    provenance = acquire()
    with connect() as connection:
        metadata = convert(connection, provenance)
        print(f'OULAD: {metadata["students"]:,} students; {metadata["enrollments"]:,} enrollments; {metadata["vle_interactions"]:,} VLE rows', flush=True)
        manifest = DATA / "features.json"
        spec = read_json(manifest) if args.resume and manifest.exists() else None
        if not spec or spec.get("version") != SCHEMA_VERSION or spec["dataset_version"] != provenance["sha256"] or not all(
            (DATA / name).exists() for name in ("features.npy", "enrollments.parquet", "weekly.parquet")
        ):
            spec = prepare(connection, metadata)
        print(f'Feature schema: {spec["version"]}; {len(spec["names"])} features; eligible by horizon {spec["eligible"]}', flush=True)
    if not args.prepare_only:
        from ml.training import train
        train(config, args.resume, args.replicate)


if __name__ == "__main__":
    main()
