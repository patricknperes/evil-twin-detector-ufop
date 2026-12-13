import hashlib
from pathlib import Path
import sys
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'scripts'))
from r10_plan import draft

def d(s): return hashlib.sha256(s.encode()).hexdigest()

class PlanTests(unittest.TestCase):
    def setUp(self):
        self.rows=[]; self.mapping={}
        for i,n in enumerate([5,4,3,6,8,2]):
            env=d(f'e{i}'); self.mapping[env]='A' if i in (0,1) else f'G{i}'
            for j in range(n):
                self.rows.append(dict(record_digest=d(f'r{i}/{j}'),environment_digest=env,session_digest=d(f's{i}'),ap_digest=d(f'a{i}'),bssid_digest=d(f'b{i}'),quality_flags=[]))
        self.protected={self.rows[0]['record_digest'],self.rows[9]['record_digest']}
    def runplan(self,strict): return draft(self.rows,self.mapping,self.protected,strict)
    def test_union_and_coverage(self):
        for strict in (True,False):
            p=self.runplan(strict); self.assertEqual(p['status'],'DRAFT_NOT_APPROVED'); self.assertFalse(p['training_allowed'])
            a=[x for v in p['assignments'].values() for x in v]; self.assertFalse(set(a)&self.protected); self.assertEqual(len(a),len(set(a))); self.assertEqual(len(a)+p['reserved_records'],len(self.rows))
    def test_whole_physical_group_reserved(self):
        a,b=self.runplan(False),self.runplan(True); self.assertEqual(a['reserved_records'],8); self.assertEqual(b['reserved_records'],12)
        sets=[set(v['physical_groups']) for v in b['folds'].values()]; self.assertFalse(any(a&b for i,a in enumerate(sets) for b in sets[i+1:])); self.assertFalse(set.union(*sets)&set(b['reserved_physical_groups']))
    def test_deterministic(self):
        a=self.runplan(True); self.rows.reverse(); self.assertEqual(a,self.runplan(True))
    def test_shared_bssid_propagates_reservation(self):
        for r in self.rows:
            if r['environment_digest']==d('e3'): r['bssid_digest']=d('b0')
        p=self.runplan(True); self.assertEqual(p['reserved_records'],18); self.assertEqual(p['status'],'BLOCKED_INSUFFICIENT_COMPONENTS')
    def test_quality_flags_do_not_create_usable_fold(self):
        for r in self.rows:
            if r['environment_digest']==d('e3'): r['quality_flags']=['cached']
        self.assertEqual(self.runplan(True)['status'],'BLOCKED_INSUFFICIENT_COMPONENTS')
    def test_no_mutation(self):
        import copy
        before=copy.deepcopy(self.rows); self.runplan(True); self.assertEqual(before,self.rows)

if __name__=='__main__': unittest.main()
