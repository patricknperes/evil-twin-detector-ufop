"""Synthetic verification only. No collected observations or empirical performance claims."""
from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest

from evil_twin_contracts.models import Platform, WifiObservation, EligibilityStatus
from etd_local_api.inference import _canonical_observation, _extract, _atomic_context_verified
from research.features.extraction import extract_features, read_schema, validate_frozen_policy
from research.evaluation.diagnostics import feature_report
from research.evaluation.protocol import proposed_normal_acceptance, proposed_labeled_acceptance


def observation(**changes):
    values = dict(observation_id=uuid4(), scan_id=uuid4(), captured_at_utc=datetime.now(timezone.utc),
                  platform=Platform.WINDOWS, collector_version='test', interface_id='test-interface',
                  ssid='synthetic', bssid='02:00:00:00:00:01', signal_dbm=-55.0, channel=6,
                  frequency_mhz=2437, security_protocol='WPA2', authentication_type='PSK',
                  cipher='CCMP', is_connected=False, is_cached=False, availability_flags={}, quality_flags=[])
    return WifiObservation.model_validate({**values, **changes})


@pytest.mark.parametrize('changes, status, reason', [
    ({}, 'ELIGIBLE', None),
    ({'is_cached': True}, 'INSUFFICIENT_CONTEXT', 'CACHED_OBSERVATION'),
    ({'is_cached': None, 'availability_flags': {'is_cached': 'UNKNOWN'}}, 'INSUFFICIENT_CONTEXT', 'FRESHNESS_NOT_VERIFIED'),
    ({'quality_flags': ['SCAN_FRESHNESS_NOT_VERIFIED']}, 'INSUFFICIENT_CONTEXT', 'FRESHNESS_NOT_VERIFIED'),
    ({'quality_flags': ['SCAN_CACHED_OBSERVATION']}, 'INSUFFICIENT_CONTEXT', 'CACHED_OBSERVATION'),
    ({'signal_dbm': 0}, 'INSUFFICIENT_CONTEXT', 'ZERO_RSSI_REVIEW_REQUIRED'),
    ({'signal_dbm': -145}, 'MISSING_REQUIRED_FEATURE', 'INVALID_PHYSICAL_MEASUREMENT'),
    ({'frequency_mhz': 5180}, 'MISSING_REQUIRED_FEATURE', 'CHANNEL_FREQUENCY_MISMATCH'),
    ({'frequency_mhz': None, 'availability_flags': {'frequency_mhz': 'NOT_MEASURED'}}, 'MISSING_REQUIRED_FEATURE', 'NOT_MEASURED'),
    ({'channel': None, 'availability_flags': {'channel': 'NOT_MEASURED'}}, 'MISSING_REQUIRED_FEATURE', 'NOT_MEASURED'),
])
def test_runtime_uses_full_profile_even_when_ablated(changes, status, reason):
    obs = observation(**changes)
    # Frequency omitted from model input, not from the eligibility policy.
    release = SimpleNamespace(profile='radio_frequency_v1', feature_names=('rssi_dbm','channel'))
    values, missing, actual = _extract(obs, [obs], release, atomic_verified=False)
    scientific = extract_features([_canonical_observation(obs)], release.profile)[0]
    assert actual.value == scientific.eligibility == status
    assert missing == scientific.missing_reasons
    assert values == {name: scientific.values.get(name) for name in release.feature_names}
    if reason:
        assert reason in missing.values()


def test_fixed_band_uses_frozen_band_not_other_networks():
    obs = observation()
    other = observation(channel=36, frequency_mhz=5180)
    release = SimpleNamespace(profile='radio_core_v1', feature_names=('rssi_dbm','channel'), verified_frequency_band='2.4')
    assert _extract(obs, [obs, other], release, atomic_verified=False)[2] is EligibilityStatus.ELIGIBLE
    assert _extract(other, [obs, other], release, atomic_verified=False)[2] is not EligibilityStatus.ELIGIBLE
    assert not _atomic_context_verified([observation(platform=Platform.LINUX)])


def test_training_variance_ignores_ineligible_measurements():
    raw = _canonical_observation(observation())
    stale = {**raw, 'record_digest': 'stale', 'rssi_dbm': -100, 'is_cached': True}
    good = {**raw, 'record_digest': 'good'}
    rows = extract_features([raw, good, stale], 'radio_frequency_v1')
    report = feature_report(rows, ['rssi_dbm','channel','frequency_mhz'])
    assert report['eligible']==2
    assert report['features']['rssi_dbm']['variance']==0
    assert report['features']['rssi_dbm']['observed']==2


def test_all_missing_radio_fields_are_ineligible_not_exception():
    row = _canonical_observation(observation())
    row.update(rssi_dbm=None, channel=None, frequency_mhz=None)
    assert extract_features([row], 'radio_frequency_v1')[0].eligibility=='MISSING_REQUIRED_FEATURE'


@pytest.mark.parametrize('field,value', [('eligibility_policy','OLD'),('primary_algorithm','IsolationForest'),
    ('selected_features',['channel','rssi_dbm','frequency_mhz']),('target_normal_false_alert_rate',.1),('primary_variant','without_channel')])
def test_frozen_policy_refuses_incompatible_metadata(field,value):
    schema=read_schema()
    manifest=dict(algorithm='OneClassSVM',feature_schema_version='1.1.0/radio_frequency_v1/full',dataset_manifest_ids=['etd_local_scientific_sessions_v1'])
    provenance=dict(feature_profile='radio_frequency_v1',primary_variant='full',eligibility_policy='R05_FULL_PROFILE_SHARED',primary_algorithm='OneClassSVM',selected_features=['rssi_dbm','channel','frequency_mhz'],target_normal_false_alert_rate=.05)
    assert validate_frozen_policy(manifest,provenance,schema)==provenance['selected_features']
    provenance[field]=value
    with pytest.raises(ValueError):
        validate_frozen_policy(manifest,provenance,schema)


def test_proposed_targets_do_not_approve_and_detect_insufficient_class_coverage():
    normal=proposed_normal_acceptance({'coverage':.95,'false_alert_rate_eligible':.05})
    assert normal['status']=='PROPOSED_TARGETS_MET' and normal['scientific_approval'] is False
    assert proposed_normal_acceptance({'coverage':.5,'false_alert_rate_eligible':0})['status']=='PROPOSED_TARGETS_NOT_MET'
    result={'coverage':.95,'class_totals':{'NORMAL':90,'EVIL_TWIN':10},'class_eligible':{'NORMAL':90,'EVIL_TWIN':5},'metrics':{'normal_false_alert_rate':0,'recall':1}}
    assert proposed_labeled_acceptance(result)['checks']['coverage_each_class'] is False


def test_frozen_score_shared_with_actual_runtime():
    np=pytest.importorskip('numpy'); pytest.importorskip('sklearn')
    from sklearn.preprocessing import StandardScaler
    from sklearn.svm import OneClassSVM
    from research.features.scoring import score_frozen_rows
    from etd_local_api.inference import FrozenModel
    matrix=np.array([[-50.,6.],[-55.,6.],[-60.,11.],[-65.,11.]])
    scaler=StandardScaler().fit(matrix); estimator=OneClassSVM(nu=.05).fit(scaler.transform(matrix))
    release=FrozenModel(None,('rssi_dbm','channel'),'radio_frequency_v1',estimator,scaler,'test')
    scores=score_frozen_rows(estimator,scaler,matrix)
    for vector,score in zip(matrix,scores):
        assert release.score(dict(zip(release.feature_names,vector)))==score
        assert not release.score(dict(zip(release.feature_names,vector)))>score
