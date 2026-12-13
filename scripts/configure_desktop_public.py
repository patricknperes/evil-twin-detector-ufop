#!/usr/bin/env python3
"""Write the user's versioned PUBLIC Supabase configuration into Electron userData.

The operator must supply the exact userData directory for the installed product;
this tool never guesses a per-user path or stores a service-role credential.
"""
from __future__ import annotations
import argparse
import json
import os
import re
from pathlib import Path
from urllib.parse import urlsplit


def main() -> int:
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--user-data-dir',required=True,type=Path)
    p.add_argument('--supabase-url',required=True)
    p.add_argument('--publishable-key',required=True)
    args=p.parse_args()
    target=args.user_data_dir.expanduser().resolve()
    if not target.is_absolute():raise SystemExit('Application userData path must be absolute')
    url=urlsplit(args.supabase_url)
    if url.scheme!='https' or not url.hostname or url.username or url.password or url.query or url.fragment:
        raise SystemExit('Supabase URL must be an HTTPS project URL')
    if len(args.publishable_key)<16 or len(args.publishable_key)>4096 or re.search(r'service_role|sb_secret_',args.publishable_key,re.I):
        raise SystemExit('Refusing privileged, empty or malformed publishable key')
    data={'version':1,'supabase_url':args.supabase_url.rstrip('/'),'supabase_publishable_key':args.publishable_key}
    target.mkdir(parents=True,exist_ok=True,mode=0o700)
    output=target/'public-config.v1.json'
    temporary=target/'public-config.v1.json.tmp'
    if temporary.exists():raise SystemExit('Temporary configuration already exists; manual review required')
    try:
        with temporary.open('x',encoding='utf-8') as handle:
            json.dump(data,handle,indent=2)
            handle.write('\n')
        if os.name!='nt': temporary.chmod(0o600)
        temporary.replace(output)
    finally:
        temporary.unlink(missing_ok=True)
    print('Public provider configuration updated at: '+str(output))
    return 0

if __name__=='__main__':
    raise SystemExit(main())
