"""Pure tests for comparison: no radio, model, database or dataset needed."""
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from unittest import TestCase
from evil_twin_contracts.models import WifiObservation, TrustedReference
from etd_local_api.reference_comparison import compare_reference


class ReferenceComparisonTests(TestCase):
    def setUp(self):
        now = datetime.now(timezone.utc)
        self.obs = WifiObservation(observation_id=uuid4(), scan_id=uuid4(),
            captured_at_utc=now, platform='WINDOWS', collector_version='fixture',
            interface_id='wifi', ssid='fixture', bssid='02:00:00:00:00:01',
            signal_dbm=-52, channel=56, frequency_mhz=5280, security_protocol='WPA2',
            authentication_type='PSK', cipher='CCMP', is_connected=True, is_cached=False)
        self.ref = TrustedReference(reference_id=uuid4(), version='test', context_id='WINDOWS:wifi',
            ssid='fixture', allowed_bssids=['02:00:00:00:00:01'], expected_security=['wpa2'],
            approved_by='fixture', approved_at_utc=now-timedelta(seconds=1), frozen=True)

    def test_match_and_traceability(self):
        result = compare_reference(self.obs, self.ref)
        self.assertEqual(result.status,'MATCH')
        self.assertEqual(result.reference_id,self.ref.reference_id)
        self.assertEqual(result.reasons,[])
        self.assertEqual(result.observation_id,self.obs.observation_id)

    def test_different_metadata_not_attack_verdict(self):
        observation = self.obs.model_copy(update={'bssid':'02:00:00:00:00:02','security_protocol':'OPEN'})
        result = compare_reference(observation,self.ref)
        self.assertEqual(result.status,'DIFFERENT')
        self.assertEqual(set(result.reasons),{'BSSID_NOT_IN_APPROVED_REFERENCE','SECURITY_DIFFERS_FROM_APPROVED_REFERENCE'})

    def test_no_reference(self):
        self.assertEqual(compare_reference(self.obs,None).status,'NO_REFERENCE')

    def test_wrong_context(self):
        self.assertEqual(compare_reference(self.obs,self.ref.model_copy(update={'context_id':'WINDOWS:other'})).status,'INSUFFICIENT_CONTEXT')

    def test_old_observation(self):
        ref=self.ref.model_copy(update={'approved_at_utc':self.obs.captured_at_utc+timedelta(seconds=1)})
        self.assertIn('OBSERVATION_PRECEDES_REFERENCE',compare_reference(self.obs,ref).reasons)

    def test_incomplete_or_cached(self):
        for change in ({'is_cached':True},{'is_cached':None},{'quality_flags':['IE_DATA_UNAVAILABLE']},
                       {'bssid':None},{'ssid':None},{'security_protocol':None}):
            with self.subTest(change=change):
                self.assertEqual(compare_reference(self.obs.model_copy(update=change),self.ref).status,'INSUFFICIENT_CONTEXT')
