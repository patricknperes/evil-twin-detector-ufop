"""Local development-only inference for the pinned exploratory ETD v0.1.

Not a scientific release loader. No database writes, registration or official
alerts. Callers must enforce the existing administrator grant policy.
"""
from __future__ import annotations

import hashlib
import io
import json
import math
import platform
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from research.features.extraction import extract_features
from research.features.scoring import score_frozen_row

VERSION = '0.1.0'
PROFILE = 'radio_frequency_v1'
FEATURES = ('rssi_dbm', 'channel', 'frequency_mhz')
ALGORITHMS = ('one_class_svm', 'isolation_forest')
# Local operator supplied these digests from the previously generated files.
# A new model version requires a new, explicitly reviewed inventory.
_INVENTORY = {
    'isolation_forest.joblib': (1061053, '73f87e2bc24ed5052e5c8bc4d90fc9287f2ef0f873e0f90ef5b9c55d1ef7719e'),
    'metadata.json': (2356, 'bc322d0091c3cf165626560f6d4ed1ac8c87e3913d3d09c5b6bbfbaae1639c4a'),
    'metrics.json': (747, 'ae025d309f526cac0d200a8c2d40a0e37c54620d84515e582ceede37ebfdf033'),
    'one_class_svm.joblib': (1855, '920e85f75a50c5e4b437135ae20d12d0ae228708374036457c3a159ad8066c6c'),
    'scaler.joblib': (639, '1044ecaa5c3aa70bb073738277397056056e8a31f18452f2b37e191e5d5bd5e3'),
    'thresholds.json': (85, '940186cf2789f288ea33374973a1acfc07f4539deda2b20518a2a138aadf93d2'),
}


class ExperimentalModelError(Exception):
    """Fail closed; the caller can expose only the stable error code."""


def _read_verified(directory: Path) -> dict[str, bytes]:
    if not directory.is_absolute() or directory.is_symlink() or not directory.is_dir():
        raise ExperimentalModelError('EXPERIMENTAL_DIRECTORY_INVALID')
    if getattr(directory, 'is_junction', lambda: False)():
        raise ExperimentalModelError('EXPERIMENTAL_DIRECTORY_INVALID')
    root = directory.resolve()
    result = {}
    for name, (size, digest) in _INVENTORY.items():
        path = root / name
        if path.is_symlink() or not path.is_file() or path.resolve().parent != root:
            raise ExperimentalModelError('EXPERIMENTAL_ARTIFACT_PATH_INVALID')
        with path.open('rb') as stream:
            raw = stream.read(size + 1)
        if len(raw) != size or hashlib.sha256(raw).hexdigest() != digest:
            raise ExperimentalModelError('EXPERIMENTAL_ARTIFACT_DIGEST_MISMATCH')
        result[name] = raw
    return result


def _object(raw: bytes) -> dict:
    value = json.loads(raw)
    if not isinstance(value, dict):
        raise ExperimentalModelError('EXPERIMENTAL_METADATA_INVALID')
    return value


@dataclass(frozen=True)
class ExperimentalModel:
    scaler: Any
    estimators: dict[str, Any]
    thresholds: dict[str, float]
    version: str = VERSION

    def status(self) -> dict:
        return {'mode': 'EXPLORATORY', 'version': self.version,
                'feature_profile': PROFILE, 'features': list(FEATURES),
                'scientific_approved': False, 'production_approved': False,
                'thresholds': dict(self.thresholds)}

    def analyze(self, canonical: dict) -> dict:
        """Score a canonical observation, without creating an official alert."""
        row = extract_features([canonical], PROFILE, atomic_scan_verified=False)[0]
        result = {**self.status(), 'eligibility': row.eligibility,
                  'missing_reasons': dict(row.missing_reasons), 'results': {}}
        if row.eligibility != 'ELIGIBLE':
            return result
        vector = [row.values[name] for name in FEATURES]
        for name in self.estimators:
            try:
                score = score_frozen_row(self.estimators[name], self.scaler, vector)
            except (ValueError, TypeError, RuntimeError) as exc:
                raise ExperimentalModelError('EXPERIMENTAL_SCORE_INVALID') from exc
            threshold = self.thresholds[name]
            result['results'][name] = {
                'score': score, 'threshold': threshold,
                'state': 'ANOMALY_INDICATION' if score > threshold else 'NO_ALERT',
            }
        return result


def load_experimental_model(directory: Path) -> ExperimentalModel:
    """Load only the operator-pinned v0.1 bytes in a development process.

    The directory must come from local developer configuration, never an HTTP
    request. Verify every file before loading any executable serialization.
    """
    if getattr(sys, 'frozen', False):
        raise ExperimentalModelError('EXPERIMENTAL_DEVELOPMENT_ONLY')
    try:
        raw = _read_verified(Path(directory))
        metadata = _object(raw['metadata.json'])
        thresholds = _object(raw['thresholds.json'])
        metrics = _object(raw['metrics.json'])
        if (metadata.get('version') != VERSION
                or metadata.get('experiment_type') != 'EXPLORATORY'
                or metadata.get('experimental_group') != 'EDIFICIO_01'
                or metadata.get('independent_groups') != 1
                or any(metadata.get(key) is not False for key in (
                    'training_approved', 'production_approved', 'normality_verified', 'sealed_test_used'))
                or metadata.get('feature_profile') != PROFILE
                or metadata.get('features') != list(FEATURES)
                or metadata.get('calibration') != {'method': 'P95', 'quantile_method': 'higher',
                                                    'alert_rule': 'score > threshold'}):
            raise ExperimentalModelError('EXPERIMENTAL_METADATA_INVALID')
        if set(thresholds) != set(ALGORITHMS) or set(metrics) != set(ALGORITHMS):
            raise ExperimentalModelError('EXPERIMENTAL_METADATA_INVALID')
        for name in ALGORITHMS:
            value = thresholds[name]
            if type(value) not in (int, float) or not math.isfinite(value):
                raise ExperimentalModelError('EXPERIMENTAL_THRESHOLD_INVALID')
        import joblib
        import numpy as np
        import scipy
        import sklearn
        from sklearn.ensemble import IsolationForest
        from sklearn.preprocessing import StandardScaler
        from sklearn.svm import OneClassSVM
        from sklearn.utils.validation import check_is_fitted
        versions = {'python': platform.python_version(), 'numpy': np.__version__,
                    'scipy': scipy.__version__, 'scikit_learn': sklearn.__version__,
                    'joblib': joblib.__version__}
        if metadata.get('dependencies') != versions:
            raise ExperimentalModelError('EXPERIMENTAL_DEPENDENCY_MISMATCH')
        # Deserialize the exact in-memory bytes that were verified above.
        scaler = joblib.load(io.BytesIO(raw['scaler.joblib']))
        estimators = {name: joblib.load(io.BytesIO(raw[name + '.joblib'])) for name in ALGORITHMS}
        for obj, expected in ((scaler, StandardScaler),
                              (estimators['one_class_svm'], OneClassSVM),
                              (estimators['isolation_forest'], IsolationForest)):
            if type(obj) is not expected:
                raise ExperimentalModelError('EXPERIMENTAL_MODEL_TYPE_INVALID')
            check_is_fitted(obj)
            if obj.n_features_in_ != len(FEATURES):
                raise ExperimentalModelError('EXPERIMENTAL_FEATURE_COUNT_INVALID')
        if not (np.isfinite(scaler.mean_).all() and np.isfinite(scaler.scale_).all()
                and (scaler.scale_ > 0).all()):
            raise ExperimentalModelError('EXPERIMENTAL_SCALER_INVALID')
        return ExperimentalModel(scaler, estimators, {k: float(v) for k, v in thresholds.items()})
    except ExperimentalModelError:
        raise
    except Exception as exc:
        raise ExperimentalModelError('EXPERIMENTAL_MODEL_LOAD_FAILED') from exc
