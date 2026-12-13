#!/usr/bin/env python3
"""Private collection assembly and readiness; no approval or model activation."""
import argparse
import json
import os
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from research.datasets.pipeline.local_collection import assemble


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--exports-root',type=Path,required=True)
    p.add_argument('--output-dir',type=Path,required=True)
    p.add_argument('--session',action='append',required=True,help='Explicit exported session directory digest (repeatable)')
    p.add_argument('--purpose',choices=['NORMAL_CAMPAIGN','CONTROLLED_LAB'],default='NORMAL_CAMPAIGN')
    args=p.parse_args()
    try:
        key=bytes.fromhex(os.getenv('ETD_DATASET_PSEUDONYM_KEY',''))
        result=assemble(args.exports_root,args.output_dir,key,args.session,purpose=args.purpose)
    except (ValueError,OSError,KeyError,TypeError) as exc:
        print('BLOQUEADO: '+str(exc),file=sys.stderr); return 2
    print(json.dumps(result,indent=2,ensure_ascii=False)); return 0

if __name__=='__main__': raise SystemExit(main())
