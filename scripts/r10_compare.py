#!/usr/bin/env python3
"""Run reviewed R10 development comparison; never approve, score tests or publish."""
from __future__ import annotations
import argparse, hashlib, json, sys
from datetime import datetime
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from r10_plan import plan
from r10_preflight import read_pinned, require
from research.training.gates import validate_approval, sha256, load_json
from research.training.holdout import guarded


def reviewed_inputs(dataset, old_test, config_path, draft_path, manifest, approval_path, review_path, protocol):
    records=dataset/'records.jsonl'; quality=dataset/'quality.json'
    config=load_json(config_path)
    expected=plan(dataset,old_test,config)
    require(load_json(draft_path)==expected,'Draft differs from recomputed pinned plan')
    review=load_json(review_path)
    approval,_,audit=validate_approval(records,quality,manifest,approval_path,'radio_frequency_v1')
    bindings={'status':'APPROVED_R10_DEVELOPMENT_ONLY','protocol':protocol,
              'plan_sha256':sha256(draft_path),'approval_sha256':sha256(approval_path),
              'manifest_sha256':sha256(manifest),'config_sha256':sha256(config_path),
              'reviewer':approval['reviewer']}
    require(all(review.get(k)==v for k,v in bindings.items()),'Independent R10 plan review missing or inconsistent')
    require(review.get('grouping_and_holdouts_reviewed') is True and review.get('augmentation_and_calibration_reviewed') is True,
            'Independent review of groups, holdouts and experiment required')
    timestamp=datetime.fromisoformat(review['reviewed_at_utc'].replace('Z','+00:00'))
    require(timestamp.tzinfo is not None,'Review timestamp must have timezone')
    notes=review.get('review_notes')
    require(isinstance(notes,str) and len(notes.strip())>=60,'Independent review notes required')
    chosen=next((p for p in expected['protocols'] if p['protocol']==protocol),None)
    require(chosen is not None and chosen['status']=='DRAFT_NOT_APPROVED','Protocol unavailable')
    lookup={rid:k for k,v in chosen['assignments'].items() for rid in v}
    folds={k:[] for k in chosen['assignments']}; quarantined=set()
    for line in read_pinned(records,expected['records_sha256']).splitlines():
        r=json.loads(line); rid=r['record_digest']
        if rid in lookup: folds[lookup[rid]].append(r)
        else: quarantined.add(rid)
    require(sum(map(len,folds.values()))+len(quarantined)==audit['counts']['valid'],'Coverage mismatch')
    require(len(quarantined)==chosen['reserved_records'],'Quarantine count mismatch')
    return folds,quarantined,bindings


@guarded('train')
def run_new(records, split_dir, *, dataset, old_test, config, draft, manifest, approval, review, protocol, output):
    folds,quarantined,bindings=reviewed_inputs(dataset,old_test,config,draft,manifest,approval,review,protocol)
    from research.training.r10_comparison import compare
    result=compare(folds,quarantined=quarantined)
    import numpy, sklearn, scipy, platform
    result.update({'review_bindings':bindings,'review_sha256':sha256(review),
                   'records_sha256':sha256(records),'old_test_sha256':sha256(old_test),
                   'new_test_sha256':sha256(split_dir/'test_normal_SEALED.json'),
                   'packages':{'python':platform.python_version(),'numpy':numpy.__version__,'sklearn':sklearn.__version__,'scipy':scipy.__version__}})
    with output.open('x',encoding='utf-8') as f: json.dump(result,f,indent=2,allow_nan=False); f.write('\n')
    return {'status':'DEVELOPMENT_COMPARISON_COMPLETE_NOT_PUBLISHABLE','real_counts':result['real_counts'],
            'experiments':len(result['experiments']),'output':str(output),'test_scored':False}


@guarded('train')
def run_old(records, split_dir, **kwargs):
    # Bind legacy source to its original split before using its local receipt guard.
    dev=load_json(split_dir/'development_assignments.json')
    require(dev.get('source_sha256')==sha256(records),'Original records do not match original split')
    require(kwargs['old_test'].resolve()==(split_dir/'test_normal_SEALED.json').resolve(),'Original holdout path mismatch')
    return run_new(kwargs['dataset']/'records.jsonl',kwargs['dataset']/'splits',**kwargs)


def main():
    p=argparse.ArgumentParser(description=__doc__)
    for k in ('dataset','old-test','old-records','config','draft','manifest','approval','review','output'):
        p.add_argument('--'+k,type=Path,required=True)
    p.add_argument('--protocol',choices=['A_ENV_SESSION_AP_BSSID','B_PHYSICAL_GROUP'],default='A_ENV_SESSION_AP_BSSID')
    a=p.parse_args()
    try:
        out=a.output.resolve(); dataset=a.dataset.resolve(); old=a.old_records.resolve(strict=True)
        require(not out.exists() and out.parent.is_dir(),'Output must be a new file in an existing directory')
        require(dataset not in out.parents and old.parent not in out.parents and old!=dataset/'records.jsonl','Output/source must be separate')
        require(a.old_test.resolve().parent==old.parent/'splits','Original records must be adjacent to original splits')
        # Fail before acquiring locks or loading model code if review files absent.
        for path in (a.review,a.approval,a.manifest): require(path.is_file(),'Independent review files are required; no training')
        result=run_old(old,a.old_test.resolve().parent,dataset=dataset,old_test=a.old_test,config=a.config,draft=a.draft,
                       manifest=a.manifest,approval=a.approval,review=a.review,protocol=a.protocol,output=out)
        print(json.dumps(result,indent=2)); return 0
    except (ValueError,KeyError,TypeError,OSError,StopIteration) as e:
        print('BLOQUEADO:',e,file=sys.stderr); return 2

if __name__=='__main__': raise SystemExit(main())
