"""Synthetic unit fixtures test workflow guards, not empirical efficacy."""
import pytest
from research.evaluation.grouping import independent_groups
from research.evaluation.labeled_test import metrics_labeled
from research.training.gates import ScientificGateError
from etd_local_api.science_promotion import verify_evidence


def test_connected_groups_not_scan_count():
    rows=[dict(dataset_id='D',record_digest=str(i),environment_digest=e,ap_digest=a,session_digest=str(i))
          for i,(e,a) in enumerate([('env1','ap1'),('env1','ap2'),('env2','ap2'),('env3','ap3')])]
    g=independent_groups(rows)
    assert g['0']==g['1']==g['2'] and g['3']!=g['0']


def test_labeled_metrics_strict_threshold_and_undefined_precision():
    m=metrics_labeled(['NORMAL','NORMAL','EVIL_TWIN','EVIL_TWIN'],[.5,.6,.7,.4],.5,['a','a','b','b'])
    assert (m['tp'],m['tn'],m['fp'],m['fn'])==(1,1,1,1)
    assert m['f1']==.5 and m['group_count']==2
    m=metrics_labeled(['NORMAL','EVIL_TWIN'],[0,0],.5,['a','b'])
    assert m['precision'] is None and m['recall']==0
    with pytest.raises(ScientificGateError):metrics_labeled(['NORMAL'],[0],.5,['a'])


def test_promotion_without_evidence_refuses(tmp_path):
    with pytest.raises(ValueError):verify_evidence(tmp_path,{},'WINDOWS')


def test_fixture_end_to_end_training_evaluation_and_reviewed_promotion(tmp_path):
    import json
    import hashlib
    import platform
    pytest.importorskip('sklearn');pytest.importorskip('jsonschema')
    from research.training.gates import sha256
    from research.datasets.pipeline.splits import plan_split,store_split
    from research.training.experiments import train_release
    from research.evaluation.sealed_test import evaluate_normal_test
    from research.evaluation.labeled_test import evaluate_labeled
    from scripts.verify_frozen_desktop_runtime import verify
    from scripts.prepare_reviewed_desktop_release import prepare
    from etd_local_api.inference import validate_release_for_promotion, ModelGateError, ModelLoader, PIN_FILE
    from evil_twin_contracts.models import Platform
    dataset='etd_local_scientific_sessions_v1';namespace='a'*64; source_hash='b'*64
    def digest(x):return hashlib.sha256(str(x).encode()).hexdigest()
    def write(path,value):path.parent.mkdir(parents=True,exist_ok=True);path.write_text(json.dumps(value,indent=2),encoding='utf-8');return path
    def make_records(path,start,groups,count):
        rows=[]
        for g in range(start,start+groups):
            for i in range(count):
                rows.append(dict(dataset_id=dataset,record_digest=digest(('r',g,i)),environment_digest=digest(('e',g)),
                    session_digest=digest(('s',g,i)),ap_digest=digest(('a',g)),observed_at_utc='2026-01-01T00:00:00Z',
                    rssi_dbm=-35.0-i-g%5,channel=[1,6,11,36,44,149][i%6],frequency_mhz=[2412,2437,2462,5180,5220,5745][i%6],
                    normality_label='unverified',training_approved=False,quality_flags=[],availability_flags={}))
        path.parent.mkdir(parents=True,exist_ok=True);path.write_text(''.join(json.dumps(r)+'\n' for r in rows),encoding='utf-8');return rows
    records=tmp_path/'normal'/'records.jsonl';make_records(records,0,10,30)
    quality=write(records.parent/'quality.json',dict(dataset_id=dataset,dataset_purpose="NORMAL_CAMPAIGN",source_sha256=source_hash,records_sha256=sha256(records),counts={'valid':300},key_namespace=namespace))
    manifest=write(records.parent/'manifest.json',dict(dataset_id=dataset,checksum_sha256=source_hash,num_valid=300,normality_evidence='INDEPENDENTLY_REVIEWED',license='SYNTHETIC TEST FIXTURE ONLY',official_url='https://fixture.invalid/',institution='Synthetic fixture',country='TEST',physical_group_independence_reviewed=True))
    approval=write(records.parent/'approval.json',dict(status='APPROVED_FOR_NORMAL_ONLY',dataset_id=dataset,records_sha256=sha256(records),quality_sha256=sha256(quality),dataset_manifest_sha256=sha256(manifest),reviewer='Synthetic fixture reviewer',reviewed_at_utc='2026-01-01T00:00:00Z',license_name='SYNTHETIC TEST FIXTURE ONLY',license_evidence_url='https://fixture.invalid/license',normality_label='normal_documented',normality_verification_method='authorized_network_operator_confirmation',normality_evidence_urls=['https://fixture.invalid/evidence'],normality_review_notes='Synthetic temporary fixture for exercising software validation, never evidence of actual Wi-Fi normality.',verified_frequency_band='mixed',atomic_scan_verified=False,rssi_units_verified=True,authorized_research_use=True))
    split=tmp_path/'splits';plan=plan_split(records,fractions=(.1,.5,.2,.2));store_split(plan,split)
    assert plan['components_by_split']=={'reference':1,'train':5,'validation':2,'test_normal':2}
    common=dict(records=records,quality=quality,manifest=manifest,approval=approval,split_dir=split)
    release=tmp_path/'frozen'
    with pytest.raises(ScientificGateError, match='P95'):
        train_release(**common,output_dir=tmp_path/'wrong-quantile',profile='radio_frequency_v1',target_normal_false_alert=.10)
    train_release(**common,output_dir=release,profile='radio_frequency_v1')
    frozen=json.loads((release/'model_manifest.json').read_text())
    assert frozen['algorithm']=='OneClassSVM'
    assert frozen['feature_schema_version']=='1.1.0/radio_frequency_v1/full'
    validation=json.loads((release/'validation_results.json').read_text())
    assert validation['selected']=='full__OneClassSVM'
    assert validation['test_normal_accessed'] is False
    assert {c['algorithm'] for c in validation['candidates'] if 'algorithm' in c}=={'OneClassSVM','IsolationForest'}
    assert validation['comparator_scope']=='VALIDATION_NORMAL_ONLY; NOT A HELDOUT COMPARISON'
    assert validation['target_normal_false_alert_rate']==.05
    frozen_hash=sha256(release/'model_manifest.json')
    with pytest.raises(ModelGateError):validate_release_for_promotion(release,frozen_hash)
    auth=write(tmp_path/'auth.json',dict(status='AUTHORIZED_SINGLE_FINAL_NORMAL_EVALUATION',release_manifest_sha256=frozen_hash,sealed_sha256=sha256(split/'test_normal_SEALED.json'),reviewer='Fixture reviewer',reason='Synthetic temporary fixture exercise for the one-use evaluation receipt.',authorized_at_utc='2026-01-01T00:00:00Z'))
    with pytest.raises(ScientificGateError, match='acknowledgement'):
        evaluate_normal_test(**common,release_dir=release,authorization=auth,output_dir=tmp_path/'untrusted')
    normal=tmp_path/'normal-result';evaluate_normal_test(**common,release_dir=release,authorization=auth,output_dir=normal,trust_local_joblib=True)
    with pytest.raises(ScientificGateError):evaluate_normal_test(**common,release_dir=release,authorization=auth,output_dir=tmp_path/'repeat',trust_local_joblib=True)
    with pytest.raises(ScientificGateError, match='new training blocked'):
        train_release(**common,output_dir=tmp_path/'refit',profile='radio_frequency_v1')
    lab=tmp_path/'lab'/'records.jsonl';rows=make_records(lab,20,4,12)
    lab_quality=write(lab.parent/'quality.json',dict(dataset_id=dataset,dataset_purpose="CONTROLLED_LAB",records_sha256=sha256(lab),counts={'valid':48},key_namespace=namespace))
    review_payload=dict(status='INDEPENDENTLY_REVIEWED_AUTHORIZED_LAB_LABELS',release_manifest_sha256=frozen_hash,records_sha256=sha256(lab),quality_sha256=sha256(lab_quality),reviewer='Fixture reviewer',notes='Synthetic fixture labels to exercise the software path only, not empirical evidence or an actual attack.',authorized_lab=True,independent_physical_group_review=True,evidence_urls=['https://fixture.invalid/lab'],reviewed_at_utc='2026-01-01T00:00:00Z',labels={r['record_digest']:('NORMAL' if i<24 else 'EVIL_TWIN') for i,r in enumerate(rows)})
    lab_review=write(tmp_path/'lab-review.json',review_payload);labeled=tmp_path/'labeled-result.json'
    evaluate_labeled(**common,release_dir=release,labeled_records=lab,labeled_quality=lab_quality,review_path=lab_review,output=labeled,trust_local_joblib=True)
    with pytest.raises(FileExistsError):evaluate_labeled(**common,release_dir=release,labeled_records=lab,labeled_quality=lab_quality,review_path=lab_review,output=tmp_path/'repeat-labeled.json',trust_local_joblib=True)
    lab_result=json.loads(labeled.read_text())
    assert lab_result['eligibility_policy']=='R05_FULL_PROFILE_SHARED'
    assert lab_result['proposed_acceptance']['scientific_approval'] is False
    assert 0 <= lab_result['metrics']['roc_auc_eligible'] <= 1
    normal_result=json.loads((normal/'normal_test_evaluation.json').read_text())
    assert normal_result['proposed_acceptance']['scientific_approval'] is False
    assert sum(normal_result['eligibility_counts'].values())==normal_result['metrics']['total_observations']
    parity=tmp_path/'parity.json';result=verify(release=release,output=parity,trust_local_joblib=True);assert result['status']=='DESKTOP_NUMERIC_PARITY_PASSED'
    target={'Linux':'LINUX','Windows':'WINDOWS'}[platform.system()]
    normal_file=normal/'normal_test_evaluation.json'
    review=write(tmp_path/'desktop-review.json',dict(status='DESKTOP_RUNTIME_AND_SCIENTIFIC_REVIEW_APPROVED',release_manifest_sha256=frozen_hash,normal_evaluation_sha256=sha256(normal_file),labeled_evaluation_sha256=sha256(labeled),desktop_parity_sha256=sha256(parity),platform=target,desktop_runtime_verified=True,scientific_acceptance=True,joblib_locally_authored=True,reviewer='Fixture reviewer',notes='Synthetic test fixture only, for exercising reviewed release preparation without claiming empirical performance.',evidence_urls=['https://fixture.invalid/review'],reviewed_at_utc='2026-01-01T00:00:00Z'))
    out=tmp_path/'reviewed';result=prepare(release=release,normal=normal_file,labeled=labeled,parity=parity,review=review,platform=target,output=out)
    assert result['activated'] is False
    assert validate_release_for_promotion(out,result['manifest_sha256'],runtime_platform=Platform(target))[0].runtime_compatibility[Platform(target)]=='SUPPORTED_VERIFIED'
    data=tmp_path/'fixture-profile';data.mkdir();write(data/PIN_FILE,dict(release_dir=str(out),manifest_sha256=result['manifest_sha256']))
    assert ModelLoader(data).state.available is True
    (out/'labeled_test_evaluation.json').write_text('{}',encoding='utf-8')
    assert ModelLoader(data).state.available is False
