"""Prepared unit cases: DO NOT execute until final platform validation phase."""
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from etd_local_api.observability import AlertPolicy, add_eligible_alert, explain_codes
from etd_local_api.reports import ReportQuery, mask_bssid, mask_ssid, safe_csv


def test_evidence_describes_observations_without_claiming_attack():
    evidence = explain_codes(['BSSID_NOT_IN_APPROVED_REFERENCE', 'SECURITY_DIFFERS_FROM_APPROVED_REFERENCE'])
    assert len(evidence) == 2
    assert evidence[0]['kind'] == 'OBSERVAVEL'
    assert 'não é prova' in evidence[1]['detail']
    assert not any('confirmado' in item['title'].lower() for item in evidence)


def test_csv_exports_never_execute_formulas():
    for value in ('=1+1', '+SUM(A1)', '-cmd', '@SUM(1)', '\t=HYPERLINK(1)', '  =2', '\ufeff=2'):
        assert safe_csv(value).startswith("'")
    assert safe_csv('WiFi-Universidade') == 'WiFi-Universidade'
    assert mask_bssid('AA:BB:CC:DD:EE:FF') == 'AA:BB:CC:**:**:**'
    assert mask_bssid('invalid') == '**:**:**:**:**:**'
    assert mask_ssid('MinhaRede') == '[SSID oculto]'
    assert mask_ssid('') == ''


def test_report_enforces_explicit_unmasking_and_bounded_filters():
    with pytest.raises(ValidationError):
        ReportQuery(source='NETWORKS', format='CSV', mask_identifiers=False)
    with pytest.raises(ValidationError):
        ReportQuery(source='ANALYSES', format='PDF', status='ATTACK_CONFIRMED')
    with pytest.raises(ValidationError):
        ReportQuery(source='SCIENTIFIC', format='CSV', date_from='2026-11-01')
    verified = ReportQuery(source='NETWORKS',format='CSV',mask_identifiers=False,confirm_unmasked=True)
    assert verified.mask_identifiers is False


def test_inconclusive_and_unverified_scans_never_generate_alerts():
    result = SimpleNamespace(status=SimpleNamespace(value='CONTEXTO_INSUFICIENTE'),
                             eligibility=SimpleNamespace(value='INSUFFICIENT_CONTEXT'))
    assert add_eligible_alert(None, result, None, cached=False) is False
    result.status.value = 'SUSPEITA'
    assert add_eligible_alert(None, result, None, cached=False) is False


def test_alert_policy_rejects_too_frequent_requests():
    with pytest.raises(ValidationError):
        AlertPolicy(cooldown_seconds=10)
    assert AlertPolicy().channel == 'IN_APP'
