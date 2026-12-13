#!/usr/bin/env python3
"""R10.13: reproduce and freeze the engineering candidate, not a release."""
from __future__ import annotations
import argparse
import json
import platform
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from r10_explore import inputs, PINS, PROTOCOL, GROUP_MAP_HASH
from r10_preflight import read_pinned, require
from research.training.gates import sha256, load_json
from research.training.holdout import guarded

CANDIDATE_SHA256 = '0840682b397cb1c003d704d4457172fa037e2059ff7c749955c3ca3502a54ab9'
COMPARISON_SHA256 = 'a85db6bef9bbb74cfb0a68c10dcb55b2c1d6ab176f416966312e833306f7aa30'
STABILITY_SHA256 = '23bdd7aac2b9761e0599ce0ab5f5125240ebe327871d17d5f16b0c54878323b2'
FEATURES = ('rssi_dbm', 'channel', 'frequency_mhz')


def pinned_inputs(candidate, comparison, stability):
    c = json.loads(read_pinned(candidate, CANDIDATE_SHA256))
    p = json.loads(read_pinned(comparison, COMPARISON_SHA256))
    s = json.loads(read_pinned(stability, STABILITY_SHA256))
    require(c['candidate_id'] == 'ETD-R10-OCSVM-1X' and c['algorithm'] == 'OneClassSVM'
            and c['hyperparameters'] == {'kernel':'rbf','gamma':'scale','nu':.05}
            and c['augmentation_multiplier'] == 1 and c['seed'] == 42
            and c['features'] == list(FEATURES), 'Candidate configuration mismatch')
    for obj in (c, p, s):
        require(obj['input_sha256'] == PINS and obj['group_map_sha256'] == GROUP_MAP_HASH
                and obj['protocol'] == PROTOCOL and obj['test_scored'] is False
                and obj['release_allowed'] is False and obj['independent_review'] is False
                and obj['training_scientifically_approved'] is False, 'Input governance mismatch')
    require(c['comparison_sha256'] == s['comparison_sha256'] == COMPARISON_SHA256
            and c['stability_sha256'] == STABILITY_SHA256, 'Evidence binding mismatch')
    require(c['grouped_summary'] == next(r for r in s['summary']
            if r['algorithm']=='OneClassSVM' and r['multiplier']==1), 'Stability summary mismatch')
    return c, p


def fit_candidate(folds, quarantine, sessions, candidate, prior):
    import numpy as np
    from sklearn.preprocessing import StandardScaler
    from research.training.augmentation import augment_training
    from research.training.experiments import _model, _score
    from research.features.extraction import extract_features
    from research.features.scoring import score_frozen_rows

    require(set(folds) == {'reference','train','validation'} and bool(quarantine), 'Invalid folds')
    members = {k:{r['record_digest'] for r in rows} for k,rows in folds.items()}
    seen = set(quarantine)
    for k, ids in members.items():
        require(len(ids)==len(folds[k]) and bool(ids) and not seen & ids, 'Protected or duplicate record')
        seen.update(ids)
    require(set(sessions)==members['train'], 'Training session mapping mismatch')

    def eligible(k):
        rows = [r for r in extract_features([r for r in folds[k] if r.get('quality_flags')==[]],
                 'radio_frequency_v1') if r.eligibility=='ELIGIBLE']
        return rows, np.asarray([[r.values[f] for f in FEATURES] for r in rows],dtype=float)
    ref, a = eligible('reference'); train, x = eligible('train'); val, v = eligible('validation')
    counts = {'reference':len(ref),'train':len(train),'validation':len(val)}
    require(counts == candidate['original_development_counts'] == prior['real_counts'], 'Eligible counts changed')
    require(len(ref)>=5 and 30<=len(train)<=6250 and len(val)>=20, 'Insufficient real observations')
    require(all(np.isfinite(t).all() for t in (a,x,v)) and (np.var(x,axis=0)>1e-12).all(),
            'Nonfinite or constant feature')
    require(prior['features']==list(FEATURES), 'Prior feature mismatch')
    scaler=StandardScaler().fit(x)
    require(np.allclose(scaler.mean_,prior['scaler_mean'],rtol=0,atol=1e-10)
            and np.allclose(scaler.scale_,prior['scaler_scale'],rtol=0,atol=1e-10), 'Scaler changed')
    eligible_train={r.record_digest:tuple(r.values[f] for f in FEATURES) for r in train}
    augmented=augment_training(folds['train'], train_ids=members['train'],
        excluded_ids=quarantine|members['reference']|members['validation'],
        multiplier=1, seed=42, experimental_sessions=sessions)
    require(augmented.report['synthetic_count']==0 and
            len(augmented.rows)==len(train) and
            {r.source_record_digest:r.values for r in augmented.rows if r.origin=='REAL'}==eligible_train,
            'Real training membership changed')
    model=_model('OneClassSVM').fit(scaler.transform(np.asarray([r.values for r in augmented.rows],dtype=float)))
    require(model.fit_status_==0, 'SVM did not converge')
    scores=_score(model,scaler.transform(v))
    require(np.isfinite(scores).all(), 'Nonfinite validation score')
    threshold=float(np.quantile(scores,.95,method='higher'))
    previous=next(r for r in prior['experiments'] if r['algorithm']=='OneClassSVM' and r['multiplier']==1)
    alerts=int(np.sum(scores>threshold)); ties=int(np.sum(scores==threshold))
    require(abs(threshold-candidate['original_calibration_threshold'])<=1e-10
            and abs(threshold-previous['threshold'])<=1e-10
            and alerts==candidate['original_calibration_alerts']==previous['calibration_metrics']['alerts_on_declared_normal']
            and ties==previous['ties_at_threshold'], 'Original calibration not reproduced')
    row_scores=score_frozen_rows(model,scaler,v)
    require(np.allclose(row_scores,scores,rtol=0,atol=1e-10)
            and np.array_equal(row_scores>threshold,scores>threshold), 'Single-row inference differs at threshold')
    return model, scaler, {'real_counts':counts,'synthetic_training':0,'threshold':threshold,
         'validation_alerts':alerts,'ties_at_threshold':ties,'validation_alert_rate':alerts/len(val),
         'single_row_parity':True,'support_vectors':int(len(model.support_vectors_))}


def write_bundle(output, model, scaler, metrics, dependencies):
    import io
    import joblib
    import numpy as np
    require(not output.exists(), 'Output already exists')
    with tempfile.TemporaryDirectory(prefix='.r10-candidate-',dir=output.parent) as tmp:
        stage=Path(tmp)/'bundle'; stage.mkdir()
        # Only locally generated trusted objects, never deserialize supplied pickles.
        for name,obj in [('one_class_svm.joblib',model),('scaler.joblib',scaler)]:
            stream=io.BytesIO(); joblib.dump(obj,stream); payload=stream.getvalue()
            restored=joblib.load(io.BytesIO(payload))
            require(type(restored) is type(obj), 'Serialization type mismatch')
            if name.startswith('one_class'):
                require(np.array_equal(restored.dual_coef_,obj.dual_coef_)
                        and np.array_equal(restored.support_vectors_,obj.support_vectors_)
                        and np.array_equal(restored.intercept_,obj.intercept_)
                        and restored._gamma==obj._gamma, 'Serialization model mismatch')
            else:
                require(np.array_equal(restored.mean_,obj.mean_) and np.array_equal(restored.scale_,obj.scale_),
                        'Serialization scaler mismatch')
            (stage/name).write_bytes(payload)
        metadata={'schema':'etd_r10_candidate_bundle_v1','version':'0.2.0-candidate',
            'candidate_id':'ETD-R10-OCSVM-1X','status':'EXPLORATORY_ONLY_NOT_APPROVED',
            'feature_profile':'radio_frequency_v1','features':list(FEATURES),
            'algorithm':'OneClassSVM','hyperparameters':{'kernel':'rbf','gamma':'scale','nu':.05},
            'scaler_fit_scope':'REAL_TRAIN_ONLY','score':'negative_decision_function',
            'threshold_rule':'P95 higher; score > threshold','protocol':PROTOCOL,
            'input_sha256':PINS,'group_map_sha256':GROUP_MAP_HASH,
            'candidate_sha256':CANDIDATE_SHA256,'comparison_sha256':COMPARISON_SHA256,
            'stability_sha256':STABILITY_SHA256,'dependencies':dependencies,
            'test_scored':False,'release_allowed':False,'training_scientifically_approved':False,
            'production_approved':False,'independent_review':False,
            'runtime_integration_allowed':False,'created_at_utc':datetime.now(timezone.utc).isoformat()}
        for name,obj in [('metadata.json',metadata),('metrics.json',metrics),
                         ('thresholds.json',{'one_class_svm':metrics['threshold']})]:
            (stage/name).write_text(json.dumps(obj,indent=2,allow_nan=False)+'\n',encoding='utf-8')
        inventory={p.name:{'bytes':p.stat().st_size,'sha256':sha256(p)} for p in sorted(stage.iterdir())}
        (stage/'inventory.json').write_text(json.dumps(inventory,indent=2)+'\n',encoding='utf-8')
        require(not output.exists(),'Output already exists')
        stage.rename(output)
    return inventory


@guarded('train')
def run_new(records,split_dir,*,dataset,old_records,old_test,config,draft,declaration,candidate,comparison,stability,output):
    c,p=pinned_inputs(candidate,comparison,stability)
    folds,quarantine,sessions=inputs(dataset,old_test,old_records,config,draft,declaration)
    require(len(quarantine)==c['quarantine_count']==127,'Quarantine changed')
    import numpy, scipy, sklearn, joblib
    packages={'python':platform.python_version(),'numpy':numpy.__version__,
              'scipy':scipy.__version__,'sklearn':sklearn.__version__}
    require(packages==p['packages'],'Use the exact R10.09 Python and dependency versions')
    model,scaler,metrics=fit_candidate(folds,quarantine,sessions,c,p)
    inventory=write_bundle(output,model,scaler,metrics,packages|{'joblib':joblib.__version__})
    return {'status':'R10_13_CANDIDATE_FROZEN_EXPLORATORY_ONLY_NOT_APPROVED',**metrics,
            'quarantine_count':len(quarantine),'test_scored':False,'release_allowed':False,
            'runtime_integration_allowed':False,'inventory':inventory,
            'inventory_sha256':sha256(output/'inventory.json'),'output':str(output)}


@guarded('train')
def run_old(records,split_dir,**kw):
    require(sha256(records)==PINS['old_records'],'Old records hash mismatch')
    require(load_json(split_dir/'development_assignments.json').get('source_sha256')==PINS['old_records'],'Legacy split/source mismatch')
    require(kw['old_test'].resolve()==(split_dir/'test_normal_SEALED.json').resolve(),'Legacy holdout path mismatch')
    return run_new(kw['dataset']/'records.jsonl',kw['dataset']/'splits',old_records=records,**kw)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for key in ('dataset','old-records','old-test','config','draft','declaration','candidate','comparison','stability','output'):
        parser.add_argument('--'+key,type=Path,required=True)
    parser.add_argument('--exploratory-only',action='store_true',required=True)
    args=parser.parse_args()
    try:
        ds=args.dataset.resolve(strict=True); old=args.old_records.resolve(strict=True); out=args.output.resolve()
        require(old.name=='records.jsonl' and old.parent!=ds,'Invalid old records')
        require(args.old_test.resolve().parent==old.parent/'splits','Invalid old test path')
        require(not out.exists() and out.parent.is_dir() and ds not in out.parents and old.parent not in out.parents,
                'Output must be new and outside datasets')
        result=run_old(old,old.parent/'splits',dataset=ds,old_test=args.old_test,config=args.config,draft=args.draft,
                       declaration=args.declaration,candidate=args.candidate,comparison=args.comparison,
                       stability=args.stability,output=out)
        print(json.dumps(result,indent=2)); return 0
    except (ValueError,KeyError,TypeError,OSError,StopIteration,RuntimeError) as exc:
        print('BLOQUEADO:',exc,file=sys.stderr); return 2

if __name__=='__main__':
    raise SystemExit(main())
