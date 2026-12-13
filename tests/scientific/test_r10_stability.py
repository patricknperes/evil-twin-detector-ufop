import copy
import hashlib
import json
from pathlib import Path
import tempfile
import sys
import unittest
from unittest.mock import patch
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'scripts'))
from research.training import r10_stability as core
import r10_stability as cli

def h(x): return hashlib.sha256(x.encode()).hexdigest()

def fixture():
    folds={'reference':[],'train':[],'validation':[]}
    sessions={}
    for i,name in enumerate(('reference','train','train','validation')):
        for j in range(24):
            rid=h(f'{i}/{j}'); sid=h(f'closed{i}')
            ch=1 if j%2==0 else 36
            folds[name].append(dict(record_digest=rid,dataset_id='fixture',environment_digest=h(f'env{i}'),
                session_digest=h(f'scan{i}/{j}'),ap_digest=h(f'ap{i}/{j%2}'),bssid_digest=h(f'bssid{i}/{j%2}'),
                quality_flags=[],is_cached=False,rssi_dbm=-70+j%12+i,channel=ch,frequency_mhz=2412 if ch==1 else 5180))
            sessions[rid]=sid
    return folds,sessions

class StabilityTests(unittest.TestCase):
    def test_components_join_experimental_sessions(self):
        f,s=fixture(); rows=sum(f.values(),[])
        self.assertEqual(len(core.grouped(rows,s)),4)
        for r in f['reference']: s[r['record_digest']]=s[f['train'][0]['record_digest']]
        self.assertEqual(len(core.grouped(rows,s)),3)
        with self.assertRaisesRegex(ValueError,'overlap'): core.stability(f,quarantine={'sealed'},sessions=s)
    def test_protected_and_incomplete_mapping_fail(self):
        f,s=fixture()
        with self.assertRaisesRegex(ValueError,'Protected'): core.stability(f,quarantine={f['train'][0]['record_digest']},sessions=s)
        s.pop(next(iter(s)))
        with self.assertRaisesRegex(ValueError,'Incomplete'): core.stability(f,quarantine={'sealed'},sessions=s)
    def test_actual_models_and_counts(self):
        f,s=fixture(); before=copy.deepcopy(f)
        with patch.object(core,'SEEDS',(42,)), patch.object(core,'MULTIPLIERS',(1,2)):
            result=core.stability(f,quarantine={'sealed'},sessions=s)
        self.assertEqual(f,before)
        self.assertEqual(result['feasible_pairs'],12)
        self.assertEqual(len(result['runs']),48)
        self.assertEqual(result['eligible_development'],96)
        self.assertFalse(result['release_allowed']); self.assertFalse(result['test_scored'])
        self.assertIsNone(result['selected_candidate'])
        self.assertEqual(len(result['summary']),4)
        for row in result['runs']:
            self.assertNotEqual(row['calibration_group'],row['evaluation_group'])
            self.assertEqual(row['real_train'],48)
            self.assertEqual(row['calibration_eligible'],24); self.assertEqual(row['evaluation_eligible'],24)
            self.assertEqual(row['synthetic_train'],0 if row['multiplier']==1 else 48)
            self.assertEqual(row['evaluation_alert_rate'],row['evaluation_alerts']/24)
    def test_threshold_only_from_calibration(self):
        f,s=fixture()
        def fake_score(model,x): return np.arange(len(x),dtype=float)
        class FakeModel:
            def fit(self,x): return self
            def set_params(self,**kwargs): return self
        # 24 calibration rows, higher P95 is index 22; distinct evaluation row count
        # for one group prevents a threshold computed on evaluation from matching.
        victim=f['reference']; removed=victim.pop(); s.pop(removed['record_digest'])
        with patch.object(core,'SEEDS',(42,)), patch.object(core,'MULTIPLIERS',(1,)), patch.object(core,'_score',fake_score),patch.object(core,'_model',return_value=FakeModel()):
            result=core.stability(f,quarantine={'sealed'},sessions=s)
        for row in result['runs']:
            self.assertEqual(row['threshold'],float(np.quantile(np.arange(row['calibration_eligible']),.95,method='higher')))
    def test_previous_report_must_match_before_inputs(self):
        with tempfile.TemporaryDirectory() as tmp:
            ds=Path(tmp); rec=ds/'records.jsonl'; rec.write_text('{}\n'); splits=ds/'splits'; splits.mkdir()
            prior=ds/'comparison.json';prior.write_text('{}')
            out=ds/'out.json'
            with patch.object(cli,'inputs') as inputs:
                with self.assertRaisesRegex(ValueError,'SHA-256'):
                    cli.run_new(rec,splits,dataset=ds,old_records=rec,old_test=rec,config=rec,draft=rec,declaration=rec,comparison=prior,output=out)
                inputs.assert_not_called()
            self.assertFalse(out.exists())
            self.assertFalse((ds/'HOLDOUT_OPERATION.lock').exists())
if __name__=='__main__':unittest.main()
