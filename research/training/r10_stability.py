"""Grouped development-only stability; no release or final holdout scoring."""
from __future__ import annotations
import hashlib
from collections import defaultdict
from statistics import mean, median, pstdev
from time import perf_counter
import numpy as np
from sklearn.preprocessing import StandardScaler
from research.training.augmentation import augment_training, FEATURES
from research.training.experiments import _model, _score
from research.training.gates import ScientificGateError
from research.features.extraction import extract_features

SEEDS = (42, 123, 2026)
MULTIPLIERS = (1, 2, 3, 4)
ALGORITHMS = ('OneClassSVM', 'IsolationForest')

def require(value, message):
    if not value: raise ScientificGateError(message)

def grouped(records, sessions):
    """Connected components, joining both scan and experimental session identities."""
    ids = [r['record_digest'] for r in records]
    require(len(ids)==len(set(ids)) and set(ids)==set(sessions), 'Incomplete or duplicate development membership')
    require(all(isinstance(x,str) and x for x in sessions.values()), 'Invalid experimental session')
    parents = list(range(len(records)))
    def find(i):
        while i != parents[i]:
            parents[i] = parents[parents[i]]; i = parents[i]
        return i
    seen = {}
    for i,r in enumerate(records):
        keys = [(k,r.get(k)) for k in ('environment_digest','session_digest','ap_digest','bssid_digest')]
        keys += [('experimental_session',sessions[r['record_digest']])]
        for k,v in keys:
            if v is None and k=='bssid_digest': continue
            require(isinstance(v,str) and v, 'Missing grouping identity')
            a,b=find(i),find(seen.setdefault((k,v),i))
            parents[max(a,b)] = min(a,b)
    groups=defaultdict(list)
    for i,r in enumerate(records): groups[find(i)].append(r)
    return [sorted(g,key=lambda r:r['record_digest']) for g in sorted(groups.values(),key=lambda g:min(r['record_digest'] for r in g))]

def matrix(records):
    rows=[r for r in extract_features([r for r in records if r.get('quality_flags')==[]],'radio_frequency_v1') if r.eligibility=='ELIGIBLE']
    return np.asarray([[r.values[f] for f in FEATURES] for r in rows], dtype=float).reshape(-1,len(FEATURES))

def describe(records):
    return {'raw':len(records),'eligible':len(matrix(records)),'membership_sha256':hashlib.sha256('\n'.join(sorted(r['record_digest'] for r in records)).encode()).hexdigest()}

def stability(folds, *, quarantine, sessions):
    require(set(folds)=={'reference','train','validation'} and quarantine,'Missing development or quarantine')
    records=[r for fold in folds.values() for r in fold]
    ids={r['record_digest'] for r in records}
    require(len(ids)==len(records) and not ids & quarantine,'Protected or duplicate record')
    groups=grouped(records,sessions)
    require(3<=len(groups)<=12,'Need 3–12 connected development groups')
    # Original assignments are development only; each component must stay whole.
    ownership={r['record_digest']:name for name,rows in folds.items() for r in rows}
    require(all(len({ownership[r['record_digest']] for r in g})==1 for g in groups),'Original development group overlap')
    group_info=[{'group':f'G{i+1:02}',**describe(g),'experimental_sessions':len({sessions[r['record_digest']] for r in g})} for i,g in enumerate(groups)]
    matrices=[matrix(g) for g in groups]
    runs=[]; skipped=[]; pair_count=0
    for ei,ev in enumerate(groups):
      for ci,cal in enumerate(groups):
        if ei==ci: continue
        label={'evaluation_group':group_info[ei]['group'],'calibration_group':group_info[ci]['group']}
        train=[r for i,g in enumerate(groups) if i not in (ei,ci) for r in g]
        real=matrix(train); cx=matrices[ci]; ex=matrices[ei]
        if len(real)<30 or len(cx)<20 or len(ex)<5:
            skipped.append({**label,'reason':'MINIMUM_ELIGIBLE_COUNTS','train':len(real),'calibration':len(cx),'evaluation':len(ex)}); continue
        active=np.flatnonzero(np.var(real,axis=0)>1e-12)
        if len(active)<2:
            skipped.append({**label,'reason':'TRAIN_CONSTANT_FEATURES','train':len(real),'calibration':len(cx),'evaluation':len(ex)}); continue
        require(all(np.isfinite(x).all() for x in (real,cx,ex)),'Nonfinite features')
        scaler=StandardScaler().fit(real[:,active])
        cscaled=scaler.transform(cx[:,active]); escaled=scaler.transform(ex[:,active])
        train_ids={r['record_digest'] for r in train}
        excluded=quarantine| (ids-train_ids)
        require(not train_ids & excluded,'Group leakage')
        pair_count+=1
        for seed in SEEDS:
          for multiplier in MULTIPLIERS:
            aug=augment_training(train,train_ids=train_ids,excluded_ids=excluded,multiplier=multiplier,seed=seed,experimental_sessions={rid:sessions[rid] for rid in train_ids})
            require(aug.report['eligible_real']==len(real),'Real eligibility mismatch')
            x=scaler.transform(np.asarray([r.values for r in aug.rows],dtype=float)[:,active])
            for algo in ALGORITHMS:
                model=_model(algo)
                if algo=='IsolationForest': model.set_params(random_state=seed)
                t=perf_counter(); model.fit(x); fit_ms=(perf_counter()-t)*1000
                cs=_score(model,cscaled)
                t=perf_counter(); es=_score(model,escaled); infer_ms=(perf_counter()-t)*1000
                require(np.isfinite(cs).all() and np.isfinite(es).all(),'Nonfinite score')
                threshold=float(np.quantile(cs,.95,method='higher'))
                alarms=int(np.sum(es>threshold))
                runs.append({**label,'seed':seed,'algorithm':algo,'multiplier':multiplier,'real_train':len(real),'synthetic_train':aug.report['synthetic_count'],'features':[FEATURES[i] for i in active],
                    'calibration_eligible':len(cx),'evaluation_raw':len(ev),'evaluation_eligible':len(ex),
                    'threshold':threshold,'calibration_alerts':int(np.sum(cs>threshold)),
                    'evaluation_alerts':alarms,'evaluation_alert_rate':alarms/len(ex),
                    'fit_ms':fit_ms,'evaluation_inference_ms':infer_ms})
    require(pair_count>0,'No feasible grouped development pairs')
    summary=[]
    for algo in ALGORITHMS:
      for multiplier in MULTIPLIERS:
        rr=[r for r in runs if r['algorithm']==algo and r['multiplier']==multiplier]
        by_group=defaultdict(list); by_pair=defaultdict(list)
        for r in rr:
            by_group[r['evaluation_group']].append(r['evaluation_alert_rate'])
            by_pair[(r['evaluation_group'],r['calibration_group'])].append(r['evaluation_alert_rate'])
        per_group={g:mean(v) for g,v in by_group.items()}
        summary.append({'algorithm':algo,'multiplier':multiplier,'runs':len(rr),'evaluation_groups':len(per_group),
            'group_macro_alert_rate':mean(per_group.values()),'per_group_mean_alert_rate':per_group,
            'min_run_alert_rate':min(r['evaluation_alert_rate'] for r in rr),'max_run_alert_rate':max(r['evaluation_alert_rate'] for r in rr),
            'mean_within_pair_seed_sd':mean(pstdev(v) for v in by_pair.values()),
            'median_fit_ms':median(r['fit_ms'] for r in rr),'median_evaluation_inference_ms':median(r['evaluation_inference_ms'] for r in rr)})
    return {'scope':'GROUPED_DEVELOPMENT_ONLY_OPERATOR_DECLARED_NORMAL','test_scored':False,
        'release_allowed':False,'selected_candidate':None,'groups':group_info,
        'eligible_development':sum(len(x) for x in matrices),'raw_development':len(records),'quarantine_count':len(quarantine),
        'seeds':list(SEEDS),'multipliers':list(MULTIPLIERS),'feasible_pairs':pair_count,'skipped_pairs':skipped,
        'summary':summary,'runs':runs,'limitations':['Repeated evaluation records across calibration choices and seeds are not independent trials.',
        'Group macro averages give each evaluated connected group equal weight; no confidence interval or attack metric.',
        'All records are from development; this is not the reserved final test, nor proof of physical independence.',
        'One-class SVM baseline is deterministic; seeds affect jitter, and Isolation Forest randomness.',
        'Some partitions may be infeasible by count/constant-feature rules. No group silently dropped.',
        'No attack labels, no independent normality review, no deployable artifacts.']}
