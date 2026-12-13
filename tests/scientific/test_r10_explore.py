import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'scripts'))
import r10_explore as explore
from r10_plan import plan
from r10_preflight import fold_hash
from research.training.augmentation import augment_training

def h(x): return hashlib.sha256(x.encode()).hexdigest()
def digest(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def write(p, data): p.write_text(json.dumps(data), encoding='utf-8'); return p

class ExploratoryTests(unittest.TestCase):
    def test_cross_boundary_session_fails(self):
        ids={h('a'),h('b')}
        q={'session_count':1,'sources':[{'experimental_session_digest':h('s'),'session_purpose':'NORMAL_CAMPAIGN',
             'counts':{'exported':2},'acquisition_evidence':dict.fromkeys(ids,{})}]}
        with self.assertRaisesRegex(ValueError,'crosses'): explore.session_mapping(q,ids,dict(zip(ids,['train','quarantine'])))
        self.assertEqual(len(explore.session_mapping(q,ids,dict.fromkeys(ids,'train'))),2)
        changed=copy.deepcopy(q); changed['sources'][0]['acquisition_evidence'].pop(h('a'))
        with self.assertRaises(ValueError): explore.session_mapping(changed,ids,dict.fromkeys(ids,'train'))
    def test_session_based_jitter_not_scan_based(self):
        rows=[dict(record_digest=h(str(i)),environment_digest='e',session_digest=h(f'scan{i}'),
                   ap_digest='a',bssid_digest='b',quality_flags=[],is_cached=False,
                   rssi_dbm=-64+i,channel=36,frequency_mhz=5180) for i in range(6)]
        ids={r['record_digest'] for r in rows}; args=dict(train_ids=ids,excluded_ids={'q'},multiplier=4)
        self.assertEqual(augment_training(rows,**args).report['synthetic_count'],0)
        self.assertEqual(augment_training(rows,**args,experimental_sessions=dict.fromkeys(ids,'session')).report['synthetic_count'],18)
        with self.assertRaises(ValueError): augment_training(rows,**args,experimental_sessions={})
    def test_complete_artificial_run_and_guardrails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); data=root/'data'; splits=data/'splits'; splits.mkdir(parents=True)
            olddir=root/'old'; oldsplits=olddir/'splits'; oldsplits.mkdir(parents=True)
            rows=[]; envs=[]; mapping={}; sources=[]
            # 51 overlapping + 19 old-only + 57 new-only + 439 development.
            for gi,n in enumerate([51,19,57,59,293,87]):
                env=h(f'env{gi}'); mapping[env]=f'G{gi}'; ids=[]
                for i in range(n):
                    rid=h(f'r{gi}/{i}'); ids.append(rid); ch=1 if i//10%2 else 36
                    rows.append(dict(record_digest=rid,dataset_id='etd_local_scientific_sessions_v1',environment_digest=env,
                         session_digest=h(f'scan{gi}/{i}'),ap_digest=h(f'a{gi}/{i//10}'),bssid_digest=h(f'b{gi}/{i//10}'),
                         quality_flags=[],is_cached=False,rssi_dbm=-65+i%10,channel=ch,frequency_mhz=2412 if ch==1 else 5180,
                         training_approved=False))
                envs.append(ids)
                sources.append({'experimental_session_digest':h(f'closed{gi}'),'session_purpose':'NORMAL_CAMPAIGN',
                    'counts':{'exported':n},'acquisition_evidence':dict.fromkeys(ids,{})})
            records=data/'records.jsonl'; records.write_text(''.join(json.dumps(r)+'\n' for r in rows))
            old=olddir/'records.jsonl'; old.write_text(''.join(json.dumps(r)+'\n' for r in rows[:70]))
            oldtest=write(oldsplits/'test_normal_SEALED.json',{'sealed':True,'record_digests':envs[0]+envs[1]})
            write(oldsplits/'development_assignments.json',{'source_sha256':digest(old)})
            newtest=write(splits/'test_normal_SEALED.json',{'sealed':True,'record_digests':envs[0]+envs[2]})
            members={'reference':envs[3],'train':envs[1]+envs[4],'validation':envs[5],'test_normal':envs[0]+envs[2]}
            write(splits/'development_assignments.json',{'test_normal_sealed':True,'source_sha256':digest(records),
                 'assignment':{k:v for k,v in members.items() if k!='test_normal'},'counts':{k:len(v) for k,v in members.items()},
                 'fold_sha256':{k:fold_hash(v) for k,v in members.items()}})
            cfg={'dataset_id':rows[0]['dataset_id'],'records_sha256':digest(records),'old_test_sha256':digest(oldtest),
                 'new_test_sha256':digest(newtest),'old_test_count':70,'new_test_count':108,'environment_groups':mapping}
            config=write(root/'config.json',cfg); draft_obj=plan(data,oldtest,cfg); draft=write(root/'draft.json',draft_obj)
            quality=write(data/'quality.json',{'dataset_id':cfg['dataset_id'],'dataset_purpose':'NORMAL_CAMPAIGN',
                 'records_sha256':digest(records),'source_sha256':h('source'),'counts':{'valid':566},'session_count':len(sources),'sources':sources})
            manifest=write(data/'manifest.DRAFT.json',{'dataset_id':cfg['dataset_id'],'checksum_sha256':h('source'),'num_valid':566})
            # Fake PDF ONLY in unit fixture. The production CLI has immutable submitted-PDF pins.
            declaration=root/'fixture.pdf'; declaration.write_bytes(b'%PDF-1.7\nArtificial fixture')
            pins={k:digest(p) for k,p in dict(records=records,quality=quality,manifest=manifest,declaration=declaration,
                 old_records=old,old_test=oldtest,new_test=newtest,draft=draft).items()}
            out=root/'report.json'; before={p:digest(p) for p in root.rglob('*') if p.is_file()}
            kwargs=dict(dataset=data,old_test=oldtest,config=config,draft=draft,declaration=declaration,output=out)
            with patch.object(explore,'PINS',pins),patch.object(explore,'GROUP_MAP_HASH',draft_obj['group_map_sha256']):
                summary=explore.run_old(old,oldsplits,**kwargs)
                self.assertFalse(summary['test_scored']); self.assertFalse(summary['release_allowed'])
                report=json.loads(out.read_text()); self.assertEqual(len(report['experiments']),8)
                self.assertFalse(report['independent_review']); self.assertFalse(report['training_scientifically_approved'])
                self.assertTrue(all(x['calibration_metrics']['scope']=='OPERATOR_DECLARED_NORMAL_CALIBRATION' for x in report['experiments']))
                self.assertEqual(report['real_counts']['train'],293)
                self.assertGreater(report['experiments'][-1]['synthetic_training'],0)
                self.assertEqual(before,{p:digest(p) for p in before})
                # Tampered evidence cannot fit or produce output.
                declaration.write_bytes(b'%PDF-1.7\nchanged')
                kwargs['output']=root/'blocked.json'
                with self.assertRaisesRegex(ValueError,'SHA-256'): explore.run_old(old,oldsplits,**kwargs)
                self.assertFalse(kwargs['output'].exists())
                declaration.write_bytes(b'%PDF-1.7\nArtificial fixture')
                (olddir/f'HOLDOUT_{digest(old)}.normal.json').write_text('{}')
                with self.assertRaisesRegex(ValueError,'already accessed'): explore.run_old(old,oldsplits,**kwargs)
                self.assertFalse(kwargs['output'].exists())

if __name__=='__main__': unittest.main()
