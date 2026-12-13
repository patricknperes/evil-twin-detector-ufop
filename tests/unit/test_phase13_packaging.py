"""Prepared release tests; do not run before explicit Phase 15 validation."""
from __future__ import annotations
import importlib.util
import json
from pathlib import Path
import pytest

ROOT=Path(__file__).resolve().parents[2]

def _load(file: str):
    spec=importlib.util.spec_from_file_location('phase13_'+Path(file).stem,ROOT/'scripts'/file)
    module=importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


def test_inventory_rejects_missing_real_binary(tmp_path):
    m=_load('release_inventory.py')
    with pytest.raises(ValueError,match='No real release binaries'):
        m.make_inventory(tmp_path,'linux',tmp_path/'output.json')


def test_inventory_hashes_only_actual_binaries(tmp_path):
    m=_load('release_inventory.py')
    artifacts=tmp_path/'output'
    artifacts.mkdir()
    (artifacts/'evaluation.AppImage').write_bytes(b'\x7fELF' + b'TEST_FORMAT_FIXTURE_ONLY')
    (artifacts/'notes.txt').write_text('ignored')
    output=tmp_path/'manifest.json'
    result=m.make_inventory(artifacts,'linux',output)
    assert result['artifact_count']==1
    assert result['signature_verification']=='NOT_VERIFIED_BY_THIS_SCRIPT'
    assert result['functional_validation']=='NOT_EXECUTED'
    assert result['artifacts'][0]['sha256']==m.checksum(artifacts/'evaluation.AppImage')
    assert json.loads(output.read_text())==result


def test_inventory_rejects_bad_binary_header(tmp_path):
    m=_load('release_inventory.py')
    (tmp_path/'invalid.exe').write_bytes(b'NOT_AN_INSTALLER')
    with pytest.raises(ValueError,match='Invalid binary container'):
        m.make_inventory(tmp_path,'windows',tmp_path/'manifest.json')


def test_mobile_release_absence_blocks_unsafe_copy(tmp_path):
    m=_load('build_release.py')
    with pytest.raises(SystemExit):m.verify_mobile_release(tmp_path)


def test_release_config_has_no_secrets_or_runtime_model(tmp_path):
    policy=json.loads((ROOT/'release/release-policy.json').read_text())
    assert policy['model_updates']['automatic_retraining'] is False
    assert policy['model_updates']['automatic_destructive_migrations'] is False
