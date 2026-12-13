"""Synthetic evidence only: protocol checks do not establish ground truth."""
import pytest
from research.datasets.pipeline.session_policy import protocol_review, session_purpose


def report():
    return {'session_purpose':'NORMAL_CAMPAIGN', 'target_scans':2, 'planned_interval_seconds':120,
            'counts':{'exported':2, 'total_scans':2, 'completed_scans':2, 'matched_scans':2,
                      'failed_or_cancelled_scans':0, 'missing_scans':0, 'multiple_match_scans':0, 'pending_scans':0}}


def cfg(stamp, interval=120):
    return {'configuration':{'source':'PERIODIC','periodic_enabled':True,'configured_interface_matches':True,
                             'configured_interval_seconds':interval,'requested_at_utc':stamp}}


def test_protocol_matching_requests_never_approves_training():
    evidence = {'a':cfg('2026-11-30T10:00:00+00:00'), 'b':cfg('2026-11-30T10:02:03+00:00')}
    review = protocol_review(report(), evidence)
    assert review['status'] == 'DECLARED_PARAMETERS_MATCH_REVIEW_REQUIRED'
    assert review['configuration_matches'] == 2
    assert review['observed_request_gap_min_seconds'] == review['observed_request_gap_max_seconds'] == 123
    assert review['deviations'] == []


def test_protocol_reports_missing_and_different_configuration():
    r = report(); r['target_scans'] = 10
    review = protocol_review(r, {'a':cfg('2026-11-30T10:00:00Z',180), 'b':{'configuration':None}})
    assert set(review['deviations']) == {'SCAN_TARGET_NOT_EXACTLY_MET','REQUEST_CONFIGURATION_MISMATCH','REQUEST_CONFIGURATION_UNRECORDED'}
    assert review['configuration_mismatches'] == review['configuration_unrecorded'] == 1
    assert review['observed_request_gap_min_seconds'] is None
    assert protocol_review(r, None)['configuration_unrecorded'] == 2


@pytest.mark.parametrize('bad', [None, True, 'normal', [], 0])
def test_invalid_purpose_is_not_legacy(bad):
    with pytest.raises(ValueError, match='Invalid session purpose'):
        session_purpose({'session_purpose':bad})
    assert session_purpose({}) == 'LEGACY_UNCLASSIFIED'


def test_old_local_dataset_cannot_enter_normal_training(tmp_path):
    import json
    from research.training.gates import ScientificGateError, validate_approval
    manifest = tmp_path/'manifest.json'; manifest.write_text('{}')
    quality = tmp_path/'quality.json'
    quality.write_text(json.dumps({'dataset_id':'etd_local_scientific_sessions_v1'}))
    with pytest.raises(ScientificGateError, match='assembled explicitly'):
        validate_approval(tmp_path/'records.jsonl', quality, manifest, tmp_path/'approval.json', 'radio_frequency_v1')
