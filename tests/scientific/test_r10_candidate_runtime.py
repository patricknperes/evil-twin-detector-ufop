"""Artificial fixtures only; the real inventory is pinned in production code."""
import hashlib
import json
import platform
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import joblib
import numpy as np
import scipy
import sklearn
from sklearn.preprocessing import StandardScaler
from sklearn.svm import OneClassSVM

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'services/local-api/app'))
from etd_local_api import experimental_candidate as runtime
from etd_local_api.experimental_inference import ExperimentalModelError

def fixture(root):
    x = np.random.default_rng(0).normal(size=(40,3))
    scaler = StandardScaler().fit(x)
    svm = OneClassSVM(nu=.05).fit(scaler.transform(x))
    assert len(svm.support_vectors_)==16
    joblib.dump(svm,root/'one_class_svm.joblib')
    joblib.dump(scaler,root/'scaler.joblib')
    meta={'schema':'etd_r10_candidate_bundle_v1','version':runtime.VERSION,'candidate_id':'ETD-R10-OCSVM-1X',
          'status':'EXPLORATORY_ONLY_NOT_APPROVED','features':list(runtime.FEATURES),'feature_profile':'radio_frequency_v1',
          'algorithm':'OneClassSVM','hyperparameters':{'kernel':'rbf','gamma':'scale','nu':.05},
          'score':'negative_decision_function','scaler_fit_scope':'REAL_TRAIN_ONLY','threshold_rule':'P95 higher; score > threshold',
          'dependencies':{'python':platform.python_version(),'numpy':np.__version__,'scipy':scipy.__version__,
                         'sklearn':sklearn.__version__,'joblib':joblib.__version__}}
    meta.update(dict.fromkeys(('test_scored','release_allowed','training_scientifically_approved','production_approved',
                               'independent_review','runtime_integration_allowed'),False))
    for name,obj in [('metadata.json',meta),('metrics.json',{'threshold':runtime.THRESHOLD,'support_vectors':16,
            'single_row_parity':True,'synthetic_training':0,'real_counts':{'reference':58,'train':262,'validation':72}}),
            ('thresholds.json',{'one_class_svm':runtime.THRESHOLD})]:
        (root/name).write_text(json.dumps(obj))
    pins={p.name:(p.stat().st_size,hashlib.sha256(p.read_bytes()).hexdigest()) for p in root.iterdir()}
    path=root/'inventory.json'
    path.write_text(json.dumps({n:{'bytes':s,'sha256':h} for n,(s,h) in pins.items()}))
    return pins,hashlib.sha256(path.read_bytes()).hexdigest()

class RuntimeTests(unittest.TestCase):
    def test_load_pinned_fixture_and_score(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); pins,digest=fixture(root)
            with patch.object(runtime,'INVENTORY',pins),patch.object(runtime,'INVENTORY_HASH',digest):
                model=runtime.load_candidate(root)
                self.assertEqual(model.status()['version'],runtime.VERSION)
                result=model.analyze({'record_digest':'fixture','environment_digest':'test-env','session_digest':'test-scan','rssi_dbm':-52,'channel':56,'frequency_mhz':5280,'quality_flags':[],'is_cached':False})
                self.assertEqual(set(result['results']),{'one_class_svm'})
                self.assertFalse(result['scientific_approved'])
    def test_digest_mismatch_before_pickle(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); pins,digest=fixture(root)
            with patch.object(runtime,'INVENTORY',pins),patch.object(runtime,'INVENTORY_HASH',digest),patch('joblib.load') as deserialize:
                (root/'one_class_svm.joblib').write_bytes(b'invalid')
                with self.assertRaisesRegex(ExperimentalModelError,'DIGEST_MISMATCH'):
                    runtime.load_candidate(root)
                deserialize.assert_not_called()
    def test_frozen_runtime_rejected(self):
        with patch.object(sys,'frozen',True,create=True),patch.object(runtime,'read_verified') as verify:
            with self.assertRaisesRegex(ExperimentalModelError,'DEVELOPMENT_ONLY'):
                runtime.load_candidate(Path('/fake'))
            verify.assert_not_called()
