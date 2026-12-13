import copy
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'scripts'))
from research.training.r10_comparison import compare
from research.training.gates import ScientificGateError
from r10_compare import reviewed_inputs, run_old
from r10_plan import plan
from r10_preflight import fold_hash


def fixture():
    folds={}
    for name,n in [('reference',6),('train',36),('validation',24)]:
        folds[name]=[dict(record_digest=f'{name}-{i}',dataset_id='fixture',environment_digest=name,
                          session_digest=f'{name}-s{i//6}',ap_digest=f'{name}-a{i//6}',bssid_digest=f'{name}-b{i//6}',
                          quality_flags=[],is_cached=False,rssi_dbm=-64+i%6,channel=1 if i//6%2 else 36,
                          frequency_mhz=2412 if i//6%2 else 5180) for i in range(n)]
    return folds


class ComparisonTests(unittest.TestCase):
    def test_full_comparison_no_test_no_mutation(self):
        folds=fixture(); before=copy.deepcopy(folds)
        report=compare(folds,quarantined={'reserved'})
        self.assertEqual(folds,before); self.assertEqual(len(report['experiments']),8)
        self.assertFalse(report['test_scored']); self.assertFalse(report['release_allowed']); self.assertIsNone(report['selected_candidate'])
        for result in report['experiments']:
            self.assertEqual(result['real_training'],36)
            self.assertEqual(result['synthetic_training'],36*(result['multiplier']-1))
            self.assertEqual(result['calibration_metrics']['eligible'],24)
            self.assertLessEqual(result['calibration_metrics']['false_alert_rate_eligible'],.05)
        self.assertTrue(all(p['source_record_digest'].startswith('train-') for a in report['augmentation_provenance'] for p in a['synthetic_features']))
    def test_real_minimum_before_augmentation(self):
        folds=fixture(); folds['train']=folds['train'][:28]
        with self.assertRaisesRegex(ScientificGateError,'30 real train'): compare(folds,quarantined={'reserved'})
    def test_protected_record_blocked(self):
        with self.assertRaisesRegex(ScientificGateError,'protected'): compare(fixture(),quarantined={'train-0'})
    def test_cross_fold_duplicate_blocked(self):
        folds=fixture(); folds['validation'][0]['record_digest']='train-0'
        with self.assertRaises(ScientificGateError): compare(folds,quarantined={'reserved'})
    def test_constant_channel_frequency_blocked(self):
        folds=fixture()
        for r in folds['train']: r.update(channel=36,frequency_mhz=5180)
        with self.assertRaisesRegex(ScientificGateError,'constant'): compare(folds,quarantined={'reserved'})
    def test_validation_flags_excluded(self):
        folds=fixture(); folds['validation'][0]['quality_flags']=['SCAN_CACHED_OBSERVATION']
        report=compare(folds,quarantined={'reserved'})
        self.assertEqual(report['real_counts']['validation'],23)
        self.assertEqual(report['experiments'][0]['calibration_metrics']['ineligible'],1)
    def test_cli_missing_review_does_not_fit(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); dataset=root/'data'; dataset.mkdir(); legacy=root/'old'; (legacy/'splits').mkdir(parents=True)
            old=legacy/'records.jsonl'; old.write_text('{}\n'); output=root/'result.json'
            cmd=[sys.executable,str(Path(__file__).resolve().parents[2]/'scripts/r10_compare.py')]
            for k,v in {'dataset':dataset,'old-test':legacy/'splits/test_normal_SEALED.json','old-records':old,
                        'config':root/'config','draft':root/'draft','manifest':root/'manifest','approval':root/'approval',
                        'review':root/'review','output':output}.items(): cmd += ['--'+k,str(v)]
            proc=subprocess.run(cmd,capture_output=True,text=True)
            self.assertEqual(proc.returncode,2,proc.stderr); self.assertIn('review files',proc.stderr)
            self.assertFalse(output.exists())
    def test_old_receipt_blocks_before_new_run(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); records=root/'records.jsonl'; records.write_text('{}\n'); splits=root/'splits'; splits.mkdir()
            digest=hashlib.sha256(records.read_bytes()).hexdigest(); (root/f'HOLDOUT_{digest}.normal.json').write_text('{}')
            with patch('r10_compare.run_new') as new:
                with self.assertRaisesRegex(ScientificGateError,'already accessed'): run_old(records,splits)
                new.assert_not_called()
            self.assertFalse((root/'HOLDOUT_OPERATION.lock').exists())
    def test_review_plan_mismatch_blocks_before_approval(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); config=root/'config'; draft=root/'draft'; config.write_text('{}'); draft.write_text('{}')
            with patch('r10_compare.plan',return_value={'status':'DRAFT_ONLY_NOT_APPROVED'}), patch('r10_compare.validate_approval') as approve:
                with self.assertRaisesRegex(ValueError,'Draft differs'): reviewed_inputs(root,root/'old',config,draft,root/'manifest',root/'approval',root/'review','A_ENV_SESSION_AP_BSSID')
                approve.assert_not_called()

    def test_reviewed_cli_end_to_end_artificial_only(self):
        # Entirely artificial fixture, not a review or approval of the real dataset.
        def h(s): return hashlib.sha256(s.encode()).hexdigest()
        def write(p,x): p.write_text(json.dumps(x),encoding='utf-8'); return p
        def digest(p): return hashlib.sha256(p.read_bytes()).hexdigest()
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); data=root/'data'; splits=data/'splits'; splits.mkdir(parents=True)
            legacy=root/'old'; old_splits=legacy/'splits'; old_splits.mkdir(parents=True)
            rows=[]; by_env=[]; mapping={}
            for group,n in enumerate([10,10,60,30,30]):
                env=h(f'env{group}'); mapping[env]=f'G{group}'; group_ids=[]
                for i in range(n):
                    rid=h(f'r{group}/{i}'); group_ids.append(rid)
                    ch=1 if i//6%2 else 36
                    rows.append(dict(record_digest=rid,dataset_id='etd_local_scientific_sessions_v1',environment_digest=env,
                         session_digest=h(f's{group}/{i//6}'),ap_digest=h(f'a{group}/{i//6}'),bssid_digest=h(f'b{group}/{i//6}'),
                         quality_flags=[],is_cached=False,rssi_dbm=-64+i%6,channel=ch,frequency_mhz=2412 if ch==1 else 5180))
                by_env.append(group_ids)
            records=data/'records.jsonl'; records.write_text(''.join(json.dumps(r)+'\n' for r in rows),encoding='utf-8')
            old_records=legacy/'records.jsonl'; old_records.write_text(''.join(json.dumps(r)+'\n' for r in rows[:10]),encoding='utf-8')
            old_test=write(old_splits/'test_normal_SEALED.json',{'sealed':True,'record_digests':by_env[0]})
            write(old_splits/'development_assignments.json',{'source_sha256':digest(old_records)})
            new_test=write(splits/'test_normal_SEALED.json',{'sealed':True,'record_digests':by_env[1]})
            members={'reference':by_env[0]+by_env[3],'train':by_env[2],'validation':by_env[4],'test_normal':by_env[1]}
            write(splits/'development_assignments.json',{'test_normal_sealed':True,'source_sha256':digest(records),
                'assignment':{k:v for k,v in members.items() if k!='test_normal'},'counts':{k:len(v) for k,v in members.items()},
                'fold_sha256':{k:fold_hash(v) for k,v in members.items()}})
            cfg={'dataset_id':'etd_local_scientific_sessions_v1','records_sha256':digest(records),'old_test_sha256':digest(old_test),
                'new_test_sha256':digest(new_test),'old_test_count':10,'new_test_count':10,'environment_groups':mapping}
            config=write(root/'config.json',cfg); draft=write(root/'draft.json',plan(data,old_test,cfg))
            quality=write(data/'quality.json',{'dataset_id':cfg['dataset_id'],'dataset_purpose':'NORMAL_CAMPAIGN','records_sha256':digest(records),
                         'source_sha256':h('fixture-source'),'counts':{'valid':len(rows)}})
            manifest=write(root/'manifest.json',{'dataset_id':cfg['dataset_id'],'checksum_sha256':h('fixture-source'),'num_valid':len(rows),
                       'normality_evidence':'INDEPENDENTLY_REVIEWED','license':'TEST FIXTURE','official_url':'https://example.invalid/fixture',
                       'institution':'Artificial fixture','country':'BR','physical_group_independence_reviewed':True})
            approval=write(root/'approval.json',{'status':'APPROVED_FOR_NORMAL_ONLY','dataset_id':cfg['dataset_id'],'records_sha256':digest(records),
                       'quality_sha256':digest(quality),'dataset_manifest_sha256':digest(manifest),'reviewer':'Fixture reviewer',
                       'reviewed_at_utc':'2026-12-05T00:00:00Z','license_name':'Artificial fixture','license_evidence_url':'https://example.invalid/fixture',
                       'normality_label':'normal_documented','normality_verification_method':'authorized_network_operator_confirmation',
                       'normality_evidence_urls':['https://example.invalid/fixture'],'normality_review_notes':'Artificial unit test only; this fixture is not a review of any collected data or actual networks.',
                       'verified_frequency_band':'mixed','atomic_scan_verified':False,'rssi_units_verified':True,'authorized_research_use':True})
            protocol='A_ENV_SESSION_AP_BSSID'; review=write(root/'review.json',{'status':'APPROVED_R10_DEVELOPMENT_ONLY','protocol':protocol,
                  'plan_sha256':digest(draft),'approval_sha256':digest(approval),'manifest_sha256':digest(manifest),'config_sha256':digest(config),
                  'reviewer':'Fixture reviewer','reviewed_at_utc':'2026-12-05T00:00:00Z','grouping_and_holdouts_reviewed':True,
                  'augmentation_and_calibration_reviewed':True,'review_notes':'Artificial unit test only; these values cannot approve any actual research records.'})
            output=root/'result.json'; before={p:digest(p) for p in root.rglob('*') if p.is_file()}
            summary=run_old(old_records,old_splits,dataset=data,old_test=old_test,config=config,draft=draft,manifest=manifest,
                            approval=approval,review=review,protocol=protocol,output=output)
            self.assertEqual(summary['experiments'],8); self.assertFalse(summary['test_scored'])
            self.assertEqual(before,{p:digest(p) for p in before}); self.assertEqual(json.loads(output.read_text())['real_counts']['train'],60)
            # An altered approval or review must not run a second comparison.
            altered=json.loads(review.read_text()); altered['plan_sha256']='0'*64; write(review,altered)
            with self.assertRaisesRegex(ValueError,'review missing or inconsistent'):
                run_old(old_records,old_splits,dataset=data,old_test=old_test,config=config,draft=draft,manifest=manifest,
                        approval=approval,review=review,protocol=protocol,output=root/'blocked.json')
            self.assertFalse((root/'blocked.json').exists())

if __name__=='__main__': unittest.main()
