"""R10.14: load only the exact locally frozen R10.13 candidate, never a release."""
import hashlib
import io
import json
import platform
import sys
from pathlib import Path
from .experimental_inference import ExperimentalModel, ExperimentalModelError, FEATURES
from .academic_runtime import candidate_directory

VERSION = '0.2.0-candidate'
INVENTORY = {
    'metadata.json': (2072, '787e499b9dc5e02b1c42382829f11cae14eed1f832199703bdc77d7ae25ed918'),
    'metrics.json': (318, '416974b6cf354fb49938cfde9856509323e23a76a28f53a542285ff321f90877'),
    'one_class_svm.joblib': (2159, 'c667a75aed34802ae8a2d089afba2710c01fae79929a78a53e5699ba960b124f'),
    'scaler.joblib': (639, '92e5821c5c1f25530b84ded306afcc5725537fcdeffc403a4bbee2c51f392488'),
    'thresholds.json': (45, '9531a56e9c319708abed1314ab055a9c79321ad77b45a594e33141c4b8834494'),
}
INVENTORY_HASH = '01e14eeac393f0917e790fb6b8e407890caa802f2ebc58beabbed6b9da0c353e'
THRESHOLD = 3.4316514739359705


def read_verified(directory: Path):
    if not directory.is_absolute() or directory.is_symlink() or not directory.is_dir() or getattr(directory,'is_junction',lambda:False)():
        raise ExperimentalModelError('EXPERIMENTAL_DIRECTORY_INVALID')
    root = directory.resolve()
    def read(name, maximum, digest, exact=None):
        path = root/name
        if path.is_symlink() or not path.is_file() or path.resolve().parent != root:
            raise ExperimentalModelError('EXPERIMENTAL_ARTIFACT_PATH_INVALID')
        with path.open('rb') as f:
            data = f.read(maximum+1)
        if len(data)>maximum or (exact is not None and len(data)!=exact) or hashlib.sha256(data).hexdigest()!=digest:
            raise ExperimentalModelError('EXPERIMENTAL_ARTIFACT_DIGEST_MISMATCH')
        return data
    inventory = json.loads(read('inventory.json',4096,INVENTORY_HASH))
    if inventory != {name:{'bytes':size,'sha256':digest} for name,(size,digest) in INVENTORY.items()}:
        raise ExperimentalModelError('EXPERIMENTAL_METADATA_INVALID')
    return {name:read(name,size,digest,size) for name,(size,digest) in INVENTORY.items()}


def load_candidate(directory: Path) -> ExperimentalModel:
    if getattr(sys,'frozen',False):
        embedded = candidate_directory()
        if embedded is None or directory != embedded:
            raise ExperimentalModelError('EXPERIMENTAL_DEVELOPMENT_ONLY')
    try:
        raw = read_verified(directory)
        metadata = json.loads(raw['metadata.json'])
        metrics = json.loads(raw['metrics.json'])
        threshold = json.loads(raw['thresholds.json'])
        if (metadata['version'] != VERSION or metadata['candidate_id'] != 'ETD-R10-OCSVM-1X'
                or metadata['schema'] != 'etd_r10_candidate_bundle_v1'
                or metadata['status'] != 'EXPLORATORY_ONLY_NOT_APPROVED'
                or metadata['features'] != list(FEATURES)
                or metadata['feature_profile'] != 'radio_frequency_v1'
                or metadata['algorithm'] != 'OneClassSVM'
                or metadata['hyperparameters'] != {'kernel':'rbf','gamma':'scale','nu':.05}
                or metadata['score'] != 'negative_decision_function'
                or metadata['scaler_fit_scope'] != 'REAL_TRAIN_ONLY'
                or metadata['threshold_rule'] != 'P95 higher; score > threshold'
                or any(metadata[k] is not False for k in ('test_scored','release_allowed','training_scientifically_approved','production_approved','independent_review','runtime_integration_allowed'))
                or threshold != {'one_class_svm':THRESHOLD}
                or metrics['threshold'] != THRESHOLD or metrics['support_vectors'] != 16
                or metrics['single_row_parity'] is not True or metrics['synthetic_training'] != 0
                or metrics['real_counts'] != {'reference':58,'train':262,'validation':72}):
            raise ExperimentalModelError('EXPERIMENTAL_METADATA_INVALID')
        import numpy as np
        import scipy, sklearn, joblib
        from sklearn.svm import OneClassSVM
        from sklearn.preprocessing import StandardScaler
        from sklearn.utils.validation import check_is_fitted
        if metadata['dependencies'] != {'python':platform.python_version(),'numpy':np.__version__,
            'scipy':scipy.__version__,'sklearn':sklearn.__version__,'joblib':joblib.__version__}:
            raise ExperimentalModelError('EXPERIMENTAL_DEPENDENCY_MISMATCH')
        # All bytes were verified against compile-time pins BEFORE deserialization.
        scaler = joblib.load(io.BytesIO(raw['scaler.joblib']))
        svm = joblib.load(io.BytesIO(raw['one_class_svm.joblib']))
        for obj, expected in ((scaler,StandardScaler),(svm,OneClassSVM)):
            if type(obj) is not expected:
                raise ExperimentalModelError('EXPERIMENTAL_MODEL_TYPE_INVALID')
            check_is_fitted(obj)
            if obj.n_features_in_ != len(FEATURES):
                raise ExperimentalModelError('EXPERIMENTAL_FEATURE_COUNT_INVALID')
        if (not np.isfinite(scaler.mean_).all() or not np.isfinite(scaler.scale_).all()
                or not (scaler.scale_>0).all() or svm.fit_status_!=0 or len(svm.support_vectors_)!=16
                or svm.kernel!='rbf' or svm.gamma!='scale' or svm.nu!=.05):
            raise ExperimentalModelError('EXPERIMENTAL_MODEL_TYPE_INVALID')
        return ExperimentalModel(scaler,{'one_class_svm':svm},threshold,VERSION)
    except ExperimentalModelError:
        raise
    except Exception as exc:
        raise ExperimentalModelError('EXPERIMENTAL_MODEL_LOAD_FAILED') from exc


def runtime_check(directory: Path) -> dict:
    """Numerical check on one artificial vector, not an evaluation of attacks."""
    import math
    model = load_candidate(directory)
    row = {'record_digest':'academic-smoke','environment_digest':'fixture','session_digest':'fixture',
           'rssi_dbm':-52,'channel':56,'frequency_mhz':5280,'quality_flags':[],'is_cached':False}
    result = model.analyze(row)
    if result['eligibility'] != 'ELIGIBLE' or result['scientific_approved'] or result['production_approved']:
        raise ExperimentalModelError('EXPERIMENTAL_RUNTIME_CHECK_FAILED')
    score = result['results']['one_class_svm']['score']
    if not math.isfinite(score):
        raise ExperimentalModelError('EXPERIMENTAL_RUNTIME_CHECK_FAILED')
    return {'scope':'PRIVATE_ACADEMIC_EVALUATION_ONLY','version':VERSION,
            'inventory_sha256':INVENTORY_HASH,'scientific_approved':False,
            'production_approved':False,'sealed_test_scored':False,
            'synthetic_fixture_score':score}
