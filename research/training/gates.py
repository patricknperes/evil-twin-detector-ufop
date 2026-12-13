"""Fail-closed scientific gates: provenance, dataset approval, split integrity and test sealing."""
from __future__ import annotations

import hashlib
import json
import math
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from research.features.extraction import read_schema


class ScientificGateError(ValueError):
    """A scientific prerequisite is absent or inconsistent: do not train."""


def sha256(path: Path) -> str:
    hasher = hashlib.sha256()
    with path.open("rb") as stream:
        while block := stream.read(1024 * 1024):
            hasher.update(block)
    return hasher.hexdigest()


def load_json(path: Path) -> dict:
    result = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(result, dict):
        raise ScientificGateError(f"Expected a JSON object in {path.name}")
    return result


def _require(statement: bool, error: str) -> None:
    if not statement:
        raise ScientificGateError(error)


@dataclass(frozen=True)
class ValidatedResearch:
    approval: dict
    source_manifest: dict
    quality: dict
    development: dict
    sealed: dict
    fold_records: dict[str, list[dict]]
    approval_sha256: str
    split_sha256: str
    sealed_sha256: str
    records_sha256: str


def validate_approval(records: Path, quality: Path, source_manifest: Path, approval_path: Path,
                      profile: str) -> tuple[dict, dict, dict]:
    source = load_json(source_manifest)
    audit = load_json(quality)
    _require(audit.get('dataset_purpose') != 'CONTROLLED_LAB', 'Controlled laboratory data cannot be used for normal training')
    if audit.get('dataset_id') == 'etd_local_scientific_sessions_v1':
        _require(audit.get('dataset_purpose') == 'NORMAL_CAMPAIGN', 'Local dataset must be assembled explicitly for NORMAL_CAMPAIGN')
    approval = load_json(approval_path)
    try:
        import jsonschema
    except ImportError as exc:
        raise ScientificGateError("jsonschema dependency is needed to validate governance approval") from exc
    schema = load_json(Path(__file__).with_name("approval.schema.json"))
    try:
        jsonschema.Draft202012Validator(schema, format_checker=jsonschema.FormatChecker()).validate(approval)
    except jsonschema.ValidationError as exc:
        raise ScientificGateError("Independent approval is incomplete: " + exc.message) from exc
    _require(approval["dataset_id"] == source.get("dataset_id") == audit.get("dataset_id"),
             "Dataset identifiers differ across governance files")
    _require(approval["records_sha256"] == sha256(records) == audit.get("records_sha256"),
             "Prepared records SHA-256 mismatch")
    _require(approval["quality_sha256"] == sha256(quality), "Quality-report SHA-256 mismatch")
    _require(approval["dataset_manifest_sha256"] == sha256(source_manifest),
             "Dataset-manifest SHA-256 mismatch")
    _require(source.get("checksum_sha256") == audit.get("source_sha256"),
             "Original source hash is absent or inconsistent")
    counts = audit.get("counts") or {}
    _require(isinstance(counts.get("valid"), int) and counts["valid"] >= 1,
             "No valid original records")
    _require(source.get("num_valid") == counts["valid"], "Manifest and audit count mismatch")
    _require(approval["license_name"].strip().upper() not in
             ("UNVERIFIED_RECORD_LICENSE", "UNKNOWN", "UNVERIFIED", "PENDING"),
             "License remains unverified")
    _require(approval["license_evidence_url"].startswith("https://") and
             all(url.startswith("https://") for url in approval["normality_evidence_urls"]),
             "Reviewer must link verifiable HTTPS evidence")
    _require(approval["normality_review_notes"].strip() and
             "unverified" not in approval["normality_review_notes"].lower(),
             "Normality must be supported by independently reviewed evidence")
    _require(approval["rssi_units_verified"] is True, "RSSI units not verified as actual dBm")
    if approval['dataset_id'] == 'etd_local_scientific_sessions_v1':
        _require(source.get('normality_evidence') == 'INDEPENDENTLY_REVIEWED' and
                 source.get('license') not in (None, '', 'UNVERIFIED_RECORD_LICENSE') and
                 isinstance(source.get('official_url'), str) and source['official_url'].startswith('https://') and
                 bool(source.get('institution')) and bool(source.get('country')) and
                 source.get('physical_group_independence_reviewed') is True and
                 'review_required_fields' not in source,
                 'Local collection requires a completed independent provenance manifest, not the draft')
        _require(profile == 'radio_frequency_v1' and approval['atomic_scan_verified'] is False,
                 'Local campaign requires radio_frequency_v1 and non-atomic scan semantics')
    schema_profile = read_schema()["profiles"].get(profile)
    _require(schema_profile is not None, "Unknown feature profile")
    if schema_profile["requires_verified_band"]:
        _require(approval["verified_frequency_band"] in ("2.4", "5", "6"),
                 "A fixed unambiguous frequency band must be verified for this profile")
    if schema_profile["requires_verified_atomic_scan"]:
        _require(approval["atomic_scan_verified"] is True,
                 "Dataset does not certify atomic-scan context")
    # Source candidates rejected as structurally incompatible may not be promoted by an approval text.
    catalog = load_json(Path(__file__).resolve().parents[1] / "datasets/catalog/sources.json")
    candidate = next((item for item in catalog.get("sources", [])
                      if item.get("dataset_id") == approval["dataset_id"]), None)
    if candidate is not None:
        _require(not candidate.get("assessment", "").startswith("REJECTED_INCOMPATIBLE"),
                 "Publisher-described source schema is incompatible with Wi-Fi observations")
    return approval, source, audit


def _fold_hash(ids: set[str]) -> str:
    return hashlib.sha256("\n".join(sorted(ids)).encode("utf-8")).hexdigest()


def load_reviewed_development(records_path: Path, quality_path: Path, source_manifest_path: Path,
                              approval_path: Path, split_dir: Path, profile: str,
                              *, max_records: int = 300_000) -> ValidatedResearch:
    approval, source, audit = validate_approval(records_path, quality_path, source_manifest_path,
                                                approval_path, profile)
    dev_path = split_dir / "development_assignments.json"
    sealed_path = split_dir / "test_normal_SEALED.json"
    dev, sealed = load_json(dev_path), load_json(sealed_path)
    _require(dev.get("test_normal_sealed") is True and sealed.get("sealed") is True,
             "Independent test must remain sealed")
    _require("test_normal" not in dev.get("assignment", {}), "Test assignment leaked into development")
    _require(dev.get("source_sha256") == sha256(records_path), "Split source checksum mismatch")
    _require(dev.get("protocol") == "CONNECTED_COMPONENT_STRICT_ENV_SESSION_AP",
             "Only the independently-grouped split protocol is permitted")
    assignments = dev.get("assignment", {})
    _require(isinstance(assignments, dict) and set(assignments) == {"reference", "train", "validation"},
             "Missing reference/train/validation folds")
    test_ids = sealed.get("record_digests")
    _require(isinstance(test_ids, list) and all(isinstance(r, str) and r for r in test_ids), "Sealed test IDs missing or invalid")
    memberships: dict[str, set[str]] = {}
    for name in ("reference", "train", "validation"):
        ids = assignments[name]
        _require(isinstance(ids, list) and all(isinstance(r, str) and r for r in ids) and len(ids) == len(set(ids)) and bool(ids),
                 f"Invalid or empty fold: {name}")
        memberships[name] = set(ids)
    _require(len(test_ids) == len(set(test_ids)) and bool(test_ids), "Invalid or empty sealed test fold")
    memberships["test_normal"] = set(test_ids)
    all_ids: set[str] = set()
    for name, ids in memberships.items():
        _require(not (all_ids & ids), "Record appears in multiple splits")
        all_ids.update(ids)
        _require(dev.get("fold_sha256", {}).get(name) == _fold_hash(ids),
                 f"Fold checksum mismatch: {name}")
        _require(dev.get("counts", {}).get(name) == len(ids), f"Fold count mismatch: {name}")
    _require(len(all_ids) == audit["counts"]["valid"], "Split does not cover approved source records")
    _require(4 <= len(all_ids) <= max_records, "Dataset size outside bounded research configuration")
    lookup = {rid: name for name, ids in memberships.items() for rid in ids}
    fold_records = {name: [] for name in ("reference", "train", "validation")}
    seen_ids: set[str] = set()
    seen_keys: dict[tuple[str, str], str] = {}
    with records_path.open("r", encoding="utf-8") as stream:
        for lineno, line in enumerate(stream, 1):
            record = json.loads(line)
            _require(isinstance(record, dict), f"Invalid record at line {lineno}")
            rid = record.get("record_digest")
            _require(isinstance(rid, str) and rid in lookup and rid not in seen_ids,
                     f"Unexpected or repeated record at line {lineno}")
            seen_ids.add(rid)
            name = lookup[rid]
            _require(record.get("dataset_id") == approval["dataset_id"],
                     "Mixed datasets require independent approvals and plans")
            for field in ("environment_digest", "session_digest", "ap_digest", "bssid_digest"):
                value = record.get(field)
                if field == "bssid_digest" and value is None:
                    continue
                _require(isinstance(value, str) and bool(value), f"Missing {field} at line {lineno}")
                key = (field, value)
                _require(key not in seen_keys or seen_keys[key] == name,
                         f"Grouped-leakage across folds on {field}")
                seen_keys[key] = name
            # Do not materialize test-normal radio features, even while auditing group ownership.
            if name != "test_normal":
                fold_records[name].append(record)
    _require(seen_ids == all_ids, "Record IDs inconsistent with stored split assignment")
    return ValidatedResearch(approval, source, audit, dev, sealed, fold_records,
                             sha256(approval_path), sha256(dev_path), sha256(sealed_path),
                             sha256(records_path))
