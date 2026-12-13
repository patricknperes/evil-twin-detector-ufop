#!/usr/bin/env python3
"""Validate a separately exported ONNX model against genuine frozen desktop scores.

Scientific execution only when approved real release and ONNX exist; never fabricate a
model or assume an ONNX conversion is possible. The independent normal test stays sealed.
"""
import argparse
import hashlib
import json
import math
import shutil
import sys
import uuid
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
sys.path[:0]=[str(ROOT),str(ROOT/'packages/contracts/python'),str(ROOT/'services/local-api/app')]

def digest(path:Path)->str:
    hasher=hashlib.sha256()
    with path.open('rb') as handle:
        for part in iter(lambda:handle.read(1024*1024),b''):
            hasher.update(part)
    return hasher.hexdigest()

def write(path:Path,obj:dict)->None:
    path.write_text(json.dumps(obj,ensure_ascii=False,allow_nan=False,sort_keys=True,indent=2)+'\n',encoding='utf-8')

def run(args):
    import numpy as np
    import joblib
    from evil_twin_contracts.models import Platform
    from etd_local_api.inference import validate_release_for_promotion
    from jsonschema import Draft202012Validator
    try:
        import onnxruntime as ort
    except ImportError as exc:
        raise SystemExit('onnxruntime Python must be installed in the scientific environment') from exc
    if args.output.exists():raise ValueError('Refusing to overwrite frozen mobile release')
    if args.onnx.is_symlink() or not args.onnx.is_file() or args.onnx.stat().st_size>50_000_000:
        raise ValueError('Invalid or unbounded ONNX input')
    manifest,feature_order,_=validate_release_for_promotion(args.release,args.release_manifest_sha256,
                                                               runtime_platform=Platform.WINDOWS)
    if manifest.feature_schema_version.startswith('1.1.0/'):
        raise ValueError('R05 eligibility policy is not ported to Android; no mobile release may be emitted')
    origin=json.loads((args.release/'scientific_provenance.json').read_text())
    frozen=json.loads((args.release/'parity_vectors_UNVALIDATED.json').read_text())
    if tuple(frozen['input_feature_order'])!=feature_order or frozen['score_rule']!='-estimator.decision_function':
        raise ValueError('Desktop feature order or score orientation differs from release')
    if len(frozen['vectors'])<5:raise ValueError('At least five independently frozen vectors required')
    # joblib is parsed only after the explicit expected SHA-256 and provenance gate above.
    estimator=joblib.load(args.release/'model.joblib')
    scaler=joblib.load(args.release/'scaler.joblib')
    names=tuple(origin['selected_features'])
    if names!=feature_order:raise ValueError('Scientific features mismatch')
    session=ort.InferenceSession(str(args.onnx),providers=['CPUExecutionProvider'])
    inputs={x.name for x in session.get_inputs()}
    outputs={x.name for x in session.get_outputs()}
    if args.input_name not in inputs or args.output_name not in outputs:
        raise ValueError('ONNX input/output names missing')
    vectors=[]
    for record in frozen['vectors']:
        raw=np.asarray(record['features'],dtype=np.float64)
        if raw.ndim!=1 or len(raw)!=len(feature_order) or not np.isfinite(raw).all():
            raise ValueError('Invalid frozen feature vector')
        actual_desktop=-float(estimator.decision_function(scaler.transform(raw.reshape(1,-1)))[0])
        reference=float(record['desktop_score'])
        if not math.isclose(actual_desktop,reference,rel_tol=1e-12,abs_tol=1e-12):
            raise ValueError('Desktop frozen score differs from pinned scientific model')
        prepared=scaler.transform(raw.reshape(1,-1)).astype('float32')
        output=session.run([args.output_name],{args.input_name:prepared})[0]
        found=np.asarray(output,dtype=np.float64).reshape(-1)
        if found.size!=1:raise ValueError('Expected exactly one scalar ONNX score')
        mobile=float(found[0])*args.score_sign
        if not math.isfinite(mobile) or not math.isclose(mobile,reference,
                                                         abs_tol=args.abs_tol,rel_tol=args.rel_tol):
            raise ValueError('Failed ONNX/desktop numerical parity; no release emitted')
        vectors.append({'features':raw.tolist(),'desktop_score':reference,'onnx_score':mobile})
    if args.abs_tol<=0 or args.abs_tol>1e-4 or args.rel_tol<=0 or args.rel_tol>1e-3:
        raise ValueError('Parity tolerances too weak or non-positive')
    if not math.isfinite(manifest.threshold):raise ValueError('Invalid threshold')
    staging=args.output.with_name(args.output.name+'.staging-'+uuid.uuid4().hex[:10])
    staging.mkdir(parents=True,mode=0o700,exist_ok=False)
    try:
        shutil.copyfile(args.onnx,staging/'model.onnx')
        proof={
            'scope':'FROZEN_DESKTOP_TO_ONNX_NUMERICAL_PARITY_NOT_ATTACK_DETECTION',
            'source_model_manifest_sha256':args.release_manifest_sha256,
            'model_version':manifest.model_version,
            'feature_order':list(feature_order),
            'absolute_tolerance':args.abs_tol,'relative_tolerance':args.rel_tol,
            'vectors':vectors,
            'independent_test_accessed':False
        }
        write(staging/'desktop-parity.json',proof)
        mobile={
            'parity_status':'DESKTOP_ONNX_REFERENCE_MATCHED',
            'model_id':manifest.model_id,
            'model_version':manifest.model_version,
            'feature_schema_version':manifest.feature_schema_version,
            'feature_order':list(feature_order),
            'scaler_mean':[float(x) for x in scaler.mean_],
            'scaler_scale':[float(x) for x in scaler.scale_],
            'threshold':manifest.threshold,
            'comparison_operator':'>','score_sign':args.score_sign,
            'input_name':args.input_name,'output_name':args.output_name,
            'model_sha256':digest(staging/'model.onnx'),
            'parity_sha256':digest(staging/'desktop-parity.json'),
            'source_model_manifest_sha256':args.release_manifest_sha256
        }
        schema=json.loads((ROOT/'research/features/mobile_release.schema.json').read_text())
        Draft202012Validator.check_schema(schema)
        Draft202012Validator(schema).validate(mobile)
        write(staging/'mobile-release.json',mobile)
        for path in staging.iterdir():path.chmod(0o600)
        if args.output.exists():raise ValueError('Destination appeared during parity check')
        staging.rename(args.output)
    except Exception:
        shutil.rmtree(staging,ignore_errors=True)
        raise
    print('Validated parity evidence created under private destination; never bundled in phase ZIP:',args.output)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--release',type=Path,required=True,help='Independently approved desktop release directory')
    p.add_argument('--release-manifest-sha256',required=True)
    p.add_argument('--onnx',type=Path,required=True,help='Already exported ONNX; no blind conversion performed')
    p.add_argument('--input-name',required=True)
    p.add_argument('--output-name',required=True)
    p.add_argument('--score-sign',type=int,choices=(-1,1),required=True)
    p.add_argument('--output',type=Path,required=True,help='Private output folder, not Android source assets')
    p.add_argument('--abs-tol',type=float,default=1e-5)
    p.add_argument('--rel-tol',type=float,default=1e-4)
    args=p.parse_args()
    try:run(args)
    except Exception as exc:raise SystemExit(f'BLOCKED: {type(exc).__name__}: {exc}') from exc
if __name__=='__main__':main()
