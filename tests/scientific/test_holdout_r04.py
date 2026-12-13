"""Synthetic tests for local holdout governance, not empirical evidence."""
import json
from pathlib import Path

import pytest

from research.training.gates import ScientificGateError, sha256
from research.training.holdout import consume, guarded, trusted_artifact
from research.datasets.pipeline.splits import plan_split, SplitBlocked
from research.evaluation.grouping import independent_groups


@pytest.fixture
def source(tmp_path):
    records = tmp_path / 'records.jsonl'
    records.write_text('{}\n', encoding='utf-8')
    split = tmp_path / 'splits'
    split.mkdir()
    return records, split


@pytest.mark.parametrize('first,second', [('normal','labeled'),('labeled','normal')])
def test_one_release_binding_and_no_retraining(source, first, second):
    records, split = source
    @guarded('train')
    def train(*, records, split_dir):
        return 'fit'
    assert train(records=records, split_dir=split) == 'fit'
    @guarded(first)
    def evaluate(*, records, split_dir):
        consume(records, split_dir, 'a'*64, first, 'b'*64)
    evaluate(records=records, split_dir=split)
    alternate_split = split.parent / 'alternate'
    alternate_split.mkdir()
    with pytest.raises(ScientificGateError, match='new training blocked'):
        train(records=records, split_dir=alternate_split)
    @guarded(second)
    def other(*, records, split_dir, release):
        consume(records, split_dir, release, second, 'c'*64)
    with pytest.raises(ScientificGateError, match='another release'):
        other(records=records, split_dir=alternate_split, release='d'*64)
    other(records=records, split_dir=split, release='a'*64)
    with pytest.raises((ScientificGateError, FileExistsError)):
        evaluate(records=records, split_dir=alternate_split)
    with pytest.raises((ScientificGateError, FileExistsError)):
        other(records=records, split_dir=alternate_split, release='a'*64)
    assert not (records.parent/'HOLDOUT_OPERATION.lock').exists()


def test_failed_scoring_consumes_holdout(source):
    records, split = source
    @guarded('normal')
    def failed(*, records, split_dir):
        consume(records, split_dir, 'a'*64, 'normal', 'b'*64)
        raise RuntimeError('synthetic scoring failure')
    with pytest.raises(RuntimeError):
        failed(records=records, split_dir=split)
    with pytest.raises(ScientificGateError, match='consumed'):
        failed(records=records, split_dir=split)


def test_concurrent_or_interrupted_operation_is_blocked(source):
    records, split = source
    @guarded('train')
    def train(*, records, split_dir):
        return 'fit'
    @guarded('normal')
    def evaluate(*, records, split_dir):
        with pytest.raises(ScientificGateError, match='in progress'):
            train(records=records, split_dir=split_dir)
    evaluate(records=records, split_dir=split)
    lock=records.parent/'HOLDOUT_OPERATION.lock'
    lock.write_text('interrupted', encoding='utf-8')
    with pytest.raises(ScientificGateError, match='interrupted'):
        train(records=records, split_dir=split)
    assert lock.read_text() == 'interrupted'


def test_legacy_normal_receipt_blocks_training(source):
    records, split = source
    (split/'TEST_NORMAL_ACCESS_LOCK.json').write_text('{}')
    @guarded('train')
    def train(*, records, split_dir):
        pytest.fail('fit must not run')
    with pytest.raises(ScientificGateError, match='new training blocked'):
        train(records=records, split_dir=split)


def test_verified_bytes_are_checked_before_deserialization(tmp_path, monkeypatch):
    joblib = pytest.importorskip('joblib')
    artifact = tmp_path/'model.joblib'
    joblib.dump({'synthetic':True}, artifact)
    digest = sha256(artifact)
    assert trusted_artifact(artifact, digest) == {'synthetic':True}
    artifact.write_bytes(b'changed')
    monkeypatch.setattr(joblib, 'load', lambda *a, **k: pytest.fail('unexpected deserialization'))
    with pytest.raises(ScientificGateError, match='changed'):
        trusted_artifact(artifact, digest)


def test_bssid_aliases_join_groups_and_prevent_four_folds(tmp_path):
    rows=[dict(dataset_id='fixture',record_digest=str(i),environment_digest=f'e{i}',
               session_digest=f's{i}',ap_digest=f'a{i}',bssid_digest=f'b{i}') for i in range(4)]
    rows[1]['bssid_digest']=rows[0]['bssid_digest']
    groups=independent_groups(rows)
    assert groups['0']==groups['1']
    records=tmp_path/'records.jsonl'
    records.write_text(''.join(json.dumps(r)+'\n' for r in rows),encoding='utf-8')
    with pytest.raises(SplitBlocked, match='3 isolated'):
        plan_split(records)
    rows[1]['bssid_digest']='different'
    rows[1]['record_digest']=rows[0]['record_digest']
    records.write_text(''.join(json.dumps(r)+'\n' for r in rows),encoding='utf-8')
    with pytest.raises(SplitBlocked, match='Repeated record'):
        plan_split(records)
