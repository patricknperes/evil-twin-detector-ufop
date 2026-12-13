#!/usr/bin/env python3
"""Explicit, offline local reference approval. Never promote scanner output implicitly.

The temporary local operator identifier is NOT remote identity verification; phase 08
adds authenticated accounts and phase 09 adds centrally audited permissions.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from uuid import UUID, uuid4

from evil_twin_contracts.models import TrustedReference
from etd_local_api.db import Storage, initialize_data_directory
from etd_local_api.repositories import ReferenceRepository

MAC = re.compile(r'^(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$')


def main() -> int:
    parser = argparse.ArgumentParser(description='Locally approve/revoke a frozen AP reference')
    parser.add_argument('--data-dir', type=Path, required=True)
    operation = parser.add_subparsers(dest='operation', required=True)
    approve = operation.add_parser('approve')
    approve.add_argument('--input-json', type=Path, required=True, help='Private JSON: context_id, ssid, version, allowed_bssids, expected_security, approved_by')
    approve.add_argument('--confirmation', required=True, help='Type APPROVE_VERIFIED_LOCAL_APS')
    revoke = operation.add_parser('revoke')
    revoke.add_argument('--reference-id', type=UUID, required=True)
    revoke.add_argument('--actor', required=True)
    revoke.add_argument('--confirmation', required=True, help='Type REVOKE_REFERENCE')
    listing = operation.add_parser('list')
    listing.add_argument('--limit', type=int, default=100)
    args = parser.parse_args()
    if not args.data_dir.is_absolute():
        parser.error('--data-dir requires an absolute private directory')
    if args.operation == 'approve' and args.confirmation != 'APPROVE_VERIFIED_LOCAL_APS':
        parser.error('Explicit local reference approval required')
    if args.operation == 'revoke' and args.confirmation != 'REVOKE_REFERENCE':
        parser.error('Explicit local reference revocation required')
    if args.operation == 'list' and not 1 <= args.limit <= 100:
        parser.error('--limit must be between 1 and 100')
    storage = Storage(initialize_data_directory(args.data_dir))
    try:
        with storage.session() as session:
            repo = ReferenceRepository(session)
            if args.operation == 'approve':
                values = json.loads(args.input_json.read_text(encoding='utf-8'))
                if not isinstance(values, dict) or set(values) != {
                        'context_id', 'ssid', 'version', 'allowed_bssids', 'expected_security', 'approved_by'}:
                    parser.error('Reference JSON fields do not match the explicit contract')
                if not isinstance(values['context_id'], str) or not re.fullmatch(r'(WINDOWS|LINUX):.{1,128}', values['context_id']):
                    parser.error('context_id must be WINDOWS:<interface> or LINUX:<interface>')
                bssids = values['allowed_bssids']
                if not isinstance(bssids, list) or not bssids or any(not isinstance(b, str) or not MAC.fullmatch(b) for b in bssids):
                    parser.error('allowed_bssids must contain only valid MAC addresses')
                if len({x.upper() for x in bssids}) != len(bssids):
                    parser.error('Repeated BSSID not allowed')
                expected = values['expected_security']
                if not isinstance(expected, list) or not expected or not all(isinstance(s, str) and s.strip() for s in expected):
                    parser.error('expected_security must list verified security strings')
                if not isinstance(values['ssid'], str) or not values['ssid']:
                    parser.error('SSID must be verified and nonempty')
                if not isinstance(values['approved_by'], str) or not values['approved_by'].strip():
                    parser.error('Local operator identifier must be nonempty')
                record = TrustedReference(reference_id=uuid4(), version=values['version'],
                                          context_id=values['context_id'], ssid=values['ssid'],
                                          allowed_bssids=[b.upper() for b in bssids], expected_security=expected,
                                          approved_by=values['approved_by'],
                                          approved_at_utc=datetime.now(timezone.utc), frozen=True)
                repo.approve_local(record, values['approved_by'])
                print(json.dumps({'reference_id': str(record.reference_id), 'status': 'LOCAL_APPROVAL_RECORDED',
                                  'central_identity_verified': False}))
            elif args.operation == 'revoke':
                repo.revoke_local(args.reference_id, args.actor)
                print(json.dumps({'reference_id': str(args.reference_id), 'status': 'REVOKED'}))
            else:
                rows, total = repo.list_all(args.limit, 0)
                # Explicit CLI invocation: full references can contain sensitive identifiers.
                print(json.dumps({'total': total, 'references': [r.model_dump(mode='json') for r in rows]}, ensure_ascii=False))
    finally:
        storage.close()
    return 0


if __name__ == '__main__':
    sys.exit(main())
