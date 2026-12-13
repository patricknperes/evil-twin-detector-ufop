#!/usr/bin/env python3
"""R10.08: operator-declared exploratory comparison, not independent scientific approval."""
from __future__ import annotations
import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
import hashlib

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from r10_plan import plan
from r10_preflight import read_pinned, require, sealed, HEX
from research.training.gates import load_json, sha256
from research.training.holdout import guarded

# Fixed to the submitted PDF and the locally reported audit/partition.
# This is an ETHICAL PROVENANCE record, not a cryptographic trust-store approval.
PINS = {
    'declaration': '8eae3310bd9c8909150f1686a6e73dd2756ee4a6bc5d742bfd2d96ef59fd031b',
    'records': 'dc485a24c3b1d53698b00db0207a99fef495ce85e0a63d1111262a0711fc748b',
    'quality': 'de56f0d0e96356a220f881a0303f1201e33912460da2cc91f5ea9f2ac109211b',
    'manifest': 'cbf36be3eb8edc3a3c57231efecd4d89f1cd0c9f8a66fcdb37b4147000d518da',
    'old_records': '0feb9e6a1fbcece066960b5acab280b8ca56415767e73ec2bb268b0e24618783',
    'old_test': '505d8be3775e4730d0ca655406ab7780e26052022eadf450dc180e26a55d978f',
    'new_test': 'daf4ccc2afd0d5d9427e5704da0febd4cd7ae4a38aa29901880b7aff9ca8df9f',
    'draft': 'aaf6b831e28dc8d9800f275ecfc7af54ee6686881b8a8b3bc68d9e70948124ac',
}
GROUP_MAP_HASH = '801eda59eab752ea0dea64d7764c3d68d24f5b047ceecdcad53f358c798d4afd'
PROTOCOL = 'A_ENV_SESSION_AP_BSSID'


def session_mapping(quality: dict, all_ids: set[str], ownership: dict[str, str]) -> dict[str, str]:
    """Use record-to-closed-session membership from the pinned quality report."""
    mapping = {}
    seen_sessions = set()
    sources = quality['sources']
    require(isinstance(sources, list) and len(sources) == quality['session_count'], 'Invalid session count')
    for source in sources:
        sid = source['experimental_session_digest']
        require(isinstance(sid, str) and HEX.fullmatch(sid) and sid not in seen_sessions, 'Invalid or duplicate experimental session')
        seen_sessions.add(sid)
        require(source['session_purpose'] == 'NORMAL_CAMPAIGN', 'Unexpected session purpose')
        evidence = source['acquisition_evidence']
        require(isinstance(evidence, dict) and evidence and len(evidence) == source['counts']['exported'], 'Invalid session evidence coverage')
        require(set(evidence) <= all_ids and not (set(evidence) & mapping.keys()), 'Unknown or duplicate record in session evidence')
        require(len({ownership[rid] for rid in evidence}) == 1, 'Experimental session crosses development/quarantine boundaries')
        mapping.update({rid: sid for rid in evidence})
    require(set(mapping) == all_ids, 'Incomplete experimental session evidence')
    return mapping


def inputs(dataset, old_test, old_records, config_path, draft_path, declaration):
    # Check every bound artifact before any model import or fit.
    paths = {'records': dataset/'records.jsonl', 'quality': dataset/'quality.json',
             'manifest': dataset/'manifest.DRAFT.json', 'declaration': declaration,
             'old_records': old_records, 'old_test': old_test,
             'new_test': dataset/'splits/test_normal_SEALED.json', 'draft': draft_path}
    blobs = {k: read_pinned(path, PINS[k]) for k, path in paths.items()}
    require(blobs['declaration'].startswith(b'%PDF-'), 'Declaration is not the submitted PDF')
    config = load_json(config_path)
    require(all(config[k+'_sha256'] == PINS[k] for k in ('records','old_test','new_test')), 'Config pins differ')
    expected = plan(dataset, old_test, config)
    require(expected['group_map_sha256'] == GROUP_MAP_HASH, 'Physical group map changed')
    require(json.loads(blobs['draft']) == expected, 'Draft differs from recomputed partition')
    require(expected['protected_union'] == 127, 'Unexpected protected union')
    audit = json.loads(blobs['quality'])
    manifest = json.loads(blobs['manifest'])
    require(audit['dataset_purpose'] == 'NORMAL_CAMPAIGN' and audit['dataset_id'] == config['dataset_id'] == manifest['dataset_id'], 'Unexpected dataset purpose/id')
    require(audit['records_sha256'] == PINS['records'] and audit['source_sha256'] == manifest['checksum_sha256'], 'Quality/source binding mismatch')
    chosen = next(p for p in expected['protocols'] if p['protocol'] == PROTOCOL)
    require(chosen['status'] == 'DRAFT_NOT_APPROVED', 'Protocol unavailable')
    lookup = {rid: k for k, v in chosen['assignments'].items() for rid in v}
    folds = {k: [] for k in ('reference','train','validation')}
    ownership = {}
    quarantine = set()
    for line in blobs['records'].splitlines():
        r = json.loads(line)
        rid = r['record_digest']
        require(rid not in ownership and r['training_approved'] is False, 'Duplicate or unexpected approval state')
        owner = lookup.get(rid, 'quarantine')
        ownership[rid] = owner
        if owner == 'quarantine': quarantine.add(rid)
        else: folds[owner].append(r)
    require(len(ownership) == audit['counts']['valid'] == manifest['num_valid'] == 566, 'Record count mismatch')
    require(len(quarantine) == chosen['reserved_records'] == 127 and sealed(blobs['old_test']) | sealed(blobs['new_test']) == quarantine, 'Quarantine differs from protected union')
    require(all(len(folds[k]) == chosen['folds'][k]['records'] for k in folds), 'Development count mismatch')
    mapping = session_mapping(audit, set(ownership), ownership)
    return folds, quarantine, {r['record_digest']: mapping[r['record_digest']] for r in folds['train']}


@guarded('train')
def run_new(records, split_dir, *, dataset, old_records, old_test, config, draft, declaration, output):
    folds, quarantine, sessions = inputs(dataset, old_test, old_records, config, draft, declaration)
    from research.training.r10_comparison import compare
    result = compare(folds, quarantined=quarantine, experimental_sessions=sessions)
    import numpy, scipy, sklearn, platform
    result.update({
        'status': 'OPERATOR_DECLARED_EXPLORATORY_ONLY_NOT_APPROVED',
        'independent_review': False, 'training_scientifically_approved': False,
        'protocol': PROTOCOL, 'physical_independence_claimed': False,
        'declaration_signature_integrity': 'VALID_AT_SUBMISSION',
        'declaration_certificate_issuer_trust': 'NOT_VERIFIED',
        'input_sha256': PINS, 'group_map_sha256': GROUP_MAP_HASH,
        'training_experimental_sessions': len(set(sessions.values())),
        'packages': {'python': platform.python_version(), 'numpy': numpy.__version__,
                     'scipy': scipy.__version__, 'sklearn': sklearn.__version__},
        'created_at_utc': datetime.now(timezone.utc).isoformat(),
    })
    # The shared reviewed core labels metrics as verified normal. That is not true here.
    result['scope'] = 'OPERATOR_DECLARED_NORMAL_CALIBRATION_NOT_INDEPENDENT_TEST'
    for condition in result['experiments']:
        metrics = condition['calibration_metrics']
        metrics['scope'] = 'OPERATOR_DECLARED_NORMAL_CALIBRATION'
        metrics['alerts_on_declared_normal'] = metrics.pop('normal_false_alerts')
        metrics['alert_rate_eligible'] = metrics.pop('false_alert_rate_eligible')
        metrics.pop('false_alert_wilson_95_nominal', None)
        metrics.pop('confidence_interval_warning', None)
        metrics['connected_group_count'] = metrics.pop('independent_group_count')
    result['limitations'] += [
        'Normality and collection authorization are operator-declared, not independently reviewed.',
        'Protocol A does not establish independence across physical locations.',
        'Session membership is derived from the pinned quality report; synthetics do not increase independent sample count.',
    ]
    with output.open('x', encoding='utf-8') as f:
        json.dump(result, f, indent=2, allow_nan=False); f.write('\n')
    return {'status': result['status'], 'real_counts': result['real_counts'],
            'training_experimental_sessions': result['training_experimental_sessions'],
            'conditions': [{k: row[k] for k in ('algorithm','multiplier','real_training','synthetic_training','effective_multiplier')} for row in result['experiments']],
            'test_scored': False, 'release_allowed': False, 'output': str(output)}


@guarded('train')
def run_old(records, split_dir, **kwargs):
    require(sha256(records) == PINS['old_records'], 'Old records hash mismatch')
    require(load_json(split_dir/'development_assignments.json').get('source_sha256') == PINS['old_records'], 'Legacy split/source mismatch')
    require(kwargs['old_test'].resolve() == (split_dir/'test_normal_SEALED.json').resolve(), 'Legacy holdout path mismatch')
    return run_new(kwargs['dataset']/'records.jsonl', kwargs['dataset']/'splits', old_records=records, **kwargs)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for k in ('dataset','old-records','old-test','config','draft','declaration','output'):
        p.add_argument('--'+k, type=Path, required=True)
    p.add_argument('--exploratory-only', action='store_true', required=True)
    a=p.parse_args()
    try:
        dataset=a.dataset.resolve(strict=True); old=a.old_records.resolve(strict=True); out=a.output.resolve()
        require(old.name=='records.jsonl' and old.parent != dataset, 'Invalid original records path')
        require(a.old_test.resolve().parent == old.parent/'splits', 'Original holdout must accompany original records')
        require(not out.exists() and out.parent.is_dir() and dataset not in out.parents and old.parent not in out.parents, 'Output must be new and outside datasets')
        require(sha256(a.declaration) == PINS['declaration'], 'Submitted signed PDF hash mismatch')
        summary=run_old(old, old.parent/'splits', dataset=dataset, old_test=a.old_test, config=a.config,
                        draft=a.draft, declaration=a.declaration, output=out)
        print(json.dumps(summary, indent=2)); return 0
    except (ValueError, KeyError, TypeError, OSError, StopIteration) as e:
        print('BLOQUEADO:', e, file=sys.stderr); return 2

if __name__ == '__main__':
    raise SystemExit(main())
