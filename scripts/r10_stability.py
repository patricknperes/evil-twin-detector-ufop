#!/usr/bin/env python3
"""R10.11: grouped development-only stability; preserve both test seals."""
import argparse, json, sys, platform
from datetime import datetime, timezone
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from r10_explore import inputs, PINS, PROTOCOL, GROUP_MAP_HASH, session_mapping
from r10_preflight import read_pinned, require
from research.training.gates import sha256, load_json
from research.training.holdout import guarded

COMPARISON_SHA256='a85db6bef9bbb74cfb0a68c10dcb55b2c1d6ab176f416966312e833306f7aa30'

@guarded('train')
def run_new(records, split_dir, *, dataset, old_records, old_test, config, draft, declaration, comparison, output):
    prior=json.loads(read_pinned(comparison,COMPARISON_SHA256))
    require(prior['input_sha256']==PINS and prior['test_scored'] is False and prior['release_allowed'] is False and len(prior['experiments'])==8,'Prior R10 comparison mismatch')
    folds, quarantine, _=inputs(dataset,old_test,old_records,config,draft,declaration)
    ownership={r['record_digest']:k for k,v in folds.items() for r in v}
    ownership.update(dict.fromkeys(quarantine,'quarantine'))
    quality=json.loads(read_pinned(dataset/'quality.json',PINS['quality']))
    mapping=session_mapping(quality,set(ownership),ownership)
    from research.training.r10_stability import stability
    result=stability(folds,quarantine=quarantine,sessions={r:s for r,s in mapping.items() if r not in quarantine})
    import numpy, scipy, sklearn
    result.update({'status':'R10_11_EXPLORATORY_ONLY_NOT_APPROVED','protocol':PROTOCOL,'independent_review':False,
        'training_scientifically_approved':False,'input_sha256':PINS,'comparison_sha256':COMPARISON_SHA256,
        'group_map_sha256':GROUP_MAP_HASH,'created_at_utc':datetime.now(timezone.utc).isoformat(),
        'packages':{'python':platform.python_version(),'numpy':numpy.__version__,'scipy':scipy.__version__,'sklearn':sklearn.__version__}})
    with output.open('x',encoding='utf-8') as f: json.dump(result,f,indent=2,allow_nan=False); f.write('\n')
    return {k:result[k] for k in ('status','raw_development','eligible_development','quarantine_count','groups','feasible_pairs','skipped_pairs','summary','test_scored','release_allowed')} | {'output':str(output)}

@guarded('train')
def run_old(records,split_dir,**kw):
    require(sha256(records)==PINS['old_records'],'Old records hash mismatch')
    require(load_json(split_dir/'development_assignments.json').get('source_sha256')==PINS['old_records'],'Legacy split/source mismatch')
    require(kw['old_test'].resolve()==(split_dir/'test_normal_SEALED.json').resolve(),'Legacy holdout path mismatch')
    return run_new(kw['dataset']/'records.jsonl',kw['dataset']/'splits',old_records=records,**kw)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for key in ('dataset','old-records','old-test','config','draft','declaration','comparison','output'):
        p.add_argument('--'+key,type=Path,required=True)
    p.add_argument('--exploratory-only',action='store_true',required=True)
    a=p.parse_args()
    try:
        ds=a.dataset.resolve(strict=True); old=a.old_records.resolve(strict=True); out=a.output.resolve()
        require(old.name=='records.jsonl' and old.parent!=ds,'Invalid original records path')
        require(a.old_test.resolve().parent==old.parent/'splits','Invalid old test path')
        require(not out.exists() and out.parent.is_dir() and ds not in out.parents and old.parent not in out.parents,'Output must be new and outside datasets')
        result=run_old(old,old.parent/'splits',dataset=ds,old_test=a.old_test,config=a.config,draft=a.draft,declaration=a.declaration,comparison=a.comparison,output=out)
        print(json.dumps(result,indent=2)); return 0
    except (ValueError,KeyError,TypeError,OSError,StopIteration) as e:
        print('BLOQUEADO:',e,file=sys.stderr); return 2
if __name__=='__main__': raise SystemExit(main())
