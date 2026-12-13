"""Session purpose and descriptive protocol audit; never a ground-truth approval."""
from datetime import datetime

PURPOSES = frozenset({'PILOT', 'NORMAL_CAMPAIGN', 'CONTROLLED_LAB', 'LEGACY_UNCLASSIFIED'})
ASSEMBLY_PURPOSES = frozenset({'NORMAL_CAMPAIGN', 'CONTROLLED_LAB'})


def session_purpose(report):
    # Historical reports have no authenticated purpose. Never infer it from names.
    purpose = report.get('session_purpose', 'LEGACY_UNCLASSIFIED')
    if not isinstance(purpose, str) or purpose not in PURPOSES:
        raise ValueError('Invalid session purpose')
    return purpose


def protocol_review(report, acquisition_evidence):
    """Describe target completion and requested configuration; not actual RF timing."""
    counts = report['counts']
    target = report.get('target_scans')
    interval = report.get('planned_interval_seconds')
    if type(target) is not int or not 1 <= target <= 1000:
        raise ValueError('Invalid experimental scan target')
    if type(interval) is not int or not 120 <= interval <= 86400:
        raise ValueError('Invalid experimental interval')
    names = ('exported', 'total_scans', 'completed_scans', 'matched_scans',
             'failed_or_cancelled_scans', 'missing_scans', 'multiple_match_scans', 'pending_scans')
    if any(type(counts.get(name)) is not int or counts[name] < 0 for name in names):
        raise ValueError('Invalid experimental counts')
    matches = mismatches = unknown = 0
    times = []
    for entry in (acquisition_evidence or {}).values():
        cfg = entry['configuration']
        if cfg is None:
            unknown += 1
            continue
        if (cfg['source'] == 'PERIODIC' and cfg['periodic_enabled'] is True
                and cfg['configured_interface_matches'] is True
                and cfg['configured_interval_seconds'] == interval):
            matches += 1
        else:
            mismatches += 1
        times.append(datetime.fromisoformat(cfg['requested_at_utc'].replace('Z', '+00:00')))
    if acquisition_evidence is None:
        unknown = counts['exported']
    times.sort()
    gaps = [(b-a).total_seconds() for a,b in zip(times, times[1:])]
    deviations = []
    if counts['total_scans'] != target or counts['matched_scans'] != target:
        deviations.append('SCAN_TARGET_NOT_EXACTLY_MET')
    if any(counts[n] for n in ('failed_or_cancelled_scans', 'missing_scans', 'multiple_match_scans', 'pending_scans')):
        deviations.append('SCAN_FAILURE_OR_MISSING_OR_AMBIGUOUS')
    if mismatches:
        deviations.append('REQUEST_CONFIGURATION_MISMATCH')
    if unknown:
        deviations.append('REQUEST_CONFIGURATION_UNRECORDED')
    return {
        'status': 'REVIEW_REQUIRED' if deviations else 'DECLARED_PARAMETERS_MATCH_REVIEW_REQUIRED',
        'target_scans': target, 'planned_interval_seconds': interval,
        'total_scans': counts['total_scans'], 'matched_scans': counts['matched_scans'],
        'configuration_matches': matches, 'configuration_mismatches': mismatches,
        'configuration_unrecorded': unknown,
        'observed_request_gap_count': len(gaps),
        'observed_request_gap_min_seconds': min(gaps) if gaps else None,
        'observed_request_gap_max_seconds': max(gaps) if gaps else None,
        'deviations': deviations,
        'limitations': 'Gaps cover only exported target observations with recorded request timestamps; not exact scan cadence or RF reception time.',
    }
