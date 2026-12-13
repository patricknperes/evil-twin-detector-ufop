"""Pure, non-hardware tests prepared for the final validation phase."""

from pathlib import Path
from uuid import uuid4

from evil_twin_contracts.models import Platform
from etd_local_api.collectors.base import CollectedScan, RawAccessPoint
from etd_local_api.collectors.linux import parse_nmcli_rows, parse_wifi_rows
from etd_local_api.collectors.normalization import channel_from_frequency, normalize_scan
from etd_local_api.collectors.windows import parse_information_elements


FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "collectors"


def test_nmcli_escaped_fields_and_signal_unit():
    rows = parse_wifi_rows((FIXTURES / "nmcli_wifi_list.txt").read_text())
    assert len(rows) == 2
    assert rows[0].ssid == "Lab:Campus"
    assert rows[0].bssid == "12:34:56:78:9A:BC"
    assert rows[0].is_connected is True
    assert rows[0].signal_dbm is None
    assert rows[0].raw_metadata["networkmanager_signal_percent"] == 78
    assert rows[1].security_protocol == "OPEN"


def test_nmcli_colon_and_backslash_are_escaped():
    assert parse_nmcli_rows("a\\:b:c\\\\d", 2) == [["a:b", "c\\d"]]


def test_wifi_channel_calculation_preserves_unsupported_values():
    assert channel_from_frequency(2412) == 1
    assert channel_from_frequency(2484) == 14
    assert channel_from_frequency(5180) == 36
    assert channel_from_frequency(5955) == 1
    assert channel_from_frequency(5935) == 2
    assert channel_from_frequency(2500) is None


def test_canonical_normalization_marks_unknown_freshness_and_deduplicates():
    raw = RawAccessPoint(
        ssid="Test", bssid="AA-BB-CC-DD-EE-FF", signal_dbm=None,
        channel=None, frequency_mhz=2412, security_protocol="WPA2",
        authentication_type=None, cipher=None, is_connected=None,
        availability_flags={"signal_dbm": "NOT_EXPOSED"},
    )
    scan = normalize_scan(CollectedScan("wlan0", [raw, raw], None), uuid4(), Platform.LINUX, "v-test")
    assert len(scan) == 1
    assert scan[0].bssid == "aa:bb:cc:dd:ee:ff"
    assert scan[0].channel == 1
    assert scan[0].is_cached is None
    assert scan[0].availability_flags["is_cached"] == "FRESHNESS_NOT_VERIFIED_BY_PLATFORM"


def test_rsn_sae_is_not_guessed_from_privacy_bit():
    # Simplified RSN: version 1, CCMP group, CCMP pairwise, SAE AKM.
    rsn = (b"\x01\x00" + b"\x00\x0f\xac\x04" + b"\x01\x00"
           + b"\x00\x0f\xac\x04" + b"\x01\x00" + b"\x00\x0f\xac\x08")
    sec, auth, cipher, flags = parse_information_elements(bytes([48, len(rsn)]) + rsn, True)
    assert (sec, auth, cipher, flags) == ("WPA3", "SAE", "CCMP", [])
    assert parse_information_elements(b"", True)[0] == "ENCRYPTED_UNKNOWN"


def test_windows_host_timestamp_freshness_boundaries():
    from etd_local_api.collectors.windows import FILETIME_UNIX_EPOCH, host_timestamp_freshness
    start = 1_800_000_000_000_000_000
    end = start + 4_000_000_000
    def ticks(ns): return FILETIME_UNIX_EPOCH + ns // 100
    assert host_timestamp_freshness(ticks(start), start, end, end-start)[0] is False
    assert host_timestamp_freshness(ticks(end), start, end, end-start)[0] is False
    assert host_timestamp_freshness(ticks(start-100), start, end, end-start)[0] is True
    assert host_timestamp_freshness(ticks(end+100), start, end, end-start)[0] is None
    assert host_timestamp_freshness(0, start, end, end-start)[0] is None
    assert host_timestamp_freshness(ticks(start), start, end, 1)[0] is None
    assert host_timestamp_freshness(ticks(start), start, start-100, 100)[0] is None


def test_per_entry_freshness_preserves_unknown_and_stale():
    from dataclasses import replace
    raw = RawAccessPoint('Fixture', '00:00:00:00:00:01', -50, 1, 2412, 'WPA2', 'PSK', 'CCMP', False)
    rows = normalize_scan(CollectedScan('fixture', [replace(raw, is_cached=False),
        replace(raw, bssid='00:00:00:00:00:02', is_cached=True),
        replace(raw, bssid='00:00:00:00:00:03')], None), uuid4(), Platform.WINDOWS, 'v22')
    assert [row.is_cached for row in rows] == [False, True, None]
    assert 'is_cached' not in rows[0].availability_flags
    assert rows[2].availability_flags['is_cached'] == 'FRESHNESS_NOT_VERIFIED_BY_PLATFORM'


import pytest


@pytest.mark.parametrize(
    "bssid, expected",
    [
        (
            "AA:BB:CC:DD:EE:FF",
            "aa:bb:cc:dd:ee:ff",
        ),
        (
            "AA-BB-CC-DD-EE-FF",
            "aa:bb:cc:dd:ee:ff",
        ),
        (
            "AA:BB-CC:DD:EE:FF",
            None,
        ),
        (
            "INVALID",
            None,
        ),
    ],
)
def test_strict_bssid_normalization(
    bssid, expected
):
    from etd_local_api.collectors.normalization import (
        normalize_bssid,
    )

    result, reason = normalize_bssid(bssid)

    assert result == expected

    if expected is None:
        assert reason == "INVALID_BSSID"
    else:
        assert reason is None


@pytest.mark.parametrize(
    "blob",
    [
        b"\x30",
        b"\x30\x05\x01",
        b"\xdd\x08\x00\x50",
    ],
)
@pytest.mark.parametrize(
    "has_privacy", [True, False]
)
def test_truncated_security_is_unknown(
    blob, has_privacy
):
    security, auth, cipher, flags = (
        parse_information_elements(
            blob, has_privacy
        )
    )

    assert security is None
    assert auth is None
    assert cipher is None

    assert (
        "TRUNCATED_INFORMATION_ELEMENTS"
        in flags
    )


def test_complete_empty_ie_preserves_open():
    security, auth, cipher, flags = (
        parse_information_elements(
            b"", False
        )
    )

    assert security == "OPEN"
    assert auth == "OPEN"
    assert cipher == "NONE"
    assert flags == []


@pytest.mark.parametrize(
    "first_cached, second_cached, expected",
    [
        (True, False, False),
        (False, True, False),
        (None, False, False),
        (False, None, False),
        (True, None, None),
        (None, True, None),
        (True, True, True),
        (False, False, False),
        (None, None, None),
    ],
)
def test_deduplication_prefers_freshness(
    first_cached,
    second_cached,
    expected,
):
    from dataclasses import replace

    raw = RawAccessPoint(
        'Fixture',
        '00:00:00:00:00:01',
        -50,
        1,
        2412,
        'WPA2',
        'PSK',
        'CCMP',
        False,
    )

    first = replace(
        raw,
        is_cached=first_cached,
        signal_dbm=-50,
    )

    second = replace(
        raw,
        is_cached=second_cached,
        signal_dbm=-70,
    )

    rows = normalize_scan(
        CollectedScan(
            'fixture',
            [first, second],
            None,
        ),
        uuid4(),
        Platform.WINDOWS,
        'fixture-version',
    )

    assert len(rows) == 1
    assert rows[0].is_cached is expected

    if first_cached is expected:
        assert rows[0].signal_dbm == -50
    else:
        assert rows[0].signal_dbm == -70


def test_deduplication_preserves_distinct_ssids():
    from dataclasses import replace

    raw = RawAccessPoint(
        'Fixture',
        '00:00:00:00:00:01',
        -50,
        1,
        2412,
        'WPA2',
        'PSK',
        'CCMP',
        False,
    )

    rows = normalize_scan(
        CollectedScan(
            'fixture',
            [
                raw,
                replace(raw, ssid='Fixture '),
                replace(raw, ssid='fixture'),
            ],
            None,
        ),
        uuid4(),
        Platform.WINDOWS,
        'fixture-version',
    )

    assert len(rows) == 3

    assert {row.ssid for row in rows} == {
        'Fixture',
        'Fixture ',
        'fixture',
    }


def test_deduplication_preserves_unknown_frequency():
    from dataclasses import replace

    raw = RawAccessPoint(
        'Fixture',
        '00:00:00:00:00:01',
        -50,
        1,
        None,
        'WPA2',
        'PSK',
        'CCMP',
        False,
    )

    rows = normalize_scan(
        CollectedScan(
            'fixture',
            [raw, replace(raw, signal_dbm=-60)],
            None,
        ),
        uuid4(),
        Platform.WINDOWS,
        'fixture-version',
    )

    assert len(rows) == 2


@pytest.mark.parametrize(
    "raw, length, expected_ssid, expected_invalid",
    [
        (b"MinhaRede", 9, "MinhaRede", False),
        (b" Rede ", 6, " Rede ", False),
        (b"\xef\xbf\xbd", 3, "\ufffd", False),
        (b"\xff\xfe", 2, None, True),
        (b"", 0, None, False),
        (b"A" * 32, 33, None, False),
    ],
)
def test_decode_ssid_identity(
    raw,
    length,
    expected_ssid,
    expected_invalid,
):
    from etd_local_api.collectors.windows import (
        decode_ssid,
    )

    ssid, invalid = decode_ssid(
        raw,
        length,
    )

    assert ssid == expected_ssid
    assert invalid is expected_invalid
