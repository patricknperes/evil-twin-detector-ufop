"""Verify reviewed desktop promotion of a frozen local-collection release.
No artifacts are deserialized here; review remains a human attestation.
"""
from __future__ import annotations
import hashlib
import json
import math
from pathlib import Path
from datetime import datetime

LOCAL_DATASET = 'etd_local_scientific_sessions_v1'
EVIDENCE_FILES = ('frozen_model_manifest.json','normal_test_evaluation.json','labeled_test_evaluation.json','desktop_review.json','desktop_parity.json')


def hash_file(p):
    if p.is_symlink() or not p.is_file() or p.stat().st_size>100*1024*1024:
        raise ValueError('Invalid evidence file')
    h=hashlib.sha256()
    with p.open('rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''): h.update(chunk)
    return h.hexdigest()


def read(p):
    hash_file(p)
    result=json.loads(p.read_text(encoding='utf-8'))
    if not isinstance(result,dict): raise ValueError('Expected evidence object')
    return result


def verify_evidence(root: Path, promoted: dict, target: str):
    frozen_path=root/'frozen_model_manifest.json'; frozen=read(frozen_path); frozen_hash=hash_file(frozen_path)
    normal=read(root/'normal_test_evaluation.json'); labeled=read(root/'labeled_test_evaluation.json'); review=read(root/'desktop_review.json')
    parity=read(root/'desktop_parity.json')
    if target not in ('WINDOWS','LINUX') or LOCAL_DATASET not in frozen.get('dataset_manifest_ids',[]):
        raise ValueError('Local desktop release expected')
    expected=dict(frozen); expected['runtime_compatibility']=dict(frozen['runtime_compatibility'])
    expected['runtime_compatibility'][target]='SUPPORTED_VERIFIED'
    if promoted!=expected:
        raise ValueError('Promotion changed frozen parameters or another platform')
    if (normal.get('status')!='EVALUATED_ONCE_WITH_AUTHORIZATION' or normal.get('scope')!='INDEPENDENT_VERIFIED_NORMAL_TEST_ONLY' or
        labeled.get('status')!='EVALUATED_ONCE_WITH_INDEPENDENT_LAB_REVIEW' or labeled.get('scope')!='AUTHORIZED_LABELED_HELD_OUT_LAB_ONLY'):
        raise ValueError('Independent normal and labeled tests required')
    for result, field in [(normal,'model_manifest_sha256'),(labeled,'release_manifest_sha256')]:
        if (result.get(field)!=frozen_hash or result.get('frozen_threshold')!=frozen.get('threshold') or
            result.get('no_model_or_threshold_refit') is not True):
            raise ValueError('Evaluation does not bind frozen release')
    if (normal.get('eligibility_policy') != 'R05_FULL_PROFILE_SHARED' or
        labeled.get('eligibility_policy') != 'R05_FULL_PROFILE_SHARED' or
        parity.get('scoring_path') != 'SHARED_SINGLE_OBSERVATION_R05'):
        raise ValueError('R05 evaluation and shared scoring evidence required')
    nm=normal.get('metrics',{}); lm=labeled.get('metrics',{})
    if not isinstance(nm.get('eligible'),int) or nm['eligible']<=0 or not isinstance(nm.get('independent_group_count'),int) or nm['independent_group_count']<=0:
        raise ValueError('No eligible independent normal test')
    if any(type(lm.get(k)) is not int or lm[k]<0 for k in ('tp','tn','fp','fn')) or lm['tp']+lm['fn']<=0 or lm['tn']+lm['fp']<=0:
        raise ValueError('No eligible labeled classes')
    if (parity.get('status')!='DESKTOP_NUMERIC_PARITY_PASSED' or parity.get('platform')!=target or
        parity.get('release_manifest_sha256')!=frozen_hash or parity.get('decisions_equal') is not True or
        parity.get('parity_vectors_sha256')!=hash_file(root/'parity_vectors_UNVALIDATED.json') or
        parity.get('scientific_provenance_sha256')!=hash_file(root/'scientific_provenance.json') or
        type(parity.get('sample_count')) is not int or parity['sample_count']<=0):
        raise ValueError('Desktop numerical parity evidence missing or mismatched')
    required={'status':'DESKTOP_RUNTIME_AND_SCIENTIFIC_REVIEW_APPROVED','release_manifest_sha256':frozen_hash,
              'normal_evaluation_sha256':hash_file(root/'normal_test_evaluation.json'),
              'labeled_evaluation_sha256':hash_file(root/'labeled_test_evaluation.json'),
              'desktop_parity_sha256':hash_file(root/'desktop_parity.json'), 'platform':target,
              'desktop_runtime_verified':True,'scientific_acceptance':True,'joblib_locally_authored':True}
    if any(review.get(k)!=v for k,v in required.items()): raise ValueError('Independent desktop review not bound to evidence')
    if (not isinstance(review.get('reviewer'),str) or len(review['reviewer'].strip())<3 or
        not isinstance(review.get('notes'),str) or len(review['notes'].strip())<60 or
        not isinstance(review.get('evidence_urls'),list) or not review['evidence_urls'] or
        not all(isinstance(u,str) and u.startswith('https://') for u in review['evidence_urls'])):
        raise ValueError('Review evidence incomplete')
    dt=datetime.fromisoformat(review['reviewed_at_utc'].replace('Z','+00:00'))
    if dt.tzinfo is None: raise ValueError('Missing review timezone')
    if not math.isfinite(float(frozen['threshold'])): raise ValueError('Invalid threshold')
    return frozen_hash
