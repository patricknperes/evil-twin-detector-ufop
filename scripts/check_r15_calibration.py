"""Artificial calibration checks; no real scientific observations used."""
import json,tempfile
from pathlib import Path
from calibrate_r15 import ORIGINAL,MODEL,PINS,POLICY,REPORT,select,render_policy,sha,verify

def main():
    data=[0.0]*64+[2.1,2.2,2.3,3.0,ORIGINAL,ORIGINAL+.1,ORIGINAL+.2,ORIGINAL+.3]
    assert select(data)==2.1
    assert sum(x>select(data) for x in data)==7
    assert select([ORIGINAL]*72) is None
    for values in (data[:-1],[0.0]*72,[float('nan')]*72):
        try:select(values)
        except ValueError:pass
        else:raise AssertionError('Invalid calibration was accepted')
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp); policy=root/POLICY; policy.parent.mkdir(parents=True); report_path=root/REPORT; report_path.parent.mkdir(parents=True)
        report={'status':'R15_CALIBRATED_EXPLORATORY','scope':'R10_DECLARED_NORMAL_VALIDATION_P90','n':72,'attention_threshold':2.1,'original_threshold':ORIGINAL,'original_alerts':3,'attention_or_original_alerts':7,'pinned_inputs':PINS,'model_inventory_sha256':MODEL,'protected_union':127,'scientific_approved':False,'production_approved':False,'sealed_test_scored':False,'training_changed':False}
        payload=render_policy(report);report['policy_sha256_lf']=sha(payload);policy.write_bytes(payload);report_path.write_text(json.dumps(report));assert verify(root)==report
        policy.write_bytes(payload.replace(b'2.1',b'2.0'))
        try:verify(root)
        except ValueError:pass
        else:raise AssertionError('Altered policy was accepted')
    print('R15_SYNTHETIC_CALIBRATION_OK')
if __name__=='__main__':main()
