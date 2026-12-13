"""Synthetic software exercise only; no empirical metrics or real training data."""
import pytest
from research.training.gates import ScientificGateError

def test_f04_jobs_end_to_end_with_synthetic_fixture(tmp_path, monkeypatch):
    import json
    import hashlib
    import platform
    pytest.importorskip('sklearn');pytest.importorskip('jsonschema')
    from research.training.gates import sha256
    from etd_local_api.laboratory import Laboratory, JobInput
    manager=Laboratory(tmp_path/"profile", True)
    dataset_id="a"*32
    (manager.root/dataset_id).mkdir()
    dataset_job=dict(id=dataset_id,operation="assemble",status="SUCCEEDED",created_at="2026-01-01",dataset_id=None,release_id=None,result={"dataset_purpose":"NORMAL_CAMPAIGN"})
    manager.jobs[dataset_id]=dataset_job;manager.save(dataset_job)
    def run(op, **kwargs):
        id=manager.start(JobInput(operation=op,confirm=True,dataset_id=dataset_id,**kwargs))["id"]
        manager.worker.join(30)
        job=manager.jobs[id]
        assert job["status"]=="SUCCEEDED",job
        return id, manager.root/id/"artifacts", job["result"]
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
    records=manager.root/dataset_id/'artifacts'/'records.jsonl';make_records(records,0,10,30)
    quality=write(records.parent/'quality.json',dict(dataset_id=dataset,dataset_purpose="NORMAL_CAMPAIGN",source_sha256=source_hash,records_sha256=sha256(records),counts={'valid':300},key_namespace=namespace))
    manifest=write(records.parent/'manifest.json',dict(dataset_id=dataset,checksum_sha256=source_hash,num_valid=300,normality_evidence='INDEPENDENTLY_REVIEWED',license='SYNTHETIC TEST FIXTURE ONLY',official_url='https://fixture.invalid/',institution='Synthetic fixture',country='TEST',physical_group_independence_reviewed=True))
    approval=write(records.parent/'approval.json',dict(status='APPROVED_FOR_NORMAL_ONLY',dataset_id=dataset,records_sha256=sha256(records),quality_sha256=sha256(quality),dataset_manifest_sha256=sha256(manifest),reviewer='Synthetic fixture reviewer',reviewed_at_utc='2026-01-01T00:00:00Z',license_name='SYNTHETIC TEST FIXTURE ONLY',license_evidence_url='https://fixture.invalid/license',normality_label='normal_documented',normality_verification_method='authorized_network_operator_confirmation',normality_evidence_urls=['https://fixture.invalid/evidence'],normality_review_notes='Synthetic temporary fixture for exercising software validation, never evidence of actual Wi-Fi normality.',verified_frequency_band='mixed',atomic_scan_verified=False,rssi_units_verified=True,authorized_research_use=True))
    split=records.parent/'splits';plan=plan_split(records,fractions=(.1,.5,.2,.2));store_split(plan,split)
    assert plan['components_by_split']=={'reference':1,'train':5,'validation':2,'test_normal':2}
    common=dict(records=records,quality=quality,manifest=manifest,approval=approval,split_dir=split)
    release_id,release,_=run('train',profile='radio_frequency_v1')
    review_dir=manager.root/release_id/'review'
    frozen_hash=sha256(release/'model_manifest.json')
    with pytest.raises(ModelGateError):validate_release_for_promotion(release,frozen_hash)
    auth=write(review_dir/'test_authorization.json',dict(status='AUTHORIZED_SINGLE_FINAL_NORMAL_EVALUATION',release_manifest_sha256=frozen_hash,sealed_sha256=sha256(split/'test_normal_SEALED.json'),reviewer='Fixture reviewer',reason='Synthetic temporary fixture exercise for the one-use evaluation receipt.',authorized_at_utc='2026-01-01T00:00:00Z'))
    _,normal,_=run('evaluate-normal',release_id=release_id)
    with pytest.raises(ScientificGateError):evaluate_normal_test(**common,release_dir=release,authorization=auth,output_dir=tmp_path/'repeat',trust_local_joblib=True)
    lab=review_dir/'labeled_records.jsonl';rows=make_records(lab,20,4,12)
    lab_quality=write(lab.parent/'labeled_quality.json',dict(dataset_id=dataset,dataset_purpose="CONTROLLED_LAB",records_sha256=sha256(lab),counts={'valid':48},key_namespace=namespace))
    review_payload=dict(status='INDEPENDENTLY_REVIEWED_AUTHORIZED_LAB_LABELS',release_manifest_sha256=frozen_hash,records_sha256=sha256(lab),quality_sha256=sha256(lab_quality),reviewer='Fixture reviewer',notes='Synthetic fixture labels to exercise the software path only, not empirical evidence or an actual attack.',authorized_lab=True,independent_physical_group_review=True,evidence_urls=['https://fixture.invalid/lab'],reviewed_at_utc='2026-01-01T00:00:00Z',labels={r['record_digest']:('NORMAL' if i<24 else 'EVIL_TWIN') for i,r in enumerate(rows)})
    lab_review=write(review_dir/'labeled_review.json',review_payload)
    _,labeled_dir,_=run('evaluate-labeled',release_id=release_id);labeled=labeled_dir/'labeled_test_evaluation.json'
    with pytest.raises(FileExistsError):evaluate_labeled(**common,release_dir=release,labeled_records=lab,labeled_quality=lab_quality,review_path=lab_review,output=tmp_path/'repeat-labeled.json',trust_local_joblib=True)
    _,parity_dir,result=run('parity',release_id=release_id);parity=parity_dir/'desktop_parity.json';assert result['status']=='DESKTOP_NUMERIC_PARITY_PASSED'
    target={'Linux':'LINUX','Windows':'WINDOWS'}[platform.system()]
    normal_file=normal/'normal_test_evaluation.json'
    review=write(review_dir/'desktop_review.json',dict(status='DESKTOP_RUNTIME_AND_SCIENTIFIC_REVIEW_APPROVED',release_manifest_sha256=frozen_hash,normal_evaluation_sha256=sha256(normal_file),labeled_evaluation_sha256=sha256(labeled),desktop_parity_sha256=sha256(parity),platform=target,desktop_runtime_verified=True,scientific_acceptance=True,joblib_locally_authored=True,reviewer='Fixture reviewer',notes='Synthetic test fixture only, for exercising reviewed release preparation without claiming empirical performance.',evidence_urls=['https://fixture.invalid/review'],reviewed_at_utc='2026-01-01T00:00:00Z'))
    _,out,result=run('prepare-release',release_id=release_id)
    assert result['activated'] is False
    assert validate_release_for_promotion(out,result['manifest_sha256'],runtime_platform=Platform(target))[0].runtime_compatibility[Platform(target)]=='SUPPORTED_VERIFIED'
    data=manager.root.parent
    write(review_dir/'pin_review.json',dict(release_manifest_sha256=result['manifest_sha256'],desktop_scientifically_reviewed=True,reviewer='Fixture reviewer'))
    _,_,pinned=run('pin',release_id=release_id);assert pinned['restart_required'] is True
    assert ModelLoader(data).state.available is True
    for op,params in [('train',{}),('pin',{'release_id':release_id})]:
        failed=manager.start(JobInput(operation=op,confirm=True,dataset_id=dataset_id,**params))['id'];manager.worker.join(30)
        assert manager.jobs[failed]['status']=='FAILED'
    assert ModelLoader(data).state.available is True
    # Stage exactly the reviewed runtime, without exporting the dataset or reports.
    from scripts.stage_production_model import stage
    from etd_local_api.production_model import FILES, digest
    from etd_local_api import inference
    bundle=tmp_path/'production'; stage(out,result['manifest_sha256'],bundle)
    assert {f.name for f in bundle.iterdir()} == {*FILES,'inventory.json'}
    anchor=digest(bundle/'inventory.json')
    profile_without_pin=tmp_path/'new-user'; profile_without_pin.mkdir()
    with monkeypatch.context() as patch:
        patch.setattr(inference,'frozen_bundle',lambda:bundle)
        patch.setattr(inference,'frozen_anchor',lambda:anchor)
        assert ModelLoader(profile_without_pin).state.available is True
        # An untrusted per-profile pin cannot override the production release.
        (profile_without_pin/PIN_FILE).write_text('{}',encoding='utf-8')
        assert ModelLoader(profile_without_pin).state.available is True
        (bundle/'model.joblib').write_bytes(b'tampered')
        assert ModelLoader(profile_without_pin).state.available is False
        patch.setattr(inference,'frozen_bundle',lambda:tmp_path/'missing-bundle')
        assert ModelLoader(data).state.available is False
    (out/'labeled_test_evaluation.json').write_text('{}',encoding='utf-8')
    assert ModelLoader(data).state.available is False
