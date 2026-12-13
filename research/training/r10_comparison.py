"""Development-only comparison core. The caller must validate approval and folds.
No release/publication and no holdout scoring. The public CLI supplies governance.
"""
from __future__ import annotations

from dataclasses import asdict
from time import perf_counter
import numpy as np
from sklearn.preprocessing import StandardScaler
from research.training.augmentation import augment_training, FEATURES
from research.training.experiments import _model, _score
from research.training.gates import ScientificGateError
from research.features.extraction import extract_features
from research.evaluation.grouping import independent_groups
from research.evaluation.metrics import normal_metrics


def compare(folds: dict, *, quarantined: set[str], seed: int = 42,
            experimental_sessions: dict[str, str] | None = None) -> dict:
    """Private comparison core; requires reviewed or separately governed exploratory inputs."""
    if set(folds) != {'reference','train','validation'} or not quarantined:
        raise ScientificGateError('Incomplete development or quarantine')
    members = {k:{r['record_digest'] for r in v} for k,v in folds.items()}
    seen = set(quarantined)
    for k,v in members.items():
        if not v or len(v)!=len(folds[k]) or seen & v:
            raise ScientificGateError('Duplicate, empty or protected development fold')
        seen.update(v)
    if experimental_sessions is not None:
        if set(experimental_sessions) != members['train']:
            raise ScientificGateError('Experimental session mapping must cover exactly the training IDs')
    def eligible(k):
        clean = [r for r in folds[k] if r.get('quality_flags') == []]
        rows = [r for r in extract_features(clean,'radio_frequency_v1') if r.eligibility=='ELIGIBLE']
        return rows, np.asarray([[r.values[f] for f in FEATURES] for r in rows],dtype=float).reshape(-1,len(FEATURES))
    reference, ref = eligible('reference'); train, real = eligible('train'); validation, val = eligible('validation')
    if len(ref)<5 or len(real)<30 or len(val)<20:
        raise ScientificGateError('Need >=5 reference, >=30 real train, >=20 real validation observations')
    if len(real)>6250 or not all(np.isfinite(x).all() for x in (ref,real,val)):
        raise ScientificGateError('Feature matrix exceeds cap or is nonfinite')
    constant = np.var(real,axis=0)<=1e-12
    if int(constant.sum())>1:
        raise ScientificGateError('More than one train-constant feature')
    ix=np.flatnonzero(~constant); names=[FEATURES[i] for i in ix]
    # Identical scaler across conditions: fit on REAL training only.
    scaler=StandardScaler().fit(real[:,ix]); xval=scaler.transform(val[:,ix])
    groups=independent_groups(folds['validation'])
    val_groups=[groups[r.record_digest] for r in validation]
    results=[]; provenance=[]; excluded=quarantined|members['reference']|members['validation']
    for multiplier in (1,2,3,4):
        augmented=augment_training(folds['train'],train_ids=members['train'],excluded_ids=excluded,multiplier=multiplier,seed=seed,experimental_sessions=experimental_sessions)
        if augmented.report['eligible_real'] != len(real):
            raise ScientificGateError('Real feature eligibility mismatch')
        baseline={r.record_digest:tuple(r.values[f] for f in FEATURES) for r in train}
        if {r.source_record_digest:r.values for r in augmented.rows if r.origin=='REAL'}!=baseline:
            raise ScientificGateError('Real training vectors changed')
        provenance.append({'multiplier':multiplier,'report':augmented.report,
                           'synthetic_features':[asdict(r) for r in augmented.rows if r.origin=='SYNTHETIC']})
        x=scaler.transform(np.asarray([r.values for r in augmented.rows],dtype=float)[:,ix])
        for algorithm in ('OneClassSVM','IsolationForest'):
            t=perf_counter(); model=_model(algorithm).fit(x); fit_seconds=perf_counter()-t
            t=perf_counter(); scores=_score(model,xval); inference_seconds=perf_counter()-t
            train_scores=_score(model,x)
            if not np.isfinite(scores).all() or not np.isfinite(train_scores).all():
                raise ScientificGateError('Nonfinite score')
            threshold=float(np.quantile(scores,.95,method='higher'))
            results.append({'algorithm':algorithm,'multiplier':multiplier,'features':names,
                'real_training':len(real),'synthetic_training':augmented.report['synthetic_count'],
                'effective_multiplier':augmented.report['effective_multiplier'],
                'threshold':threshold,'ties_at_threshold':int(np.sum(scores==threshold)),
                'informative_train_scores':bool(np.std(train_scores)>1e-12),
                'fit_seconds':fit_seconds,'validation_inference_seconds':inference_seconds,
                'calibration_metrics':normal_metrics(scores.tolist(),threshold,len(folds['validation']),val_groups)})
    return {'scope':'DEVELOPMENT_NORMAL_ONLY_CALIBRATION_NOT_INDEPENDENT_TEST',
            'real_counts':{'reference':len(ref),'train':len(real),'validation':len(val)},
            'features':names,'scaler_fit_scope':'REAL_TRAIN_ONLY_FIXED_ACROSS_CONDITIONS',
            'scaler_mean':scaler.mean_.tolist(),'scaler_scale':scaler.scale_.tolist(),
            'seed':seed,'threshold_rule':'P95 higher; score > threshold',
            'primary_algorithm':'OneClassSVM','selected_candidate':None,'release_allowed':False,
            'test_scored':False,'experiments':results,'augmentation_provenance':provenance,
            'limitations':['Calibration metrics on same validation set used to choose threshold; not independent false-positive estimate.',
                           'Normal-only calibration cannot establish attack detection or select the best detector.',
                           'Synthetic features are not independent observations. No deployable artifacts produced.']}
