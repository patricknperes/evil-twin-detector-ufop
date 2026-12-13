"""Offline frozen-model evaluation of independently labeled, authorized lab captures.

No collection, attack generation, automatic ground truth or tuning is performed.
Only the new local collection namespace is supported, with strict group disjointness.
"""
from __future__ import annotations
import json
import math
from datetime import datetime, timezone
from pathlib import Path

from research.evaluation.grouping import independent_groups
from research.features.extraction import extract_features, read_schema, validate_frozen_policy
from research.evaluation.protocol import eligibility_counts, proposed_labeled_acceptance
from research.features.scoring import score_frozen_rows
from research.training.gates import ScientificGateError, load_json, sha256, load_reviewed_development


def require(ok, message):
    if not ok: raise ScientificGateError(message)


def metrics_labeled(labels, scores, threshold, groups):
    require(len(labels)==len(scores)==len(groups) and math.isfinite(threshold),'Invalid labeled evaluation lengths')
    require(set(labels)=={'NORMAL','EVIL_TWIN'} and all(math.isfinite(x) for x in scores),'Both classes with finite eligible scores required')
    tp=sum(y=='EVIL_TWIN' and s>threshold for y,s in zip(labels,scores))
    tn=sum(y=='NORMAL' and s<=threshold for y,s in zip(labels,scores))
    fp=sum(y=='NORMAL' and s>threshold for y,s in zip(labels,scores))
    fn=sum(y=='EVIL_TWIN' and s<=threshold for y,s in zip(labels,scores))
    from sklearn.metrics import roc_auc_score
    auc=float(roc_auc_score([y=='EVIL_TWIN' for y in labels],scores))
    ratio=lambda a,b:a/b if b else None
    return {'tp':tp,'tn':tn,'fp':fp,'fn':fn,'accuracy':ratio(tp+tn,len(labels)),
            'precision':ratio(tp,tp+fp),'recall':ratio(tp,tp+fn),'f1':ratio(2*tp,2*tp+fp+fn),
            'roc_auc_eligible':auc,
            'normal_false_alert_rate':ratio(fp,fp+tn),'group_count':len(set(groups)),
            'groups_by_class':{y:len({g for label,g in zip(labels,groups) if label==y}) for y in sorted(set(labels))},
            'decision_rule':'score > frozen threshold', 'scope':'eligible observations only; correlated observations are not independent trials'}


from research.training.holdout import guarded, consume, trusted_artifact


@guarded("labeled")
def evaluate_labeled(*, records: Path, quality: Path, manifest: Path, approval: Path, split_dir: Path,
                     release_dir: Path, labeled_records: Path, labeled_quality: Path, review_path: Path,
                     output: Path, trust_local_joblib: bool) -> dict:
    require(trust_local_joblib,'Explicit acknowledgement of locally authored joblib trust required')
    require(not output.exists(),'Evaluation output already exists')
    frozen=release_dir/'model_manifest.json'; m=load_json(frozen); provenance=load_json(release_dir/'scientific_provenance.json')
    profile=provenance['feature_profile']; reviewed=load_reviewed_development(records,quality,manifest,approval,split_dir,profile)
    for field,expected in {'approval_sha256':reviewed.approval_sha256,'records_sha256':reviewed.records_sha256,
                           'development_split_sha256':reviewed.split_sha256,'sealed_test_assignment_sha256':reviewed.sealed_sha256,
                           'feature_schema_sha256':sha256(release_dir/'feature_schema.json')}.items():
        require(provenance.get(field)==expected,'Frozen provenance mismatch: '+field)
    require(m['split_plan_sha256']==reviewed.split_sha256,'Frozen split mismatch')
    for name,field in [('model.joblib','model_sha256'),('scaler.joblib','scaler_sha256')]:
        require(sha256(release_dir/name)==m[field],'Frozen artifact mismatch')
    require(sha256(release_dir/'feature_schema.json')==sha256(Path(__file__).resolve().parents[1]/'features/feature_schema.json'),'Feature schema mismatch')
    try:
        names=validate_frozen_policy(m,provenance,read_schema())
    except ValueError as exc:
        raise ScientificGateError(str(exc)) from exc
    require(provenance.get('verified_frequency_band')==reviewed.approval['verified_frequency_band'], 'Frozen frequency-band approval differs')
    require(profile!='contextual_v1','Single AP exports cannot support contextual profile')
    q=load_json(labeled_quality); review=load_json(review_path); normal_q=reviewed.quality
    require(q.get('dataset_purpose') == 'CONTROLLED_LAB', 'Labeled evaluation requires controlled laboratory data, not a normal campaign')
    require(q.get('dataset_id')==normal_q.get('dataset_id')=='etd_local_scientific_sessions_v1','Comparable local collection namespace required')
    require(q.get('key_namespace') and q['key_namespace']==normal_q.get('key_namespace'),'Different pseudonym namespaces; cannot check leakage')
    require(q.get('records_sha256')==sha256(labeled_records),'Labeled dataset checksum mismatch')
    expected={'status':'INDEPENDENTLY_REVIEWED_AUTHORIZED_LAB_LABELS','release_manifest_sha256':sha256(frozen),
              'records_sha256':sha256(labeled_records),'quality_sha256':sha256(labeled_quality)}
    require(all(review.get(k)==v for k,v in expected.items()),'Independent lab review missing or mismatched')
    require(isinstance(review.get('reviewer'),str) and len(review['reviewer'].strip())>=3 and
            isinstance(review.get('notes'),str) and len(review['notes'].strip())>=60 and review.get('authorized_lab') is True and
            review.get('independent_physical_group_review') is True and isinstance(review.get('evidence_urls'),list) and bool(review['evidence_urls']) and
            all(isinstance(u,str) and u.startswith('https://') for u in review['evidence_urls']), 'Independent authorization, ground truth and group evidence required')
    dt=datetime.fromisoformat(review['reviewed_at_utc'].replace('Z','+00:00')); require(dt.tzinfo is not None,'Review timestamp must contain timezone')
    # Compare only identifiers, never normal test radio features or scores.
    fields=('environment_digest','session_digest','ap_digest','record_digest'); occupied={f:set() for f in (*fields, 'bssid_digest')}
    with records.open(encoding='utf-8') as stream:
        for line in stream:
            r=json.loads(line)
            for f in fields: occupied[f].add(r[f])
            if r.get("bssid_digest") is not None: occupied["bssid_digest"].add(r["bssid_digest"])
    with labeled_records.open(encoding='utf-8') as stream:
        lab=[json.loads(line) for line in stream]
    require(0<len(lab)<=300000 and q.get('counts',{}).get('valid')==len(lab),'Invalid labeled row count')
    ids=set(); labels=review.get('labels')
    require(isinstance(labels,dict),'Explicit record-by-record labels required')
    for r in lab:
        require(r['dataset_id']==q['dataset_id'] and r['record_digest'] not in ids and r['training_approved'] is False,'Duplicate or incompatible lab record')
        require(all(isinstance(r.get(f),str) and r[f] for f in fields),'Invalid labeled grouping key')
        require(all(r[f] not in occupied[f] for f in fields),'Labeled test overlaps normal dataset groups')
        bssid=r.get('bssid_digest')
        require(bssid is None or (isinstance(bssid,str) and bssid and bssid not in occupied['bssid_digest']), 'Labeled test overlaps normal BSSID or has invalid BSSID')
        ids.add(r['record_digest'])
    require(set(labels)==ids and set(labels.values())=={'NORMAL','EVIL_TWIN'},'Every record must have a verified binary label, with both classes present')
    # Consume before feature extraction or model scoring, not after seeing coverage.
    lock=labeled_records.parent/('LABELED_TEST_ACCESS_'+sha256(labeled_records)+'.json')
    if lock.exists():
        raise FileExistsError('Labeled source already accessed')
    consume(records, split_dir, sha256(frozen), 'labeled', sha256(review_path))
    with lock.open('x',encoding='utf-8') as receipt:
        json.dump({'release_manifest_sha256':sha256(frozen),'review_sha256':sha256(review_path)},receipt)
    rows=extract_features(lab,profile,atomic_scan_verified=False); eligible=[r for r in rows if r.eligibility=='ELIGIBLE']
    require(set(labels[r.record_digest] for r in eligible)=={'NORMAL','EVIL_TWIN'},'Both classes must have eligible observations')
    import numpy as np
    matrix=np.asarray([[r.values[n] for n in names] for r in eligible],dtype=float)
    require(np.isfinite(matrix).all(),'Non-finite features')
    model=trusted_artifact(release_dir/'model.joblib',m['model_sha256']); scaler=trusted_artifact(release_dir/'scaler.joblib',m['scaler_sha256'])
    scores=score_frozen_rows(model,scaler,matrix)
    groups=independent_groups(lab)
    result={'status':'EVALUATED_ONCE_WITH_INDEPENDENT_LAB_REVIEW','scope':'AUTHORIZED_LABELED_HELD_OUT_LAB_ONLY',
            'release_manifest_sha256':sha256(frozen),'review_sha256':sha256(review_path),'records_sha256':sha256(labeled_records),
            'evaluated_at_utc':datetime.now(timezone.utc).isoformat(),'frozen_threshold':m['threshold'],'no_model_or_threshold_refit':True,
            'total':len(lab),'eligible':len(eligible),'coverage':len(eligible)/len(lab),
            'class_totals':{y:sum(x==y for x in labels.values()) for y in ('NORMAL','EVIL_TWIN')},
            'class_eligible':{y:sum(labels[r.record_digest]==y for r in eligible) for y in ('NORMAL','EVIL_TWIN')},
            'metrics':metrics_labeled([labels[r.record_digest] for r in eligible],scores.tolist(),float(m['threshold']),[groups[r.record_digest] for r in eligible]),
            'limitations':['Labels and physical independence depend on external review','No claim of general deployment accuracy','No threshold retuning after evaluation']}
    result['eligibility_policy']=provenance['eligibility_policy']
    result['eligibility_counts']=eligibility_counts(rows)
    result['proposed_acceptance']=proposed_labeled_acceptance(result)
    output.parent.mkdir(parents=True,exist_ok=True)
    with output.open('x',encoding='utf-8') as out: json.dump(result,out,indent=2,allow_nan=False)
    return result
