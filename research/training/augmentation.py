"""R10.04: bounded discrete Gaussian RSSI jitter for training features only.

This is a pure experimental helper, not an approval gate or a runnable pipeline.
Call only through a validated R10 development or exploratory workflow.
Never serialize its synthetic rows as canonical scientific observations.
"""
from __future__ import annotations

import hashlib
import math
import random
from collections import Counter, defaultdict
from dataclasses import dataclass
from statistics import median

from research.features.extraction import extract_features

FEATURES = ('rssi_dbm', 'channel', 'frequency_mhz')
METHOD = 'r10_discrete_gaussian_within_session_v1'
MIN_GROUP_SIZE = 5
MAX_SIGMA_DBM = 3.0
MAX_DELTA_DBM = 3


@dataclass(frozen=True)
class TrainingFeature:
    feature_id: str
    source_record_digest: str
    origin: str
    values: tuple[float, float, float]
    delta_dbm: int
    sigma_dbm: float | None
    replica: int


@dataclass(frozen=True)
class AugmentedTraining:
    rows: tuple[TrainingFeature, ...]
    report: dict


def augment_training(records: list[dict], *, train_ids: set[str], excluded_ids: set[str],
                     multiplier: int = 1, seed: int = 42,
                     experimental_sessions: dict[str, str] | None = None) -> AugmentedTraining:
    """Generate feature-level rows from a caller-validated training fold.

    All canonical input IDs must equal train_ids; excluded_ids must contain every
    reference, validation and protected/quarantined ID. This helper cannot prove
    the caller's approval or completeness of these sets. No file access, model fit,
    approval changes or writes occur here.
    """
    if type(multiplier) is not int or multiplier not in (1, 2, 3, 4):
        raise ValueError('Multiplier must be 1, 2, 3 or 4')
    if type(seed) is not int or not 0 <= seed < 2**32:
        raise ValueError('Seed must be an unsigned 32-bit integer')
    if not train_ids or not excluded_ids or train_ids & excluded_ids:
        raise ValueError('Missing or overlapping train/excluded IDs')
    by_id = {r['record_digest']: r for r in records}
    if len(by_id) != len(records) or set(by_id) != train_ids:
        raise ValueError('Input records must match the complete training fold exactly')
    if experimental_sessions is not None:
        if set(experimental_sessions) != train_ids or not all(isinstance(v, str) and v for v in experimental_sessions.values()):
            raise ValueError('Experimental session mapping must cover exactly the training IDs')
    method = METHOD if experimental_sessions is None else 'r10_discrete_gaussian_within_experimental_session_v2'
    ordered = [by_id[k] for k in sorted(by_id)]
    eligible = []
    skipped = Counter()
    groups = defaultdict(list)
    for row in extract_features(ordered, 'radio_frequency_v1'):
        original = by_id[row.record_digest]
        if original.get('quality_flags') != [] or row.eligibility != 'ELIGIBLE':
            skipped['INELIGIBLE_REAL'] += 1
            continue
        v = tuple(row.values[k] for k in FEATURES)
        if not all(math.isfinite(x) for x in v):
            raise ValueError('Non-finite eligible features')
        # Keep the actual real baseline even if augmentation is not feasible.
        source = TrainingFeature(row.record_digest, row.record_digest, 'REAL', v, 0, None, 0)
        eligible.append(source)
        key = (original.get('environment_digest'), (original.get('session_digest') if experimental_sessions is None else experimental_sessions[row.record_digest]),
               original.get('ap_digest'), original.get('bssid_digest'), v[1], v[2])
        if all(key) and v[0].is_integer():
            groups[key].append(source)
        else:
            skipped['MISSING_GROUP_OR_NONINTEGER_RSSI'] += 1
    if not eligible:
        raise ValueError('No eligible real training observations')
    eligible.sort(key=lambda r: r.feature_id)
    real_ids = {r.feature_id for r in eligible}
    models = {}
    for group in groups.values():
        rssis = [r.values[0] for r in group]
        if len(rssis) < MIN_GROUP_SIZE:
            skipped['SMALL_GROUP'] += len(group)
            continue
        center = median(rssis)
        sigma = min(MAX_SIGMA_DBM, 1.4826 * median(abs(x-center) for x in rssis))
        if sigma <= 0:
            skipped['ZERO_ROBUST_DISPERSION'] += len(group)
            continue
        lo, hi = min(rssis), max(rssis)
        for row in group:
            rssi = row.values[0]
            deltas = [d for d in range(-MAX_DELTA_DBM, MAX_DELTA_DBM+1)
                      if d and abs(d) <= 3*sigma and lo <= rssi+d <= hi
                      and -140 <= rssi+d < 0]
            if not deltas:
                skipped['NO_ADMISSIBLE_NONZERO_DELTA'] += 1
                continue
            weights = [math.exp(-0.5*(d/sigma)**2) for d in deltas]
            models[row.feature_id] = (sigma, deltas, weights)
    rng = random.Random(seed)
    synthetic = []
    seen = set(real_ids) | excluded_ids
    # Round-major ordering gives identical first replicas for every multiplier.
    for replica in range(1, multiplier):
        for row in eligible:
            if row.feature_id not in models:
                continue
            sigma, deltas, weights = models[row.feature_id]
            delta = rng.choices(deltas, weights=weights, k=1)[0]
            identifier = 'synthetic:' + hashlib.sha256(
                f'{method}|{seed}|{row.feature_id}|{replica}'.encode()).hexdigest()
            if identifier in seen:
                raise ValueError('Synthetic ID collision')
            seen.add(identifier)
            synthetic.append(TrainingFeature(identifier, row.feature_id, 'SYNTHETIC',
                             (row.values[0]+delta, *row.values[1:]), delta, sigma, replica))
    real_values = {r.values for r in eligible}
    synthetic_values = {r.values for r in synthetic}
    return AugmentedTraining(tuple(eligible + synthetic), {
        'method': method, 'profile': 'radio_frequency_v1', 'features': list(FEATURES),
        'seed': seed, 'requested_multiplier': multiplier,
        'real_input': len(records), 'eligible_real': len(eligible),
        'augmentable_real': len(models), 'synthetic_count': len(synthetic),
        'total_training_features': len(eligible)+len(synthetic),
        'effective_multiplier': (len(eligible)+len(synthetic))/len(eligible),
        'distinct_synthetic_feature_vectors': len(synthetic_values),
        'synthetic_rows_matching_real_vector': sum(r.values in real_values for r in synthetic),
        'nonaugmentable_or_ineligible_reasons': dict(sorted(skipped.items())),
        'min_group_size': MIN_GROUP_SIZE, 'max_sigma_dbm': MAX_SIGMA_DBM,
        'max_delta_dbm': MAX_DELTA_DBM,
        'independent_real_count_unchanged': True,
        'approval_granted': False,
    })
