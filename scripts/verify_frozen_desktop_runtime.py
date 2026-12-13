#!/usr/bin/env python3
"""Check locally authored frozen model vectors on this desktop, without pinning."""
from __future__ import annotations
import argparse
import hashlib
import io
import json
import math
import platform
import sys
from pathlib import Path
from datetime import datetime, timezone

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from research.training.gates import load_json,sha256,ScientificGateError
from research.features.extraction import read_schema, validate_frozen_policy
from research.features.scoring import score_frozen_rows


def verify(*, release: Path, output: Path, trust_local_joblib: bool) -> dict:
    if not trust_local_joblib or output.exists():
        raise ScientificGateError('Explicit local joblib trust and a new output file required')
    if release.is_symlink() or any((release/name).is_symlink() for name in ('model_manifest.json','model.joblib','scaler.joblib','feature_schema.json','scientific_provenance.json','parity_vectors_UNVALIDATED.json')):
        raise ScientificGateError('Symlinked release not accepted')
    m=load_json(release/'model_manifest.json'); p=load_json(release/'scientific_provenance.json'); vectors=load_json(release/'parity_vectors_UNVALIDATED.json')
    import joblib
    import sklearn
    import numpy as np
    from sklearn.svm import OneClassSVM
    from sklearn.ensemble import IsolationForest
    from sklearn.preprocessing import StandardScaler
    target={'Windows':'WINDOWS','Linux':'LINUX'}.get(platform.system())
    if target is None:raise ScientificGateError('Unsupported desktop platform')
    if p['packages']['scikit-learn']!=sklearn.__version__ or p['packages']['numpy']!=np.__version__:
        raise ScientificGateError('Runtime library versions differ from the frozen model')
    schema=release/'feature_schema.json'
    if sha256(schema)!=p['feature_schema_sha256'] or sha256(schema)!=sha256(ROOT/'research/features/feature_schema.json'):
        raise ScientificGateError('Frozen feature schema mismatch')
    names=validate_frozen_policy(m,p,read_schema());threshold=float(m['threshold'])
    if vectors['input_feature_order']!=names or vectors['threshold']!=threshold or not math.isfinite(threshold):
        raise ScientificGateError('Parity feature order or threshold mismatch')
    raw=[]
    for name,field in [('model.joblib','model_sha256'),('scaler.joblib','scaler_sha256')]:
        file=release/name
        if file.stat().st_size>100*1024*1024:raise ScientificGateError('Artifact too large')
        data=file.read_bytes()
        if hashlib.sha256(data).hexdigest()!=m[field]:raise ScientificGateError('Frozen artifact checksum mismatch')
        raw.append(data)
    model,scaler=(joblib.load(io.BytesIO(data)) for data in raw)
    expected={'OneClassSVM':OneClassSVM,'IsolationForest':IsolationForest}.get(m['algorithm'])
    if type(model) is not expected or type(scaler) is not StandardScaler or model.n_features_in_!=len(names) or scaler.n_features_in_!=len(names):
        raise ScientificGateError('Unexpected frozen estimator or feature count')
    samples=vectors['vectors']
    if not 1<=len(samples)<=1000:raise ScientificGateError('Invalid parity sample count')
    matrix=np.asarray([v['features'] for v in samples],dtype=float); expected_scores=np.asarray([v['desktop_score'] for v in samples],dtype=float)
    if matrix.shape!=(len(samples),len(names)) or not np.isfinite(matrix).all() or not np.isfinite(expected_scores).all():
        raise ScientificGateError('Invalid parity vectors')
    scores=score_frozen_rows(model,scaler,matrix)
    if not np.isfinite(scores).all():raise ScientificGateError('Invalid runtime scores')
    # Fixed conservative tolerances, not user-selectable or silently widened.
    error=np.abs(scores-expected_scores); numeric=bool(np.allclose(scores,expected_scores,rtol=1e-4,atol=1e-5))
    decisions=bool(np.array_equal(scores>threshold,expected_scores>threshold))
    result={'status':'DESKTOP_NUMERIC_PARITY_PASSED' if numeric and decisions else 'DESKTOP_NUMERIC_PARITY_FAILED',
            'platform':target,'release_manifest_sha256':sha256(release/'model_manifest.json'),
            'parity_vectors_sha256':sha256(release/'parity_vectors_UNVALIDATED.json'),
            'scientific_provenance_sha256':sha256(release/'scientific_provenance.json'),
            'sample_count':len(samples),'max_absolute_error':float(error.max()),'absolute_tolerance':1e-5,'relative_tolerance':1e-4,
            'decisions_equal':decisions,'sklearn':sklearn.__version__,'numpy':np.__version__,
            'verified_at_utc':datetime.now(timezone.utc).isoformat(),'model_activated':False,
            'scoring_path':'SHARED_SINGLE_OBSERVATION_R05',
            'limitations':['Numerical parity only; not integrated application or attack performance validation']}
    output.parent.mkdir(parents=True,exist_ok=True)
    with output.open('x',encoding='utf-8') as f:json.dump(result,f,indent=2,allow_nan=False)
    return result


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--release',type=Path,required=True);p.add_argument('--output',type=Path,required=True);p.add_argument('--trust-local-joblib',action='store_true');args=p.parse_args()
    try:r=verify(**vars(args))
    except (OSError,ValueError,TypeError,KeyError,ImportError) as exc:print('BLOQUEADO: '+str(exc),file=sys.stderr);return 2
    print(json.dumps(r,indent=2));return 0 if r['status']=='DESKTOP_NUMERIC_PARITY_PASSED' else 2

if __name__=='__main__':raise SystemExit(main())
