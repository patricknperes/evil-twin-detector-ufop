#!/usr/bin/env python3
"""Calibrate an additional attention band on the exact prior development validation fold only.
No fitting, no sealed-test feature extraction, no R14 inputs, no model mutation.
"""
from __future__ import annotations
import argparse, hashlib, json, math, os, re, sys, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
PINS={'records':'dc485a24c3b1d53698b00db0207a99fef495ce85e0a63d1111262a0711fc748b','draft':'aaf6b831e28dc8d9800f275ecfc7af54ee6686881b8a8b3bc68d9e70948124ac','old_test':'505d8be3775e4730d0ca655406ab7780e26052022eadf450dc180e26a55d978f','new_test':'daf4ccc2afd0d5d9427e5704da0febd4cd7ae4a38aa29901880b7aff9ca8df9f'}
MODEL='01e14eeac393f0917e790fb6b8e407890caa802f2ebc58beabbed6b9da0c353e'
ORIGINAL=3.4316514739359705
POLICY='apps/desktop/renderer/src/shared/utils/r15Policy.ts'
REPORT='config/r15_calibration.json'
SOURCE_PINS={'services/local-api/app/etd_local_api/experimental_candidate.py':'4dac93775a74d38bde5906b8e8d9189fffb5ba06666a71ecf5d3990f2e14ed9d','services/local-api/app/etd_local_api/experimental_inference.py':'e8f8d59c5da8e5fd10eee798a4b6ad9cdf9dec9e56947894c5dd89fe4ad883f5','research/features/extraction.py':'7cc371c3d320fde1d631e1b3aee79777600f6959dc9d1bf89709df6b2fb6adaf','research/features/scoring.py':'314469928ccb6e563b509ef500125679910699a7b70db7ceb998a21706ddfc16','research/features/feature_schema.json':'08df9e699efe1d2412ef175bca728bb3069c4c59a368124ab9d01f47c7857a09'}

def sha(b):return hashlib.sha256(b).hexdigest()
def check(condition,message):
    if not condition:raise ValueError(message)
def linked(p):return p.is_symlink() or getattr(p,'is_junction',lambda:False)()
def locate(roots):
    found={}; byhash={v:k for k,v in PINS.items()}
    for root in roots:
        if not root.is_dir():continue
        for folder,dirs,files in os.walk(root,followlinks=False):
            dirs[:]=[d for d in dirs if d not in {'node_modules','.venv','.git','release-staging','release-out','__pycache__','dist','dist-renderer','dist-electron'} and not linked(Path(folder)/d)]
            for name in files:
                low=name.lower()
                # Only expected record files and small JSON documents; no databases or packet payloads.
                if low!='records.jsonl' and not low.endswith('.json'):continue
                p=Path(folder)/name
                if linked(p):continue
                try:
                    if p.stat().st_size>8*1024*1024:continue
                    h=sha(p.read_bytes())
                except OSError:continue
                if h in byhash:found.setdefault(byhash[h],p)
                if set(found)==set(PINS):return found
    return found

def load_validation(paths):
    check(set(paths)==set(PINS),'Missing pinned R10 artifacts: '+', '.join(sorted(set(PINS)-set(paths))))
    raw={k:paths[k].read_bytes() for k in PINS}
    for k,v in raw.items():check(sha(v)==PINS[k],'R10 artifact mismatch: '+k)
    def ids(v):
        check(isinstance(v,list) and bool(v) and all(isinstance(x,str) and re.fullmatch(r'[0-9a-f]{64}',x,re.I) for x in v),'Invalid IDs')
        check(len(v)==len(set(v)),'Duplicate IDs');return set(v)
    def sealed(b):
        j=json.loads(b);check(j.get('sealed') is True,'Protected manifest not sealed');return ids(j['record_digests'])
    quarantine=sealed(raw['old_test'])|sealed(raw['new_test'])
    check(len(quarantine)==127,'Protected union mismatch')
    draft=json.loads(raw['draft'])
    check(draft['records_sha256']==PINS['records'] and draft['old_test_sha256']==PINS['old_test'] and draft['new_test_sha256']==PINS['new_test'] and draft['protected_union']==127,'Draft binding mismatch')
    chosen=next(p for p in draft['protocols'] if p['protocol']=='A_ENV_SESSION_AP_BSSID')
    check(chosen['status']=='DRAFT_NOT_APPROVED' and set(chosen['assignments'])=={'reference','train','validation'},'Development scope mismatch')
    sets={k:ids(v) for k,v in chosen['assignments'].items()}; seen=set(quarantine)
    for key,s in sets.items():
        check(not seen&s,'Protected or duplicate assignment');seen.update(s)
    all_ids=set();val=[]
    for line in raw['records'].splitlines():
        row=json.loads(line); rid=row['record_digest']
        check(rid not in all_ids and rid in seen,'Record coverage mismatch');all_ids.add(rid)
        if rid not in sets['validation']:continue  # never extract/score any other fold
        check(row['training_approved'] is False and row['normality_label']=='unverified','Unexpected validation governance')
        if row['quality_flags']==[]:val.append(row)
    check(all_ids==seen and len(all_ids)==566,'Record membership mismatch')
    return val

def quantile_higher(values,q):
    v=sorted(values);check(bool(v) and all(math.isfinite(x) for x in v),'Nonfinite or empty scores');return v[math.ceil(q*(len(v)-1))]

def select(scores):
    check(len(scores)==72,'Expected 72 eligible R10 validation observations')
    p95=quantile_higher(scores,.95)
    check(math.isclose(p95,ORIGINAL,rel_tol=0,abs_tol=1e-10),'Original calibration did not reproduce')
    p90=quantile_higher(scores,.90)
    check(sum(s>p90 for s in scores)/len(scores)<=.10,'Attention alert budget exceeded')
    return p90 if p90<ORIGINAL-1e-10 else None

def calibrate(project,model,roots):
    for n,h in SOURCE_PINS.items():check(sha((project/n).read_bytes().replace(b'\r\n',b'\n'))==h,'Source mismatch: '+n)
    sys.path[:0]=[str(project/'scripts'),str(project/'services/local-api/app'),str(project/'packages/contracts/python'),str(project)]
    check(sha((model/'inventory.json').read_bytes())==MODEL,'Frozen model inventory mismatch')
    from etd_local_api.experimental_candidate import load_candidate
    frozen=load_candidate(model.resolve());check(frozen.version=='0.2.0-candidate' and frozen.thresholds=={'one_class_svm':ORIGINAL},'Wrong frozen candidate')
    paths=locate(roots)
    if set(paths)!=set(PINS):
        return {'status':'R15_CALIBRATION_BLOCKED_MISSING_PINNED_INPUTS','missing':sorted(set(PINS)-set(paths)),'attention_threshold':None,'model_inventory_sha256':MODEL,'scientific_approved':False,'sealed_test_scored':False}
    val=load_validation(paths)
    from research.features.extraction import extract_features
    from research.features.scoring import score_frozen_row
    features=('rssi_dbm','channel','frequency_mhz')
    rows=[r for r in extract_features(val,'radio_frequency_v1') if r.eligibility=='ELIGIBLE']
    scores=[score_frozen_row(frozen.estimators['one_class_svm'],frozen.scaler,[r.values[f] for f in features]) for r in rows]
    t=select(scores);n=len(scores)
    original_count=sum(s>ORIGINAL for s in scores)
    expected=json.loads((model/'metrics.json').read_bytes())
    check(original_count==expected['validation_alerts'],'Original alert count mismatch')
    return {'status':'R15_CALIBRATED_EXPLORATORY' if t is not None else 'R15_CALIBRATION_NO_DISTINCT_BAND','scope':'R10_DECLARED_NORMAL_VALIDATION_P90','n':n,'attention_threshold':t,'original_threshold':ORIGINAL,'original_alerts':original_count,'attention_or_original_alerts':sum(s>t for s in scores) if t is not None else original_count,'target_max_validation_alert_rate':.10,'quantile_method':'P90 higher; strict >','pinned_inputs':PINS,'model_inventory_sha256':MODEL,'protected_union':127,'scientific_approved':False,'production_approved':False,'sealed_test_scored':False,'training_changed':False,'note':'Development validation reused, normality operator-declared; no independent performance estimate.'}

def render_policy(report):
    t=report.get('attention_threshold');enabled=report['status']=='R15_CALIBRATED_EXPLORATORY' and isinstance(t,(float,int)) and not isinstance(t,bool) and math.isfinite(t) and t<ORIGINAL
    obj={'model':'0.2.0-candidate','originalThreshold':ORIGINAL,'attentionThreshold':t if enabled else None,'scope':'R10_DECLARED_NORMAL_VALIDATION_P90' if enabled else 'NOT_CALIBRATED'}
    return ('// Generated by scripts/calibrate_r15.py; original model is unchanged.\nexport type AttentionPolicy = {model: \'0.2.0-candidate\'; originalThreshold: number; attentionThreshold: number|null; scope: string};\nexport const R15_POLICY: AttentionPolicy = '+json.dumps(obj,allow_nan=False)+';\n').encode()

def write_atomic(p,b):
    fd,temp=tempfile.mkstemp(dir=p.parent,prefix='.r15-')
    try:
        with os.fdopen(fd,'wb') as f:f.write(b)
        os.replace(temp,p)
    finally:
        if os.path.exists(temp):os.unlink(temp)

def verify(project):
    report=json.loads((project/REPORT).read_text(encoding='utf-8'))
    check(report.get('scientific_approved') is False and report.get('production_approved') is False and report.get('sealed_test_scored') is False and report.get('training_changed') is False,'Invalid calibration governance')
    data=render_policy(report)
    check(sha(data)==report['policy_sha256_lf'] and (project/POLICY).read_bytes().replace(b'\r\n',b'\n')==data,'Calibration policy does not match report')
    if report['status']=='R15_CALIBRATED_EXPLORATORY':
        check(report['model_inventory_sha256']==MODEL and report['pinned_inputs']==PINS and report['n']==72 and report['protected_union']==127 and report['original_threshold']==ORIGINAL and report['scope']=='R10_DECLARED_NORMAL_VALIDATION_P90','Invalid calibrated report')
        check(0<=report['original_alerts']<=report['attention_or_original_alerts']<=7,'Invalid alert counts')
    return report

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--model',type=Path);p.add_argument('--search-root',type=Path,action='append',default=[]);p.add_argument('--report',type=Path);p.add_argument('--verify',action='store_true');a=p.parse_args()
    if a.verify:
        print(json.dumps(verify(ROOT),indent=2));return
    if not a.model or not a.report:p.error('--model and --report are required for calibration')
    roots=[a.model.resolve().parent,ROOT.parent,Path.home()/'Downloads',*a.search_root]
    report=calibrate(ROOT,a.model.resolve(),roots)
    # Missing inputs are reported explicitly and leave the extra band disabled.
    policy=ROOT/POLICY;check(policy.is_file() and not linked(policy),'Apply R15 before calibration')
    data=render_policy(report);report['policy_sha256_lf']=sha(data)
    report.update(training_changed=False,scientific_approved=False,production_approved=False,sealed_test_scored=False)
    config=ROOT/REPORT;check(config.is_file() and not linked(config),'Missing R15 calibration configuration')
    previous_policy=policy.read_bytes();previous_config=config.read_bytes()
    # Write a new private report without overwriting prior evidence.
    report_bytes=(json.dumps(report,indent=2,allow_nan=False)+'\n').encode()
    with a.report.open('xb') as f:f.write(report_bytes)
    try:
        write_atomic(policy,data);write_atomic(config,report_bytes);verify(ROOT)
    except BaseException:
        write_atomic(policy,previous_policy);write_atomic(config,previous_config);raise
    print(json.dumps(report,indent=2,allow_nan=False))
if __name__=='__main__':main()
