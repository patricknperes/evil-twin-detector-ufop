import copy
import unittest
from research.training.augmentation import augment_training


def fixture(values=(-60,-59,-58,-57,-56), **overrides):
    return [dict(record_digest=f'r{i}', environment_digest='env', session_digest='session',
                 ap_digest='ap', bssid_digest='bssid', quality_flags=[], is_cached=False,
                 rssi_dbm=v, channel=36, frequency_mhz=5180, **{}) | overrides
            for i,v in enumerate(values)]


def run(rows, m=4, **kwargs):
    return augment_training(rows, train_ids={r['record_digest'] for r in rows},
                            excluded_ids={'reserved','validation','reference'},
                            multiplier=m, **kwargs)


class AugmentationTests(unittest.TestCase):
    def test_baseline(self):
        out=run(fixture(),1)
        self.assertEqual(len(out.rows),5)
        self.assertTrue(all(r.origin=='REAL' for r in out.rows))
    def test_jitter_and_provenance(self):
        out=run(fixture()); self.assertEqual(len(out.rows),20)
        src={r.feature_id:r for r in out.rows if r.origin=='REAL'}
        self.assertEqual(len({r.feature_id for r in out.rows}),20)
        for r in out.rows[5:]:
            self.assertEqual(r.origin,'SYNTHETIC')
            self.assertEqual(r.values[1:],src[r.source_record_digest].values[1:])
            self.assertTrue(-60<=r.values[0]<=-56)
            self.assertTrue(1<=abs(r.delta_dbm)<=3)
            self.assertEqual(r.values[0]-src[r.source_record_digest].values[0],r.delta_dbm)
    def test_reproducibility_and_nested_multipliers(self):
        rows=fixture(); a=run(rows,4); b=run(list(reversed(rows)),4)
        self.assertEqual(a,b); self.assertEqual(a.rows[:10],run(rows,2).rows)
    def test_small_or_constant_group(self):
        for vals in [(-60,-59),(-60,)*5]:
            out=run(fixture(vals)); self.assertEqual(out.report['synthetic_count'],0)
    def test_no_cross_session_pooling(self):
        rows=fixture(); rows[-1]['session_digest']='other'
        self.assertEqual(run(rows).report['synthetic_count'],0)
    def test_quality_and_channel(self):
        rows=fixture(); rows[0]['quality_flags']=['SCAN_CACHED_OBSERVATION']; rows[1]['channel']=1
        out=run(rows); self.assertEqual(out.report['eligible_real'],3)
        self.assertEqual(out.report['synthetic_count'],0)
    def test_excluded_or_missing_ids_fail(self):
        rows=fixture(); ids={r['record_digest'] for r in rows}
        for train,excluded in [(ids,{'r0'}),(ids-{'r0'},{'reserved'}),(ids,set())]:
            with self.assertRaises(ValueError): augment_training(rows,train_ids=train,excluded_ids=excluded)
    def test_no_mutation_and_no_approval(self):
        rows=fixture(); original=copy.deepcopy(rows); out=run(rows)
        self.assertEqual(rows,original); self.assertFalse(out.report['approval_granted'])
        self.assertTrue(out.report['independent_real_count_unchanged'])
    def test_duplicate_and_multiplier_rejected(self):
        rows=fixture()
        with self.assertRaises(ValueError): run(rows+[rows[0]])
        with self.assertRaises(ValueError): run(rows,5)
    def test_noninteger_retained_not_augmented(self):
        out=run(fixture((-60.5,-59.5,-58.5,-57.5,-56.5)))
        self.assertEqual(out.report['eligible_real'],5)
        self.assertEqual(out.report['synthetic_count'],0)

if __name__=='__main__': unittest.main()
