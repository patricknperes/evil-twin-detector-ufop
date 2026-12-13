"""Development-only synthetic *unit fixtures*, not source records or research results.

These tests are PREPARED, not executed as part of phase 04 delivery.
"""
from research.features.extraction import extract_features


def fixture_record(record: str, *, ssid="ssid", bssid="ap1", security="WPA2", rssi=-50, channel=6):
    return {
        "record_digest": record, "dataset_id": "TEST_FIXTURE_NOT_REAL_DATA",
        "environment_digest": "env", "session_digest": "session", "observed_at_utc": "2026-01-01T00:00:00Z",
        "ssid_digest": ssid, "bssid_digest": bssid, "rssi_dbm": rssi, "channel": channel,
        "frequency_mhz": 2437, "security_protocol": security,
        "availability_flags": {}, "quality_flags": [],
    }


def test_radio_core_without_imputation():
    records = [fixture_record("r1"), fixture_record("r2", rssi=None)]
    extracted = extract_features(records, "radio_core_v1")
    assert extracted[0].eligibility == "ELIGIBLE"
    assert extracted[0].values == {"rssi_dbm": -50.0, "channel": 6.0}
    assert extracted[1].eligibility == "MISSING_REQUIRED_FEATURE"
    assert "rssi_dbm" not in extracted[1].values


def test_contextual_requires_approved_atomic_scan_semantics():
    records = [fixture_record("r1"), fixture_record("r2", bssid="ap2", security="OPEN")]
    import pytest
    with pytest.raises(ValueError, match="atomic-scan"):
        extract_features(records, "contextual_v1")
    rows = extract_features(records, "contextual_v1", atomic_scan_verified=True)
    assert all(row.values["same_ssid_ap_count"] == 2.0 for row in rows)
    assert all(row.values["same_ssid_security_variants"] == 2.0 for row in rows)


def test_other_sessions_are_not_exposed_as_same_scan():
    first, second = fixture_record("r1"), fixture_record("r2", bssid="ap2")
    second["session_digest"] = "other"
    rows = extract_features([first, second], "contextual_v1", atomic_scan_verified=True)
    assert all(row.values["same_ssid_ap_count"] == 1.0 for row in rows)


def test_zero_rssi_fails_closed():
    row = fixture_record("r1", rssi=0)
    row["quality_flags"] = ["ZERO_RSSI_REVIEW"]
    assert extract_features([row], "radio_core_v1")[0].eligibility == "INSUFFICIENT_CONTEXT"

def test_cached_observation_is_not_eligible():
    row = fixture_record("cached")

    row["quality_flags"] = [
        "SCAN_CACHED_OBSERVATION"
    ]

    result = extract_features(
        [row], "radio_frequency_v1"
    )[0]

    assert result.eligibility == "INSUFFICIENT_CONTEXT"

    assert (
        result.missing_reasons["freshness"]
        == "CACHED_OBSERVATION"
    )


def test_unverified_freshness_is_not_eligible():
    row = fixture_record("unknown")

    row["quality_flags"] = [
        "SCAN_FRESHNESS_NOT_VERIFIED"
    ]

    result = extract_features(
        [row], "radio_frequency_v1"
    )[0]

    assert result.eligibility == "INSUFFICIENT_CONTEXT"

    assert (
        result.missing_reasons["freshness"]
        == "FRESHNESS_NOT_VERIFIED"
    )


def test_freshness_filter_preserves_original_records():
    from copy import deepcopy

    first = fixture_record("fresh")
    second = fixture_record("cached")
    third = fixture_record("unknown")

    second["quality_flags"] = [
        "SCAN_CACHED_OBSERVATION"
    ]

    third["quality_flags"] = [
        "SCAN_FRESHNESS_NOT_VERIFIED"
    ]

    records = [first, second, third]

    original = deepcopy(records)

    results = extract_features(
        records, "radio_frequency_v1"
    )

    assert len(results) == 3

    assert [r.eligibility for r in results] == [
        "ELIGIBLE",
        "INSUFFICIENT_CONTEXT",
        "INSUFFICIENT_CONTEXT",
    ]

    assert records == original


import pytest


@pytest.mark.parametrize(
    "rssi",
    [-140, -100, -85, -50, -1],
)
def test_valid_rssi_boundaries(rssi):
    row = fixture_record("valid-rssi", rssi=rssi)

    result = extract_features(
        [row], "radio_frequency_v1"
    )[0]

    assert result.eligibility == "ELIGIBLE"
    assert result.values["rssi_dbm"] == float(rssi)


@pytest.mark.parametrize(
    "rssi",
    [
        -141,
        1,
        50,
        float("nan"),
        float("inf"),
        float("-inf"),
        None,
        True,
        False,
        "-50",
    ],
)
def test_invalid_rssi_is_not_eligible(rssi):
    row = fixture_record("invalid-rssi", rssi=rssi)

    result = extract_features(
        [row], "radio_frequency_v1"
    )[0]

    assert result.eligibility == "MISSING_REQUIRED_FEATURE"
    assert "rssi_dbm" not in result.values
    assert "rssi_dbm" in result.missing_reasons


def test_zero_rssi_without_quality_flag():
    row = fixture_record("zero-rssi", rssi=0)

    assert row["quality_flags"] == []

    result = extract_features(
        [row], "radio_frequency_v1"
    )[0]

    assert result.eligibility == "INSUFFICIENT_CONTEXT"

    assert (
        result.missing_reasons["rssi_dbm"]
        == "ZERO_RSSI_REVIEW_REQUIRED"
    )


@pytest.mark.parametrize(
    "channel, frequency",
    [
        (1, 2412),
        (6, 2437),
        (11, 2462),
        (14, 2484),
        (36, 5180),
        (44, 5220),
        (149, 5745),
        (2, 5935),
        (1, 5955),
        (233, 7115),
    ],
)
def test_valid_channel_frequency_pair(
    channel, frequency
):
    row = fixture_record(
        "valid-radio", channel=channel
    )

    row["frequency_mhz"] = frequency

    result = extract_features(
        [row], "radio_frequency_v1"
    )[0]

    assert result.eligibility == "ELIGIBLE"


@pytest.mark.parametrize(
    "channel, frequency, field, reason",
    [
        (6, 5180, "channel",
         "CHANNEL_FREQUENCY_MISMATCH"),

        (36, 2437, "channel",
         "CHANNEL_FREQUENCY_MISMATCH"),

        (149, 2412, "channel",
         "CHANNEL_FREQUENCY_MISMATCH"),

        (6.5, 2437, "channel",
         "NON_INTEGER_CHANNEL"),

        (6, 2500, "frequency_mhz",
         "UNSUPPORTED_WIFI_FREQUENCY"),

        (6, 2438, "frequency_mhz",
         "UNSUPPORTED_WIFI_FREQUENCY"),

        (6, 2437.5, "frequency_mhz",
         "UNSUPPORTED_WIFI_FREQUENCY"),
    ],
)
def test_invalid_channel_frequency_pair(
    channel, frequency, field, reason
):
    row = fixture_record(
        "invalid-radio", channel=channel
    )

    row["frequency_mhz"] = frequency

    result = extract_features(
        [row], "radio_frequency_v1"
    )[0]

    assert result.eligibility == (
        "MISSING_REQUIRED_FEATURE"
    )

    assert result.missing_reasons[field] == reason
