import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'scripts'))
from r10_candidate import fit_candidate, write_bundle, run_old, pinned_inputs
from research.training.r10_comparison import compare
from test_r10_comparison import fixture

class CandidateTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folds=fixture()
        cls.sessions={r['record_digest']:r['session_digest'] for r in cls.folds['train']}
        cls.prior=compare(cls.folds,quarantined={'reserved'},experimental_sessions=cls.sessions)
        first=cls.prior['experiments'][0]
        first['calibration_metrics']['alerts_on_declared_normal']=first['calibration_metrics']['normal_false_alerts']
        cls.candidate={'original_development_counts':cls.prior['real_counts'],
                       'original_calibration_threshold':first['threshold'],
                       'original_calibration_alerts':first['calibration_metrics']['alerts_on_declared_normal']}
    def fit(self, folds=None, quarantine=None, candidate=None, prior=None):
        return fit_candidate(folds or self.folds, quarantine or {'reserved'},self.sessions,
                             candidate or self.candidate,prior or self.prior)
    def test_reproduction_and_bundle(self):
        before=copy.deepcopy(self.folds)
        model,scaler,metrics=self.fit()
        self.assertEqual(self.folds,before)
        self.assertEqual(metrics['synthetic_training'],0)
        self.assertTrue(metrics['single_row_parity'])
        with tempfile.TemporaryDirectory() as t:
            out=Path(t)/'candidate'
            inv=write_bundle(out,model,scaler,metrics,{})
            self.assertEqual(len(inv),5)
            for name,item in inv.items():
                payload=(out/name).read_bytes()
                self.assertEqual(len(payload),item['bytes'])
                self.assertEqual(hashlib.sha256(payload).hexdigest(),item['sha256'])
            self.assertEqual(json.loads((out/'inventory.json').read_text()),inv)
            meta=json.loads((out/'metadata.json').read_text())
            for key in ('test_scored','release_allowed','production_approved','training_scientifically_approved','runtime_integration_allowed'):
                self.assertIs(meta[key],False)
            with self.assertRaisesRegex(ValueError,'already exists'):
                write_bundle(out,model,scaler,metrics,{})
    def test_quarantine_blocks_fit(self):
        with self.assertRaisesRegex(ValueError,'Protected'):
            self.fit(quarantine={'train-0'})
    def test_scaler_mismatch(self):
        p=copy.deepcopy(self.prior); p['scaler_mean'][0]+=1
        with self.assertRaisesRegex(ValueError,'Scaler changed'):
            self.fit(prior=p)
    def test_calibration_mismatch(self):
        c=copy.deepcopy(self.candidate); c['original_calibration_threshold']+=1
        with self.assertRaisesRegex(ValueError,'not reproduced'):
            self.fit(candidate=c)
    def test_candidate_hash_mismatch(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t)/'candidate.json'; p.write_text('{}')
            with self.assertRaisesRegex(ValueError,'SHA-256'):
                pinned_inputs(p,p,p)
    def test_old_receipt_blocks(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t); records=root/'records.jsonl'; records.write_text('{}\n')
            splits=root/'splits'; splits.mkdir()
            digest=hashlib.sha256(records.read_bytes()).hexdigest()
            (root/f'HOLDOUT_{digest}.normal.json').write_text('{}')
            with patch('r10_candidate.run_new') as new:
                with self.assertRaisesRegex(ValueError,'already accessed'):
                    run_old(records,splits)
                new.assert_not_called()
            self.assertFalse((root/'HOLDOUT_OPERATION.lock').exists())
