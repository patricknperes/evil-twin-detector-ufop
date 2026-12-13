"""Source-file quality inspection; no preprocessing is fitted and no ML is trained."""

from __future__ import annotations

import hashlib
import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

from .records import convert_row, iter_input_rows, load_mapping, DatasetSchemaError


def sha256_file(path: Path) -> str:
    hashed = hashlib.sha256()
    with path.open("rb") as source:
        while block := source.read(1024 * 1024):
            hashed.update(block)
    return hashed.hexdigest()


def prepare(source: Path, mapping_path: Path, output: Path, key: bytes, *, max_rows: int = 5_000_000) -> dict:
    if source.resolve() == output.resolve():
        raise DatasetSchemaError("Output must not overwrite original source")
    if output.exists():
        raise DatasetSchemaError("Output already exists; immutable runs must not be overwritten")
    mapping = load_mapping(mapping_path)
    source_hash = sha256_file(source)
    counts: Counter = Counter()
    absent: Counter = Counter()
    frequencies: Counter = Counter()
    channels: Counter = Counter()
    seen_events: set[str] = set()
    n = 0
    mean = 0.0
    m2 = 0.0
    out_temp = output.with_name(output.name + ".writing")
    output.parent.mkdir(parents=True, exist_ok=True)
    if out_temp.exists():
        raise DatasetSchemaError("Stale temporary output exists")
    try:
        with out_temp.open("x", encoding="utf-8") as out:
            for line, raw in iter_input_rows(source, mapping):
                counts["raw"] += 1
                if counts["raw"] > max_rows:
                    raise DatasetSchemaError("Configured row limit reached")
                try:
                    record = convert_row(raw, line, mapping, key)
                except (DatasetSchemaError, ValueError) as exc:
                    # Do not serialize raw row values, identifiers or original error payload.
                    counts["rejected"] += 1
                    counts["reason:" + str(exc)] += 1
                    continue
                signature = (record.session_digest, record.ap_digest, record.observed_at_utc)
                signature_key = "|".join(signature)
                if signature_key in seen_events:
                    counts["repeated_ap_in_same_session_timestamp"] += 1
                seen_events.add(signature_key)
                counts["valid"] += 1
                for name in record.availability_flags:
                    absent[name] += 1
                if record.rssi_dbm is not None:
                    n += 1
                    delta = record.rssi_dbm - mean
                    mean += delta / n
                    m2 += delta * (record.rssi_dbm - mean)
                if record.channel is not None:
                    channels[str(record.channel)] += 1
                if record.frequency_mhz is not None:
                    band = "2.4" if record.frequency_mhz < 2500 else "5" if record.frequency_mhz < 5900 else "6"
                    frequencies[band] += 1
                out.write(record.to_json() + "\n")
        out_temp.replace(output)
    except Exception:
        out_temp.unlink(missing_ok=True)
        raise
    report = {
        "pipeline_version": "1.0.0",
        "created_at_utc": datetime.now(timezone.utc).isoformat(),
        "dataset_id": mapping["dataset_id"],
        "source_sha256": source_hash,
        "mapping_sha256": sha256_file(mapping_path),
        "records_sha256": sha256_file(output),
        "counts": dict(sorted(counts.items())),
        "missing_by_field": dict(sorted(absent.items())),
        "channels_distribution": dict(sorted(channels.items(), key=lambda pair: int(pair[0]))),
        "frequency_band_distribution": dict(sorted(frequencies.items())),
        "rssi_dbm_summary": {"count": n, "mean": mean if n else None, "sample_variance": m2 / (n-1) if n > 1 else None},
        "normality_evidence": "UNVERIFIED_SOURCE; no training approval from this pipeline",
        "training_eligible_count": 0,
        "privacy": "Raw identifiers excluded; HMAC-SHA256 pseudonyms from a private key; do not share the key",
        "quality_scope": "Source descriptive assessment only; do not use global stats for model fitting or selection",
    }
    report_file = output.with_suffix(output.suffix + ".quality.json")
    if report_file.exists():
        output.unlink(missing_ok=True)
        raise DatasetSchemaError("Report already exists; refusing to overwrite")
    report_file.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    # A real local manifest is created only after a real input file was hashed and
    # inspected; it is never committed back as a fabricated public dataset checksum.
    catalog_path = Path(__file__).resolve().parents[1] / "catalog" / "sources.json"
    catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
    matched = next((item for item in catalog["sources"]
                    if item["dataset_id"] == mapping["dataset_id"]), None)
    if matched:
        output_manifest = {key: matched.get(key) for key in (
            "dataset_id", "version", "title", "institution", "country", "official_url", "doi",
            "license", "redistribution_allowed", "download_date", "collection_period",
            "collection_context", "known_limitations", "normality_evidence", "privacy_risks", "citation",
            "split_plan",
        )}
        output_manifest.update({
            "checksum_sha256": source_hash,
            "data_fields": list(mapping["fields"].keys()),
            "num_raw": counts["raw"], "num_valid": counts["valid"],
            "exclusion_reasons": {k[7:]: v for k, v in counts.items() if k.startswith("reason:")},
            "adapter_version": "flat_wifi-1.0.0",
        })
        manifest_path = output.with_suffix(output.suffix + ".manifest.json")
        if manifest_path.exists():
            raise DatasetSchemaError("Real-run manifest already exists")
        manifest_path.write_text(json.dumps(output_manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return report
