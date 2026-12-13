"""R09 local-development publication. Never stores observations or model bytes.

The application-private directory is selected by the trusted desktop process,
not by HTTP input. Identity hashes are pseudonyms, not anonymous data.
"""
import hashlib
import json
import os
import re
import tempfile
from pathlib import Path

from sqlalchemy import select
from .models import ScientificAccessPoint
from .experimental_inference import ExperimentalModelError, VERSION

MAX_APS = 4096


def identity(ssid: str, bssid: str) -> str:
    return hashlib.sha256(json.dumps([ssid, bssid.lower()], ensure_ascii=False,
                                     separators=(',', ':')).encode('utf-8')).hexdigest()


def configured_path(raw: str) -> Path:
    path = Path(raw)
    if not raw or not path.is_absolute() or not path.parent.is_dir() or path.is_symlink():
        raise ExperimentalModelError('EXPERIMENTAL_PUBLICATION_UNAVAILABLE')
    return path


def read_policy(raw: str) -> frozenset[str]:
    if not raw:
        return frozenset()
    try:
        path = configured_path(raw)
        with path.open('rb') as stream:
            data = stream.read(400000)
        value = json.loads(data)
        if (type(value) is not dict or set(value) != {'version', 'authorized_ap_digests'}
                or value['version'] != VERSION or type(value['authorized_ap_digests']) is not list):
            return frozenset()
        entries = value['authorized_ap_digests']
        if len(entries) > MAX_APS or any(type(x) is not str or not re.fullmatch('[0-9a-f]{64}', x) for x in entries):
            return frozenset()
        return frozenset(entries)
    except (OSError, ValueError, ExperimentalModelError):
        return frozenset()


def snapshot(db) -> frozenset[str]:
    pairs = db.execute(select(ScientificAccessPoint.ssid, ScientificAccessPoint.bssid).distinct().limit(MAX_APS + 1)).all()
    if not pairs or len(pairs) > MAX_APS:
        raise ExperimentalModelError('EXPERIMENTAL_PUBLICATION_APS_INVALID')
    return frozenset(identity(ssid, bssid) for ssid, bssid in pairs)


def write_policy(raw: str, entries: frozenset[str]) -> None:
    path = configured_path(raw)
    temp = None
    try:
        with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent,
                                         prefix='.etd-publication-', delete=False) as stream:
            temp = Path(stream.name)
            json.dump({'version': VERSION, 'authorized_ap_digests': sorted(entries)}, stream)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp, path)
    except OSError as exc:
        raise ExperimentalModelError('EXPERIMENTAL_PUBLICATION_UNAVAILABLE') from exc
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)
