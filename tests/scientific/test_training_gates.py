"""Fake fixtures live only in tests; none are approved or distributed as research data."""
import json
from pathlib import Path

import pytest

from research.training.gates import ScientificGateError, load_reviewed_development


def test_unreviewed_source_cannot_be_fitted(tmp_path: Path):
    records = tmp_path / "records.jsonl"
    records.write_text('{"not":"a_real_record"}\n', encoding="utf-8")
    quality, manifest, approval = (tmp_path / name for name in ("quality.json", "manifest.json", "approval.json"))
    quality.write_text("{}", encoding="utf-8")
    manifest.write_text("{}", encoding="utf-8")
    approval.write_text('{"status":"BLOQUEADO"}', encoding="utf-8")
    with pytest.raises(ScientificGateError):
        load_reviewed_development(records, quality, manifest, approval, tmp_path, "radio_core_v1")


def test_prepared_data_never_self_approves():
    from research.datasets.pipeline.records import CanonicalRecord
    assert CanonicalRecord.__dataclass_fields__["training_approved"].default is False
    assert CanonicalRecord.__dataclass_fields__["normality_label"].default == "unverified"
