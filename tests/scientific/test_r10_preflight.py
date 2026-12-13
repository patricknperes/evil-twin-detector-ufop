import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec=importlib.util.spec_from_file_location('r10_preflight',Path(__file__).resolve().parents[2]/'scripts/r10_preflight.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

def digest(x): return hashlib.sha256(x.encode()).hexdigest()

class PreflightTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name); (self.root/'splits').mkdir()
        self.old=self.root/'old.json'; self.new=self.root/'splits/test_normal_SEALED.json'
        self.records=self.root/'records.jsonl'; self.dev=self.root/'splits/development_assignments.json'
        self.rows=[]; self.mapping={}
        for i in range(6):
            env=digest(f'env{i}'); self.mapping[env]='A' if i in (0,1) else chr(65+i)
            self.rows.append(dict(record_digest=digest(str(i)),dataset_id='fixture',environment_digest=env,session_digest=digest(f's{i}'),ap_digest=digest(f'a{i}'),bssid_digest=digest(f'b{i}'),quality_flags=[]))
        self.folds={k:[self.rows[i]['record_digest'] for i in inds] for k,inds in zip(m.FOLDS,([0],[1,2],[3],[4,5]))}
        self.old.write_text(json.dumps(dict(sealed=True,record_digests=[self.rows[1]['record_digest'],self.rows[4]['record_digest']])))
        self.new.write_text(json.dumps(dict(sealed=True,record_digests=self.folds['test_normal'])))
        self.refresh()
    def refresh(self):
        self.records.write_text(''.join(json.dumps(r)+'\n' for r in self.rows))
        self.config=dict(dataset_id='fixture',environment_groups=self.mapping,records_sha256=hashlib.sha256(self.records.read_bytes()).hexdigest(),old_test_sha256=hashlib.sha256(self.old.read_bytes()).hexdigest(),new_test_sha256=hashlib.sha256(self.new.read_bytes()).hexdigest(),old_test_count=2,new_test_count=2)
        self.dev.write_text(json.dumps(dict(test_normal_sealed=True,source_sha256=self.config['records_sha256'],assignment={k:v for k,v in self.folds.items() if k!='test_normal'},counts={k:len(v) for k,v in self.folds.items()},fold_sha256={k:m.fold_hash(v) for k,v in self.folds.items()})))
    def run_audit(self): return m.audit(self.root,self.old,self.config)
    def test_overlap_and_group_conflict(self):
        result=self.run_audit(); self.assertEqual(result['protected_union'],3); self.assertEqual(result['protected_in_development'],1); self.assertEqual(result['physical_groups_crossing_current_folds'],['A']); self.assertEqual(result['strict_remaining_records'],2); self.assertFalse(result['training_allowed'])
    def test_hash_mismatch(self):
        self.old.write_text('{}'); self.assertRaisesRegex(ValueError,'SHA-256',self.run_audit)
    def test_missing_mapping(self):
        self.mapping.pop(self.rows[0]['environment_digest']); self.assertRaisesRegex(ValueError,'Ambiente sem grupo',self.run_audit)
    def test_cross_group_bssid(self):
        self.rows[2]['bssid_digest']=self.rows[1]['bssid_digest']; self.refresh(); self.assertEqual(self.run_audit()['strict_remaining_records'],1)
    def test_fold_overlap(self):
        self.folds['train'].append(self.folds['reference'][0]); self.refresh(); self.assertRaisesRegex(ValueError,'mais de um',self.run_audit)
    def test_no_output_mutation(self):
        before={p:p.read_bytes() for p in self.root.rglob('*') if p.is_file()}; self.run_audit(); self.assertEqual(before,{p:p.read_bytes() for p in self.root.rglob('*') if p.is_file()})

if __name__=='__main__': unittest.main()
