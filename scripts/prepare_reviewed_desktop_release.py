#!/usr/bin/env python3
"""Create a NEW desktop-only release from independently reviewed frozen evaluations.
Never activate a model, generate a reviewer approval, or alter training parameters.
"""
import argparse
import json
import shutil
import sys
from pathlib import Path
from uuid import uuid4

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'services/local-api/app'));sys.path.insert(0,str(ROOT/'packages/contracts/python'))
from etd_local_api.science_promotion import verify_evidence, read, hash_file
from etd_local_api.inference import validate_release_for_promotion, ModelGateError
from evil_twin_contracts.models import Platform


def prepare(*, release, normal, labeled, parity, review, platform, output):
    if output.exists() or output.is_symlink() or release.is_symlink(): raise ValueError('New output directory required')
    output.parent.mkdir(parents=True,exist_ok=True)
    stage=output.with_name(output.name+'.writing-'+uuid4().hex);stage.mkdir(mode=0o700)
    try:
        for name in ('model_manifest.json','model.joblib','scaler.joblib','feature_schema.json','scientific_provenance.json',
                     'reference_snapshot.json','validation_results.json','train_feature_diagnostics.json','parity_vectors_UNVALIDATED.json'):
            source=release/name;hash_file(source);shutil.copyfile(source,stage/name)
        shutil.copyfile(stage/'model_manifest.json',stage/'frozen_model_manifest.json')
        for src,name in [(normal,'normal_test_evaluation.json'),(labeled,'labeled_test_evaluation.json'),(review,'desktop_review.json'),(parity,'desktop_parity.json')]:
            hash_file(src);shutil.copyfile(src,stage/name)
        promoted=read(stage/'model_manifest.json');promoted['runtime_compatibility'][platform]='SUPPORTED_VERIFIED'
        verify_evidence(stage,promoted,platform)
        (stage/'model_manifest.json').write_text(json.dumps(promoted,indent=2,allow_nan=False)+'\n',encoding='utf-8')
        digest=hash_file(stage/'model_manifest.json')
        validate_release_for_promotion(stage,digest,runtime_platform=Platform(platform))
        for file in stage.iterdir():file.chmod(0o600)
        if output.exists():raise ValueError('Output appeared during preparation')
        stage.rename(output)
    except Exception:
        shutil.rmtree(stage,ignore_errors=True);raise
    return {'status':'REVIEWED_DESKTOP_RELEASE_PREPARED_NOT_PINNED','manifest_sha256':digest,'release_dir':str(output),'platform':platform,'activated':False}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    for field in ('release','normal','labeled','parity','review','output'):p.add_argument('--'+field,type=Path,required=True)
    p.add_argument('--platform',choices=['WINDOWS','LINUX'],required=True)
    args=p.parse_args()
    try: result=prepare(**vars(args))
    except (OSError,ValueError,KeyError,TypeError,ModelGateError) as exc:
        print('BLOQUEADO: '+str(exc),file=sys.stderr);return 2
    print(json.dumps(result,indent=2));return 0

if __name__=='__main__':raise SystemExit(main())
