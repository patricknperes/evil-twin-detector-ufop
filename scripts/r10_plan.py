#!/usr/bin/env python3
"""R10.02/03: plan development assignments; never approve or train a model."""
from __future__ import annotations
import argparse
import hashlib
import itertools
import json
import sys
from collections import defaultdict
from pathlib import Path
from r10_preflight import audit, read_pinned, sealed, require, KEYS, fold_hash

DEV = ('reference', 'train', 'validation')
TARGET = (20, 60, 20)

def components(rows, mapping, strict):
    parent = list(range(len(rows)))
    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    seen = {}
    for i, row in enumerate(rows):
        keys = [(k, row[k]) for k in KEYS if row.get(k) is not None]
        if strict:
            keys.append(('physical', mapping[row['environment_digest']]))
        for k in keys:
            j = seen.setdefault(k, i)
            a, b = find(i), find(j)
            parent[max(a,b)] = min(a,b)
    groups = defaultdict(list)
    for i, row in enumerate(rows):
        groups[find(i)].append(row)
    return sorted(groups.values(), key=lambda g: min(r['record_digest'] for r in g))

def draft(rows, mapping, protected, strict):
    groups = components(rows, mapping, strict)
    locked, free = [], []
    for group in groups:
        (locked if any(r['record_digest'] in protected for r in group) else free).append(group)
    counts = [sum(not r['quality_flags'] for r in g) for g in free]
    total = sum(counts)
    summary = {'protocol': 'B_PHYSICAL_GROUP' if strict else 'A_ENV_SESSION_AP_BSSID',
               'status': 'BLOCKED_INSUFFICIENT_COMPONENTS', 'training_allowed': False,
               'reserved_records': sum(len(g) for g in locked),
               'reserved_candidates': sum(not r['quality_flags'] for g in locked for r in g),
               'available_records': sum(len(g) for g in free), 'available_candidates': total,
               'available_components': len(free),
               'reserved_physical_groups': sorted({mapping[r['environment_digest']] for g in locked for r in g}),
               'assignments': {}}
    if sum(n>0 for n in counts)<3:
        return summary
    # Exact count-only optimization; refuse combinatorial blow-up rather than relax constraints.
    if len(free)>12:
        summary['status']='BLOCKED_PLANNER_COMPONENT_LIMIT'
        return summary
    best = None
    for dest in itertools.product(range(3), repeat=len(free)):
        n = [0,0,0]
        for j, k in enumerate(dest): n[k] += counts[j]
        if not all(n): continue
        cost = sum((100*v-target*total)**2 for v,target in zip(n,TARGET))
        # Deterministic tie-break: favor training count, then canonical component assignment.
        key = (cost, -n[1], dest)
        if best is None or key < best: best = key
    if best is None: return summary
    folds = {k:[] for k in DEV}
    for g, dest in zip(free,best[2]): folds[DEV[dest]].extend(g)
    summary['status']='DRAFT_NOT_APPROVED'
    summary['assignments']={k:sorted(r['record_digest'] for r in v) for k,v in folds.items()}
    summary['folds']={k:{'records':len(v),'without_quality_flags':sum(not r['quality_flags'] for r in v),
                        'physical_groups':sorted({mapping[r['environment_digest']] for r in v}),
                        'sha256':fold_hash(summary['assignments'][k])} for k,v in folds.items()}
    assigned = [rid for ids in summary['assignments'].values() for rid in ids]
    require(len(assigned)==len(set(assigned)) and not (set(assigned)&protected), 'Protected overlap in draft')
    require(len(assigned)+summary['reserved_records']==len(rows), 'Draft coverage mismatch')
    return summary

def plan(dataset, old_test, config):
    diagnosis = audit(dataset,old_test,config)
    raw = read_pinned(dataset/'records.jsonl',config['records_sha256'])
    old = sealed(read_pinned(old_test,config['old_test_sha256']))
    new = sealed(read_pinned(dataset/'splits/test_normal_SEALED.json',config['new_test_sha256']))
    rows = []
    for line in raw.splitlines():
        row=json.loads(line)
        # Retain only grouping metadata and flags; no feature values are used.
        rows.append({k:row[k] for k in ('record_digest','quality_flags',*KEYS) if k in row})
    return {'status':'DRAFT_ONLY_NOT_APPROVED','training_allowed':False,
            'records_sha256':config['records_sha256'],'old_test_sha256':config['old_test_sha256'],
            'new_test_sha256':config['new_test_sha256'],
            'group_map_sha256':hashlib.sha256(json.dumps(config['environment_groups'],sort_keys=True).encode()).hexdigest(),
            'protected_union':diagnosis['protected_union'], 'development_target_percent':dict(zip(DEV,TARGET)),
            'protocols': [draft(rows,config['environment_groups'],old|new,strict) for strict in (False,True)],
            'limitations':['Operator-declared physical groups require independent review.',
                           'Quality flags are not proof of normality or eligibility.',
                           'Reserved components are quarantined, not a newly certified independent test.',
                           'R09 gates remain unchanged; this draft is not a training input.']}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--dataset',required=True,type=Path); p.add_argument('--old-test',required=True,type=Path)
    p.add_argument('--config',required=True,type=Path); p.add_argument('--output',required=True,type=Path)
    a=p.parse_args()
    try:
        out=a.output.resolve(); root=a.dataset.resolve()
        require(root not in out.parents and out!=root,'Output must be outside original dataset')
        require(a.old_test.resolve().parent not in out.parents,'Output must be outside original holdout folder')
        result=plan(root,a.old_test,json.loads(a.config.read_bytes()))
        with out.open('x',encoding='utf-8') as f: json.dump(result,f,indent=2); f.write('\n')
        public={**result,'protocols':[{k:v for k,v in r.items() if k!='assignments'} for r in result['protocols']]}
        print(json.dumps(public,indent=2)); print('Draft saved:',out)
    except (ValueError,KeyError,TypeError,OSError) as e:
        print('BLOQUEADO:',e,file=sys.stderr); return 2
    return 0

if __name__=='__main__': raise SystemExit(main())
