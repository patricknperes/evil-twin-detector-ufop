"""Prepared unit tests for the private request gate and SQLite migration preflight."""
import sqlite3

import pytest

from etd_local_api.db import DatabaseIntegrityFailure, preflight_integrity
from etd_local_api.request_security import MAX_IMPORT_BYTES, MAX_JSON_BYTES, check_request_metadata


def metadata(method='POST', path='/api/v1/scans', **headers):
    pairs = [(key.lower().replace('_', '-').encode(), str(value).encode()) for key, value in headers.items()]
    return check_request_metadata(method, path, pairs)


def test_small_json_is_eligible():
    assert metadata(content_length=50, content_type='application/json') is None


def test_general_payload_limit_rejects_before_body_access():
    issue = metadata(content_length=MAX_JSON_BYTES+1)
    assert (issue.code, issue.status) == ('REQUEST_TOO_LARGE', 413)


def test_import_limit_applies_only_to_admin_upload():
    assert metadata(path='/api/v1/admin/imports/upload', content_length=MAX_IMPORT_BYTES) is None
    issue = metadata(path='/api/v1/admin/imports/other', content_length=MAX_JSON_BYTES+1)
    assert issue.code == 'REQUEST_TOO_LARGE'
    assert metadata(path='/api/v1/admin/imports/upload', content_length=MAX_IMPORT_BYTES+1).status == 413


@pytest.mark.parametrize('headers', [
    [(b'content-length',b'15'), (b'Content-Length',b'15')],
    [(b'content-length',b'-1')],
    [(b'content-length',b'1.0')],
    [(b'transfer-encoding',b'chunked')],
])
def test_ambiguous_framing_is_denied(headers):
    assert check_request_metadata('POST','/api/v1/scans',headers).code == 'REQUEST_FRAMING_REJECTED'


def test_read_operations_reject_payload():
    assert metadata(method='GET',content_length=1).code == 'REQUEST_BODY_NOT_ALLOWED'
    assert metadata(method='HEAD',content_length=0) is None
    assert metadata(method='TRACE',content_length=0).status == 405


def test_valid_database_passes_preflight(tmp_path):
    path=tmp_path/'valid.sqlite3'
    with sqlite3.connect(path) as conn:
        conn.execute('CREATE TABLE records (id INTEGER PRIMARY KEY)')
    preflight_integrity(path)


def test_corrupt_database_fails_closed_without_overwrite(tmp_path):
    path=tmp_path/'corrupt.sqlite3'
    original=b'not a real SQLite database; do not overwrite'
    path.write_bytes(original)
    with pytest.raises(DatabaseIntegrityFailure,match='DATABASE_INTEGRITY_FAILED'):
        preflight_integrity(path)
    assert path.read_bytes()==original


def test_missing_db_does_not_create_file(tmp_path):
    path=tmp_path/'absent.sqlite3'
    preflight_integrity(path)
    assert not path.exists()
