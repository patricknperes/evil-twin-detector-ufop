"""Read-only, fail-closed desktop inference over approved, pinned scientific releases.

The release loader never trains, mutates artifacts or trusts a pickle merely because
it resides in the data directory. Explicit local promotion and verified files are required.
"""
from __future__ import annotations

import hashlib
import io
import json
import logging
import math
import os
import platform
import re
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from evil_twin_contracts.models import (
    DetectionResult, DetectionStatus, EligibilityStatus, ModelManifest, Platform,
    TrustedReference, WifiObservation,
)

from research.features.extraction import extract_features, validate_frozen_policy
from research.features.scoring import score_frozen_row

from .db import Storage
from .models import AnalysisResultRow, AnalysisPerformanceRow, LocalScan, WifiObservationRow
from .repositories import AnalysisRepository, ObservationRepository, ReferenceRepository, ScanRepository
from .observability import add_eligible_alert

LOGGER = logging.getLogger(__name__)
from .runtime_resources import embedded_resource
from .production_model import frozen_bundle, frozen_anchor, verify_bundle

SCHEMA_FILE = embedded_resource('research/features/feature_schema.json', Path(__file__).resolve().parents[4] / 'research' / 'features' / 'feature_schema.json')
PIN_FILE = 'model_release_pin.json'
MAX_SCAN_OBSERVATIONS = 2000
_SHA = re.compile(r'^[a-f0-9]{64}$')


class ModelGateError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class ModelState(BaseModel):
    model_config = ConfigDict(extra='forbid')
    available: bool
    reason_code: str | None
    model_id: str | None = None
    model_version: str | None = None
    feature_schema_version: str | None = None
    artifact_sha256: str | None = None
    threshold: float | None = None


class AnalysisPage(BaseModel):
    model_config = ConfigDict(extra='forbid')
    items: list[DetectionResult]
    total: int = Field(ge=0)
    limit: int = Field(ge=1, le=100)
    offset: int = Field(ge=0)


class AnalysisRunSummary(BaseModel):
    model_config = ConfigDict(extra='forbid')
    scan_id: UUID
    recorded: int = Field(ge=0)
    skipped_existing: int = Field(ge=0)
    model_state: ModelState


@dataclass(frozen=True)
class FrozenModel:
    manifest: ModelManifest
    feature_names: tuple[str, ...]
    profile: str
    estimator: Any
    scaler: Any
    manifest_sha256: str
    verified_frequency_band: str | None = None

    def score(self, values: dict[str, float]) -> float:
        try:
            return score_frozen_row(self.estimator, self.scaler, [values[name] for name in self.feature_names])
        except ValueError as exc:
            raise ModelGateError('INVALID_MODEL_SCORE') from exc



def sha256(path: Path) -> str:
    hasher = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            hasher.update(chunk)
    return hasher.hexdigest()


def _json(path: Path) -> dict:
    try:
        value = json.loads(path.read_text(encoding='utf-8'))
        if not isinstance(value, dict):
            raise ValueError('not object')
        return value
    except (OSError, ValueError, UnicodeError) as exc:
        raise ModelGateError('INVALID_MODEL_METADATA') from exc


def _check_path(path: Path, root: Path) -> None:
    # Pin files and artifacts must be regular local files; never traverse symlinks.
    if path.is_symlink() or not path.is_file() or path.parent.resolve() != root.resolve():
        raise ModelGateError('UNSAFE_RELEASE_PATH')
    if path.stat().st_size > 100 * 1024 * 1024:
        raise ModelGateError('UNSAFE_RELEASE_SIZE')


def _desktop_platform() -> Platform:
    return Platform.WINDOWS if platform.system() == 'Windows' else Platform.LINUX


def validate_release_for_promotion(release: Path, expected_manifest_sha256: str, *,
                                   runtime_platform: Platform | None = None, production_verified: bool = False) -> tuple[ModelManifest, tuple[str, ...], str]:
    """Strict validation before *any* joblib deserialization.

    Pinning is a local explicit decision, not proof of scientific validity. It is
    forbidden to promote Fase 04's UNVALIDATED artifacts as if tested.
    """
    if not _SHA.fullmatch(expected_manifest_sha256):
        raise ModelGateError('INVALID_EXPECTED_DIGEST')
    if release.is_symlink() or not release.is_dir():
        raise ModelGateError('UNSAFE_RELEASE_PATH')
    root = release.resolve()
    names = ('model_manifest.json', 'scientific_provenance.json', 'feature_schema.json',
             'model.joblib', 'scaler.joblib')
    for name in names:
        _check_path(root / name, root)
    manifest_path = root / 'model_manifest.json'
    manifest_bytes = manifest_path.read_bytes()
    if hashlib.sha256(manifest_bytes).hexdigest() != expected_manifest_sha256:
        raise ModelGateError('MODEL_MANIFEST_DIGEST_MISMATCH')
    try:
        manifest = ModelManifest.model_validate_json(manifest_bytes)
    except ValueError as exc:
        raise ModelGateError('INCOMPATIBLE_MODEL_MANIFEST') from exc
    if manifest.algorithm not in {'OneClassSVM', 'IsolationForest'}:
        raise ModelGateError('UNSUPPORTED_MODEL_ALGORITHM')
    if manifest.scaler_sha256 is None:
        raise ModelGateError('SCALER_REQUIRED')
    if sha256(root / 'model.joblib') != manifest.model_sha256 or sha256(root / 'scaler.joblib') != manifest.scaler_sha256:
        raise ModelGateError('MODEL_ARTIFACT_DIGEST_MISMATCH')
    raw_schema = _json(root / 'feature_schema.json')
    expected_schema = _json(SCHEMA_FILE)
    if raw_schema != expected_schema:
        raise ModelGateError('INCOMPATIBLE_FEATURE_SCHEMA')
    provenance = _json(root / 'scientific_provenance.json')
    try:
        validate_frozen_policy(json.loads(manifest_bytes), provenance, expected_schema)
    except ValueError as exc:
        raise ModelGateError('INCOMPATIBLE_ELIGIBILITY_POLICY') from exc
    if provenance.get('feature_schema_sha256') != sha256(root / 'feature_schema.json'):
        raise ModelGateError('FEATURE_SCHEMA_DIGEST_MISMATCH')
    if provenance.get('development_split_sha256') != manifest.split_plan_sha256:
        raise ModelGateError('SPLIT_PROVENANCE_MISMATCH')
    if provenance.get('sealed_test_status') != 'NOT_OPENED':
        # The phase-04 reproducible design reserves an independent normal test.
        # Later protocol versions need a separately documented compatible gate.
        raise ModelGateError('INCOMPATIBLE_TEST_PROVENANCE')
    parts = manifest.feature_schema_version.split('/')
    if len(parts) != 3 or parts[0] != expected_schema['schema_version']:
        raise ModelGateError('INCOMPATIBLE_FEATURE_SCHEMA')
    profile = parts[1]
    if profile not in expected_schema['profiles']:
        raise ModelGateError('UNSUPPORTED_FEATURE_PROFILE')
    candidate_features = expected_schema['profiles'][profile]['features']
    names = provenance.get('selected_features')
    if (not isinstance(names, list) or len(names) < 2 or len(names) != len(set(names))
            or not all(isinstance(x, str) and x in candidate_features for x in names)
            or (parts[2] != 'full' and parts[2] != 'without_' + next((x for x in candidate_features if x not in names), ''))
            or (parts[2] == 'full' and names != candidate_features)
            or (parts[2] != 'full' and (len(names) != len(candidate_features) - 1 or
                 names != [x for x in candidate_features if x != parts[2][8:]]))):
        raise ModelGateError('FEATURE_ORDER_OR_VARIANT_MISMATCH')
    if not math.isfinite(manifest.threshold):
        raise ModelGateError('INVALID_MODEL_THRESHOLD')
    target = runtime_platform or _desktop_platform()
    if target is Platform.ANDROID:
        raise ModelGateError('DESKTOP_ONLY_RELEASE')
    # A scientific release remains unavailable until desktop compatibility was
    # externally verified and the release was explicitly updated and re-pinned.
    if manifest.runtime_compatibility.get(target) != 'SUPPORTED_VERIFIED':
        raise ModelGateError('DESKTOP_INFERENCE_NOT_VALIDATED')
    if 'etd_local_scientific_sessions_v1' in manifest.dataset_manifest_ids and not production_verified:
        from .science_promotion import verify_evidence
        try:
            verify_evidence(root, _json(manifest_path), target.value)
        except (ValueError, OSError, TypeError, KeyError) as exc:
            raise ModelGateError('LOCAL_SCIENTIFIC_REVIEW_REQUIRED') from exc
    return manifest, tuple(names), profile


class ModelLoader:
    def __init__(self, data_dir: Path):
        self.data_dir = data_dir
        self._loaded: FrozenModel | None = None
        self._state = ModelState(available=False, reason_code='MODEL_NOT_ACTIVATED')
        self.reload()

    @property
    def state(self) -> ModelState:
        return self._state.model_copy()

    @property
    def loaded(self) -> FrozenModel | None:
        return self._loaded

    def reload(self) -> ModelState:
        self._loaded = None
        pin_path = self.data_dir / PIN_FILE
        bundle = frozen_bundle()
        if (bundle is None and not pin_path.exists()) or (bundle is not None and not bundle.exists()):
            self._state = ModelState(available=False, reason_code='MODEL_NOT_ACTIVATED')
            return self.state
        try:
            if bundle is not None:
                # Only installer resources are trusted in the frozen runtime.
                release_dir = bundle
                try:
                    manifest_digest = verify_bundle(bundle, frozen_anchor())
                except (OSError, ValueError, TypeError, KeyError, ImportError) as exc:
                    raise ModelGateError('PRODUCTION_INVENTORY_INVALID') from exc
            else:
                if pin_path.is_symlink():
                    raise ModelGateError('UNSAFE_RELEASE_PATH')
                pin = _json(pin_path)
                if set(pin) != {'release_dir', 'manifest_sha256'}:
                    raise ModelGateError('INVALID_MODEL_PIN')
                raw_path = pin['release_dir']
                if not isinstance(raw_path, str) or not Path(raw_path).is_absolute():
                    raise ModelGateError('INVALID_MODEL_PIN')
                release_dir = Path(raw_path)
                manifest_digest = pin['manifest_sha256']
            manifest, names, profile = validate_release_for_promotion(release_dir, manifest_digest,
                                                                       production_verified=bundle is not None)
            try:
                import joblib
                import sklearn
                import numpy as np
            except ImportError as exc:
                raise ModelGateError('MODEL_DEPENDENCIES_MISSING') from exc
            provenance = _json(release_dir / 'scientific_provenance.json')
            packages = provenance.get('packages', {})
            if packages.get('scikit-learn') != sklearn.__version__ or packages.get('numpy') != np.__version__:
                raise ModelGateError('MODEL_RUNTIME_VERSION_MISMATCH')
            # joblib uses pickle: this step is *only* reached for locally approved,
            # pinned and checksum-verified releases. Never accept uploads here.
            try:
                # Load the exact verified bytes, closing the usual hash-check / file-replace race.
                model_bytes = (release_dir / 'model.joblib').read_bytes()
                scaler_bytes = (release_dir / 'scaler.joblib').read_bytes()
                if (hashlib.sha256(model_bytes).hexdigest() != manifest.model_sha256 or
                        hashlib.sha256(scaler_bytes).hexdigest() != manifest.scaler_sha256):
                    raise ModelGateError('MODEL_ARTIFACT_DIGEST_MISMATCH')
                estimator = joblib.load(io.BytesIO(model_bytes))
                scaler = joblib.load(io.BytesIO(scaler_bytes))
            except ModelGateError:
                raise
            except Exception as exc:
                raise ModelGateError('MODEL_DESERIALIZATION_FAILURE') from exc
            from sklearn.ensemble import IsolationForest
            from sklearn.preprocessing import StandardScaler
            from sklearn.svm import OneClassSVM
            expected_type = OneClassSVM if manifest.algorithm == 'OneClassSVM' else IsolationForest
            if type(estimator) is not expected_type or type(scaler) is not StandardScaler:
                raise ModelGateError('UNEXPECTED_MODEL_TYPE')
            if getattr(estimator, 'n_features_in_', None) != len(names) or getattr(scaler, 'n_features_in_', None) != len(names):
                raise ModelGateError('MODEL_FEATURE_COUNT_MISMATCH')
            self._loaded = FrozenModel(manifest, names, profile, estimator, scaler, manifest_digest,
                                       provenance.get("verified_frequency_band"))
            self._state = ModelState(available=True, reason_code=None, model_id=manifest.model_id,
                                     model_version=manifest.model_version,
                                     feature_schema_version=manifest.feature_schema_version,
                                     artifact_sha256=manifest.model_sha256, threshold=manifest.threshold)
        except (ModelGateError, OSError, KeyError, TypeError) as exc:
            code = exc.code if isinstance(exc, ModelGateError) else 'INVALID_MODEL_PIN'
            LOGGER.warning('Model not activated: %s', code)
            self._state = ModelState(available=False, reason_code=code)
        return self.state


def _normalize_bssid(value: str) -> str:
    return value.replace('-', ':').strip().upper()


def evidence_for(observation: WifiObservation, reference: TrustedReference | None) -> list[str]:
    if reference is None:
        return ['UNKNOWN_NETWORK'] if observation.ssid else ['SSID_UNAVAILABLE']
    evidence = []
    if observation.bssid and _normalize_bssid(observation.bssid) not in {
            _normalize_bssid(v) for v in reference.allowed_bssids}:
        evidence.append('BSSID_NOT_IN_APPROVED_REFERENCE')
    if observation.security_protocol and reference.expected_security and observation.security_protocol.strip().upper() not in {
            item.strip().upper() for item in reference.expected_security}:
        evidence.append('SECURITY_DIFFERS_FROM_APPROVED_REFERENCE')
    return evidence


def _canonical_observation(record: WifiObservation) -> dict:
    """Adapt desktop observations to the shared feature contract, in memory only."""
    flags = dict(record.availability_flags)
    if "signal_dbm" in flags:
        flags["rssi_dbm"] = flags["signal_dbm"]
    return {
        "dataset_id": "DESKTOP_RUNTIME", "record_digest": str(record.observation_id),
        "environment_digest": f"{record.platform.value}:{record.interface_id}",
        "session_digest": str(record.scan_id), "observed_at_utc": record.captured_at_utc.isoformat(),
        "ssid_digest": record.ssid, "bssid_digest": _normalize_bssid(record.bssid) if record.bssid else None,
        "rssi_dbm": record.signal_dbm, "channel": record.channel, "frequency_mhz": record.frequency_mhz,
        "security_protocol": record.security_protocol, "availability_flags": flags,
        "quality_flags": record.quality_flags, "is_cached": record.is_cached,
    }


def _extract(observation: WifiObservation, peers: list[WifiObservation], release: FrozenModel, *,
             atomic_verified: bool) -> tuple[dict[str, float | None], dict[str, str], EligibilityStatus]:
    schema = _json(SCHEMA_FILE)
    profile = schema['profiles'][release.profile]
    if profile['requires_verified_atomic_scan'] and not atomic_verified:
        return {}, {'atomic_scan': 'ATOMIC_SCAN_NOT_CONFIRMED'}, EligibilityStatus.INSUFFICIENT_CONTEXT
    band = getattr(release, 'verified_frequency_band', None)
    if profile['requires_verified_band'] and band not in ('2.4', '5', '6'):
        return {}, {'frequency_mhz': 'BAND_UNVERIFIED'}, EligibilityStatus.INSUFFICIENT_CONTEXT
    records = peers if profile['requires_verified_atomic_scan'] else [observation]
    rows = extract_features([_canonical_observation(record) for record in records], release.profile,
                            atomic_scan_verified=atomic_verified, verified_frequency_band=band, schema=schema)
    row = next((item for item in rows if item.record_digest == str(observation.observation_id)), None)
    if row is None:
        raise ModelGateError('OBSERVATION_NOT_IN_SCAN')
    # Eligibility always covers the full profile, even for an ablated model.
    values = {name: row.values.get(name) for name in release.feature_names}
    return values, row.missing_reasons, EligibilityStatus(row.eligibility)


def _atomic_context_verified(records: list[WifiObservation]) -> bool:
    # No current desktop collector certifies simultaneous capture of the complete context.
    return False


class InferenceEngine:
    def __init__(self, storage: Storage, data_dir: Path):
        self.storage = storage
        self.loader = ModelLoader(data_dir)

    def state(self) -> ModelState:
        return self.loader.state

    def analyze_scan(self, scan_id: UUID) -> AnalysisRunSummary:
        with self.storage.session() as db:
            scan = ScanRepository(db).get(scan_id)
            if scan is None:
                raise LookupError('SCAN_NOT_FOUND')
            if scan.status.value != 'COMPLETED':
                raise ValueError('SCAN_NOT_COMPLETED')
            observations = db.scalars(select(WifiObservationRow).where(
                WifiObservationRow.scan_id == str(scan_id)).order_by(WifiObservationRow.observation_id)
            ).all()
            if len(observations) > MAX_SCAN_OBSERVATIONS:
                raise ValueError('SCAN_EXCEEDS_ANALYSIS_LIMIT')
            records = [WifiObservation.model_validate({k: getattr(row, k)
                        for k in WifiObservation.model_fields}) for row in observations]
            existing = set(db.scalars(select(AnalysisResultRow.observation_id).where(
                AnalysisResultRow.observation_id.in_([str(r.observation_id) for r in records]),
                AnalysisResultRow.origin == 'LIVE_SCAN'
            )).all()) if records else set()
            atomic_verified = _atomic_context_verified(records)
            engine_state = self.loader.state
            release = self.loader.loaded
            count = 0
            for record in records:
                item_started = time.perf_counter()
                if str(record.observation_id) in existing:
                    continue  # No automatic rewriting/duplicate scoring of old observations.
                context_id = f'{record.platform.value}:{record.interface_id}'
                reference = ReferenceRepository(db).active_for(context_id, record.ssid) if record.ssid else None
                evidence = evidence_for(record, reference)
                status = DetectionStatus.CONTEXTO_INSUFICIENTE
                eligibility = EligibilityStatus.INSUFFICIENT_CONTEXT
                score = None
                features_ms: float | None = None
                inference_ms: float | None = None
                values: dict[str, float | None] = {}
                model = release.manifest if release else None
                reason = None
                if release is None:
                    reason = engine_state.reason_code or 'MODEL_UNAVAILABLE'
                elif reference is None:
                    reason = 'APPROVED_REFERENCE_NOT_FOUND'
                elif not reference.frozen:
                    reason = 'REFERENCE_NOT_FROZEN'
                else:
                    try:
                        features_started = time.perf_counter()
                        try:
                            values, missing, eligibility = _extract(record, records, release,
                                                                     atomic_verified=atomic_verified)
                        finally:
                            features_ms = (time.perf_counter() - features_started) * 1000
                        if eligibility == EligibilityStatus.ELIGIBLE:
                            inference_started = time.perf_counter()
                            try:
                                score = release.score(values)  # no model mutation or calibration
                            finally:
                                inference_ms = (time.perf_counter() - inference_started) * 1000
                            status = DetectionStatus.SUSPEITA if score > model.threshold else DetectionStatus.SEM_ANOMALIA
                        else:
                            reason = next(iter(missing.values()), eligibility.value)
                    except ModelGateError as exc:
                        status, eligibility, reason = (DetectionStatus.ERRO,
                                                       EligibilityStatus.INCOMPATIBLE_SCHEMA, exc.code)
                    except Exception as exc:
                        LOGGER.warning('Inference exception for observation: %s', type(exc).__name__)
                        status, eligibility, reason = (DetectionStatus.ERRO,
                                                       EligibilityStatus.INCOMPATIBLE_SCHEMA, 'INFERENCE_FAILED')
                if reason:
                    evidence.append(reason)
                explanation = {
                    DetectionStatus.SEM_ANOMALIA: 'Sem desvio acima do limiar neste modelo; não comprova legitimidade.',
                    DetectionStatus.SUSPEITA: 'Desvio estatístico acima do limiar; não confirma ataque Evil Twin.',
                    DetectionStatus.CONTEXTO_INSUFICIENTE: 'Análise inconclusiva por falta de contexto ou modelo validado.',
                    DetectionStatus.ERRO: 'A análise não foi concluída devido a erro técnico.',
                }[status]
                result = DetectionResult(
                    analysis_id=uuid4(), observation_id=record.observation_id,
                    reference_id=reference.reference_id if reference else None,
                    analyzed_at_utc=datetime.now(timezone.utc), origin='LIVE_SCAN',
                    status=status, eligibility=eligibility, anomaly_score=score,
                    threshold=model.threshold if score is not None and model else None,
                    model_id=model.model_id if model else None,
                    model_version=model.model_version if model else None,
                    artifact_sha256=model.model_sha256 if model else None,
                    feature_values=values, evidence_codes=evidence,
                    explanation=explanation, processing_ms=max(0.0, (time.perf_counter() - item_started)*1000),
                )
                AnalysisRepository(db).stage(result)
                # Flush the parent row before timing/alert rows with foreign keys.
                db.flush()
                db.add(AnalysisPerformanceRow(
                    analysis_id=str(result.analysis_id),
                    feature_duration_ms=features_ms, inference_duration_ms=inference_ms,
                    metric_version='phase11'))
                add_eligible_alert(db, result, record, cached=record.is_cached is not False)
                count += 1
            db.commit()  # append-only batch, atomic; no scores if not eligible
            return AnalysisRunSummary(scan_id=scan_id, recorded=count,
                                      skipped_existing=len(existing), model_state=engine_state)
