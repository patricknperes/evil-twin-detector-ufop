"""Assemble only authenticated, unapproved v17 session exports; never relabel records."""
from __future__ import annotations
import hashlib
import hmac
import json
import re
import shutil
from collections import Counter
from dataclasses import fields
from pathlib import Path
from uuid import uuid4

from .records import CanonicalRecord
from .session_policy import ASSEMBLY_PURPOSES, session_purpose, protocol_review
from .splits import plan_split, store_split, SplitBlocked
from .provenance import (
    validate_collector_provenance,
    validate_source_provenance,
    validate_acquisition_evidence,
)

DATASET_ID = 'etd_local_scientific_sessions_v1'
SHA = re.compile(r'^[0-9a-f]{64}$')


def canonical_json(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode('utf-8')


def write_json(path, value):
    path.write_bytes(canonical_json(value)+b'\n')


def assemble(exports_root: Path, output: Path, key: bytes, sessions: list[str] | None = None, *, purpose: str = 'NORMAL_CAMPAIGN') -> dict:
    if len(key) != 32 or output.exists() or output.is_symlink():
        raise ValueError('A private key and a new output directory are required')
    if not exports_root.is_dir() or exports_root.is_symlink():
        raise ValueError('Missing or unsafe export directory')
    if not isinstance(purpose, str) or purpose not in ASSEMBLY_PURPOSES:
        raise ValueError('Unsupported assembly purpose')
    if (not isinstance(sessions, list) or not sessions or len(sessions) > 10000
            or any(not isinstance(item, str) or not SHA.fullmatch(item) for item in sessions)
            or len(sessions) != len(set(sessions))):
        raise ValueError('Explicit session selection requires unique exported pseudonymous directory identifiers')
    paths = sorted(exports_root / item / 'observations.jsonl' for item in sessions)
    namespace = hmac.new(key, ('etd-key-namespace-v1\0'+DATASET_ID).encode(), hashlib.sha256).hexdigest()
    seen = set(); session_ids = set(); rows = []; sources = []; flags = Counter(); missing = Counter()
    keys = {f.name for f in fields(CanonicalRecord)}
    for path in paths:
        report_path = path.with_suffix('.jsonl.quality.json')
        if any(p.is_symlink() for p in (path.parent,path,report_path)):
            raise ValueError('Symlinked export not allowed')
        if path.stat().st_size > 10_000_000 or report_path.stat().st_size > 1_000_000:
            raise ValueError('Export exceeds bounded input size')
        data = path.read_bytes(); report_bytes = report_path.read_bytes(); report = json.loads(report_bytes)
        mac = report.pop('report_hmac_sha256', '')
        expected = hmac.new(key, b'etd-session-report-v1\0'+canonical_json(report), hashlib.sha256).hexdigest()
        if not isinstance(mac,str) or not hmac.compare_digest(mac,expected):
            raise ValueError('Report authentication failed: wrong key or altered metadata')
        if (report.get('dataset_id') != DATASET_ID or report.get('session_export_version') != 1 or
            report.get('key_namespace') != namespace or report.get('training_status') != 'BLOCKED' or
            report.get('normality_evidence') != 'UNVERIFIED' or report.get('training_eligible_count') != 0 or
            report.get('export_sha256') != hashlib.sha256(data).hexdigest()):
            raise ValueError('Incompatible or corrupted session export')
        if session_purpose(report) != purpose:
            raise ValueError('Session purpose incompatible with selected assembly; pilot and legacy sessions are excluded')
        sid = report['experimental_session_digest']
        if not isinstance(sid,str) or not SHA.fullmatch(sid) or sid != path.parent.name:
            raise ValueError('Export directory does not match authenticated session identity')
        if sid in session_ids: raise ValueError('Duplicate experimental session')
        session_ids.add(sid)
        lines = data.splitlines()
        if not lines or not data.endswith(b'\n') or len(lines) != report['counts']['exported']:
            raise ValueError('Unexpected session record count')
        for line in lines:
            r = json.loads(line)
            if (set(r) != keys or r['dataset_id'] != DATASET_ID or r['training_approved'] is not False or
                r['normality_label'] != 'unverified' or r['environment_digest'] != report['environment_digest'] or
                any(not isinstance(r[f],str) or not SHA.fullmatch(r[f]) for f in ('record_digest','environment_digest','session_digest','ap_digest'))):
                raise ValueError('Unexpected canonical record or approval state')
            if r['record_digest'] in seen: raise ValueError('Duplicate observation across exports')
            seen.add(r['record_digest']); rows.append(r); flags.update(r['quality_flags']); missing.update(r['availability_flags'].keys())
            if len(rows) > 300000: raise ValueError('Dataset row limit exceeded')
        collector_versions = validate_collector_provenance(
            report,
            len(lines),
        )
        source_provenance = validate_source_provenance(
            report,
            len(lines),
        )

        acquisition_evidence = validate_acquisition_evidence(
            report,
            {
                json.loads(line)['record_digest']
                for line in lines
            },
        )

        if 'collector_versions' in report:
            if (
                not isinstance(collector_versions, dict)
                or not collector_versions
                or any(
                    not isinstance(version, str)
                    or not re.fullmatch(
                        r"[A-Za-z0-9][A-Za-z0-9._+-]{0,99}",
                        version,
                    )
                    or type(count) is not int
                    or count <= 0
                    for version, count in collector_versions.items()
                )
                or sum(collector_versions.values()) != len(lines)
            ):
                raise ValueError("Invalid collector provenance")

        sources.append({
            'experimental_session_digest': sid,
            'session_purpose': purpose,
            'protocol_review': protocol_review(report, acquisition_evidence),
            'export_sha256': report['export_sha256'],
            'report_sha256': hashlib.sha256(report_bytes).hexdigest(),
            'counts': report['counts'],
            'collector_versions': collector_versions,
            'source_provenance': source_provenance,
            'acquisition_evidence': acquisition_evidence,
            'collector_provenance_status': (
                'RECORDED' if collector_versions is not None
                else 'LEGACY_NOT_RECORDED'
            ),
        })
    rows.sort(key=lambda r:r['record_digest']); sources.sort(key=lambda r:r['experimental_session_digest'])
    source_hash = hashlib.sha256(canonical_json(sources)).hexdigest()
    output.parent.mkdir(parents=True,exist_ok=True)
    stage = output.with_name(output.name+'.writing-'+uuid4().hex); stage.mkdir(mode=0o700)
    try:
        controlled = purpose == 'CONTROLLED_LAB'
        records = stage/('labeled_records.jsonl' if controlled else 'records.jsonl'); records.write_bytes(b''.join(canonical_json(r)+b'\n' for r in rows))
        quality = {'dataset_id':DATASET_ID,'source_sha256':source_hash,'records_sha256':hashlib.sha256(records.read_bytes()).hexdigest(),
                   'counts':{'valid':len(rows),'raw':len(rows)},'session_count':len(sources),
                   'dataset_purpose':purpose, 'protocol_review_required':True,
                   'environment_count':len({r['environment_digest'] for r in rows}), 'quality_flags':dict(flags),
                   'missing_by_field':dict(missing),'training_eligible_count':0,'normality_evidence':'UNVERIFIED',
                   'training_status':'BLOCKED','sources':sources, 'key_namespace':namespace,
                   'limitations':['Counts are selected observations, not independent trials','No verified physical AP identity or atomic scan context','No dataset approval']}
        write_json(stage/('labeled_quality.json' if controlled else 'quality.json'),quality)
        # Draft provenance only. The reviewer must document actual institution, evidence URL and license.
        manifest = {'dataset_id':DATASET_ID,'version':'1.0.0','title':'Private local scientific Wi-Fi sessions',
                    'checksum_sha256':source_hash,'num_valid':len(rows),'num_raw':len(rows),'data_fields':sorted(keys),
                    'collection_context':'Operator-declared closed sessions, exact observed AP selection',
                    'normality_evidence':'UNVERIFIED','license':'UNVERIFIED_RECORD_LICENSE','redistribution_allowed':False,
                    'privacy_risks':['Pseudonymized data are still potentially linkable'],
                    'split_plan':'CONNECTED_COMPONENT_STRICT_ENV_SESSION_AP', 'physical_group_independence_reviewed':False, 'review_required_fields':['institution','country','official_url','license','normality_evidence','physical_group_independence_reviewed'],
                    'source_checksum_semantics':'SHA-256 of canonical source export/report inventory; not a raw radio capture checksum'}
        if controlled:
            # No training artifacts or labels. An independent reviewer supplies labels
            # only after release freeze, using the existing labeled review contract.
            split_status = {'status': 'NOT_APPLICABLE_CONTROLLED_LAB'}
        else:
            write_json(stage/'manifest.DRAFT.json',manifest)
            try:
                plan=plan_split(records, fractions=(.1,.5,.2,.2))
                store_split(plan,stage/'splits')
                split_status={'status':'PLANNED_NOT_APPROVED','component_count':plan['component_count'],'counts':plan['counts'],'components_by_split':plan['components_by_split']}
            except SplitBlocked as exc:
                split_status={'status':'BLOCKED','reason':str(exc)}
        write_json(stage/'split_status.json',split_status)
        for f in stage.rglob('*'):
            if f.is_file(): f.chmod(0o600)
        if output.exists(): raise ValueError('Output appeared during assembly')
        stage.rename(output)
    except Exception:
        shutil.rmtree(stage,ignore_errors=True); raise
    return {'status':'BLOCKED_PENDING_INDEPENDENT_REVIEW','records':len(rows),'environments':quality['environment_count'],
            'experimental_sessions':len(sources),'dataset_purpose':purpose,'split':split_status,'output':str(output)}
