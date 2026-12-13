"""Logical holdout governance shared by CLI and desktop jobs.

Receipts are local files, not a security boundary against an operator with file
access. Copying the dataset to another directory or deleting receipts can bypass
this protocol. A crash leaves the operation lock for explicit human review.
"""
from __future__ import annotations

import hashlib
import io
import json
import os
from datetime import datetime, timezone
from functools import wraps
from inspect import signature
from pathlib import Path

from research.training.gates import ScientificGateError, load_json, sha256


def _prefix(records: Path) -> Path:
    records = records.resolve(strict=True)
    return records.parent / ('HOLDOUT_' + sha256(records))


def _path(records: Path, suffix: str) -> Path:
    prefix = _prefix(records)
    return prefix.with_name(prefix.name + suffix)


def _write_once(path: Path, data: dict) -> None:
    with path.open('x', encoding='utf-8') as stream:
        json.dump(data, stream, sort_keys=True, allow_nan=False)
        stream.write('\n')
        stream.flush()
        os.fsync(stream.fileno())


def guarded(operation: str):
    """Serialize training and evaluation for a source within its directory."""
    def decorate(fn):
        @wraps(fn)
        def run(*args, **kwargs):
            params = signature(fn).bind(*args, **kwargs)
            params.apply_defaults()
            records = params.arguments['records']
            split_dir = params.arguments['split_dir']
            lock = records.resolve(strict=True).parent / 'HOLDOUT_OPERATION.lock'
            try:
                _write_once(lock, {'operation': operation, 'started_at_utc': datetime.now(timezone.utc).isoformat()})
            except FileExistsError as exc:
                raise ScientificGateError('Scientific operation already in progress or interrupted; review lock') from exc
            try:
                if operation == 'train' and (any(_path(records, suffix).exists() for suffix in
                        ('.binding.json', '.normal.json', '.labeled.json')) or
                        (split_dir / 'TEST_NORMAL_ACCESS_LOCK.json').exists()):
                    raise ScientificGateError('Held-out test already accessed; new training blocked')
                return fn(*args, **kwargs)
            finally:
                lock.unlink()
        return run
    return decorate


def consume(records: Path, split_dir: Path, release_hash: str, kind: str, evidence_hash: str) -> None:
    """Bind the first final evaluation to one release; consume before scoring.

    Must be called under guarded(). Normal and labeled may run once each, in
    either order, with the same release. A failed scoring attempt stays consumed.
    """
    if kind not in ('normal', 'labeled'):
        raise ValueError('Invalid holdout kind')
    binding = _path(records, '.binding.json')
    identity = {'records_sha256': sha256(records), 'release_manifest_sha256': release_hash}
    old = split_dir / 'TEST_NORMAL_ACCESS_LOCK.json'
    if old.exists():
        if load_json(old).get('release_manifest_sha256') != release_hash:
            raise ScientificGateError('Legacy normal test already bound to another release')
        if kind == 'normal':
            raise ScientificGateError('Sealed normal-test set was already accessed')
    if binding.exists():
        if load_json(binding) != identity:
            raise ScientificGateError('Held-out tests already bound to another release')
    else:
        _write_once(binding, identity)
    receipt = _path(records, '.' + kind + '.json')
    try:
        _write_once(receipt, {**identity, 'kind': kind, 'evidence_sha256': evidence_hash,
                              'consumed_at_utc': datetime.now(timezone.utc).isoformat()})
    except FileExistsError as exc:
        if kind == 'labeled':
            raise
        raise ScientificGateError('Independent normal-test access already consumed') from exc


def trusted_artifact(path: Path, digest: str):
    """Deserialize only the exact bytes that match the trusted manifest."""
    import joblib
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ScientificGateError('Frozen artifact changed before deserialization')
    return joblib.load(io.BytesIO(data))
