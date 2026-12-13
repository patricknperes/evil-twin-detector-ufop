"""Prepared adversarial parser tests. Execute only during the final validation phase."""
from datetime import datetime, timezone
from uuid import uuid4

import pytest

from etd_local_api.imports import (
    ImportFailure, _converted, _load_rows, _safe_csv,
)


def test_csv_preview_rejects_duplicate_or_irregular_headers():
    with pytest.raises(ImportFailure) as error:
        _load_rows(b'ssid,bssid,ssid\na,b,c\n','CSV')
    assert error.value.code == 'CSV_INVALID_HEADER'


def test_parser_rejects_unknown_binary_and_excessive_data():
    with pytest.raises(ImportFailure):
        _load_rows(b'\x00broken','CSV')
    with pytest.raises(ImportFailure):
        _load_rows(b'x' * (8*1024*1024+1),'JSON')
    with pytest.raises(ImportFailure):
        _load_rows(b'{"records":[{"a":1,"a":2}]}','JSON')


def test_json_valid_mapping_preview():
    columns, rows=_load_rows(b'[{"ssid":"Lab","bssid":"01:23:45:67:89:AB"}]','JSON')
    assert columns==['bssid','ssid']
    assert rows[0][1]['ssid']=='Lab'


def test_json_rejects_nested_and_non_records():
    with pytest.raises(ImportFailure):
        _load_rows(b'{"configuration":{"run":"python"}}','JSON')
    with pytest.raises(ImportFailure):
        _load_rows(b'[{"nested":{"a":2}}]','JSON')
    with pytest.raises(ImportFailure):
        _load_rows(b'[1,2,3]','JSON')


def test_invalid_bssid_and_timestamp_are_rejected():
    line={'ssid':'UFOP','bssid':'INVALID','captured_at_utc':'2026-09-01T10:00:00Z',
          'platform':'WINDOWS','interface_id':'wlan0'}
    columns={key:key for key in line}
    with pytest.raises(ImportFailure) as error:
        _converted(line,columns,str(uuid4()),1)
    assert error.value.code=='INVALID_BSSID'
    line['bssid']='12:34:56:78:90:AB'
    line['captured_at_utc']='2026-09-01 10:00:00'  # missing explicit UTC
    with pytest.raises(ImportFailure) as error:
        _converted(line,columns,str(uuid4()),1)
    assert error.value.code=='INVALID_UTC_TIMESTAMP'


def test_missing_numeric_fields_preserve_absence_reasons():
    row={'ssid':'rede','bssid':'12:34:56:78:90:AB',
         'captured_at_utc':'2026-08-01T10:00:00Z','platform':'WINDOWS','interface_id':'wifi'}
    converted=_converted(row,{key:key for key in row},str(uuid4()),1)
    assert converted.signal_dbm is None
    assert converted.availability_flags['signal_dbm']=='NOT_PROVIDED_IN_HISTORICAL_IMPORT'
    assert converted.is_cached is None
    assert 'HISTORICAL_SOURCE_UNVERIFIED_ATOMICITY' in converted.quality_flags


def test_csv_formula_injection_protection():
    for value in ('=1+1','+SUM(A1)','-cmd','@SUM(1)','  =HYPERLINK(1)', '\t=2'):
        assert _safe_csv(value).startswith("'")
    assert _safe_csv('SafeSSID')=='SafeSSID'
