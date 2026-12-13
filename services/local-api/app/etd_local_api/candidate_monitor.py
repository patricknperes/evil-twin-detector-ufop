"""Explicitly authorized, page-driven candidate polling.
Process completed scans in completion order, one per poll, not only the newest.
No scheduler, official results, publication, or retraining. Caller holds model lock.
"""
from datetime import datetime, timezone
from time import monotonic
from uuid import UUID, uuid4
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select, func
from . import experimental_candidate, experimental_monitor
from .experimental_inference import ExperimentalModelError
from .models import ExperimentalResultRow, LocalScan
from .repositories import ScanRepository, ObservationRepository

LEASE_SECONDS = 60

class Strict(BaseModel):
    model_config = ConfigDict(extra='forbid')

class StartInput(Strict):
    interface_id: str = Field(min_length=1, max_length=128)
    confirmation: Literal['AUTHORIZED_EXPERIMENTAL_PERIODIC']

class TokenInput(Strict):
    token: UUID

class Activation(Strict):
    token: UUID
    started_at_utc: datetime

class Snapshot(Strict):
    scan_id: UUID
    finished_at_utc: datetime
    version: Literal['0.2.0-candidate'] = experimental_candidate.VERSION
    total: int = Field(ge=0)
    newly_analyzed: int = Field(ge=0)
    already_recorded: int = Field(ge=0)
    skipped_unauthorized: int = Field(ge=0)
    eligible: int = Field(ge=0)
    indications: int = Field(ge=0)


def require_candidate(state):
    model = state.experimental_model
    if model is None:
        raise ExperimentalModelError('EXPERIMENTAL_MODEL_NOT_LOADED')
    if not state.experimental_candidate_directory or model.version != experimental_candidate.VERSION or state.experimental_shared:
        raise ExperimentalModelError('EXPERIMENTAL_CANDIDATE_REQUIRED')
    return model


def start(state, interface_id):
    require_candidate(state)
    activation = Activation(token=uuid4(), started_at_utc=datetime.now(timezone.utc))
    state.candidate_monitor = (activation, interface_id, monotonic() + LEASE_SECONDS, None, None)
    return activation


def stop(state, token):
    current = state.candidate_monitor
    if current is not None and current[0].token == token:
        state.candidate_monitor = None
    return {'stopped': True}


def poll(state, db, token):
    model = require_candidate(state)
    current = state.candidate_monitor
    if current is None or current[0].token != token:
        raise ExperimentalModelError('EXPERIMENTAL_MONITOR_INACTIVE')
    activation, interface_id, expires, last_finished, last_id = current
    if monotonic() >= expires:
        state.candidate_monitor = None
        raise ExperimentalModelError('EXPERIMENTAL_MONITOR_INACTIVE')
    state.candidate_monitor = (activation, interface_id, monotonic() + LEASE_SECONDS, last_finished, last_id)
    # UTC ISO timestamps are written with offsets by the repository. Use SQLite's
    # timestamp conversion for comparisons, plus scan_id as deterministic tie-breaker.
    from sqlalchemy import and_, or_
    finished = func.julianday(LocalScan.finished_at_utc)
    requested = func.julianday(LocalScan.requested_at_utc)
    query = select(LocalScan.scan_id).where(
        LocalScan.interface_id == interface_id, LocalScan.status == 'COMPLETED',
        LocalScan.source == 'PERIODIC', LocalScan.finished_at_utc.is_not(None),
        requested >= func.julianday(activation.started_at_utc.isoformat()),
    )
    if last_finished is not None:
        cursor = func.julianday(last_finished.isoformat())
        query = query.where(or_(finished > cursor, and_(finished == cursor, LocalScan.scan_id > last_id)))
    repo_scans = ScanRepository(db)
    scan = None
    # SQLite's julianday rounds sub-millisecond timestamps. Verify exact UTC
    # before selecting the oldest eligible row so a pre-activation scan cannot stall us.
    for scan_id in db.scalars(query.order_by(finished, LocalScan.scan_id)):
        item = repo_scans.get(UUID(scan_id))
        if item is not None and item.finished_at_utc is not None and item.requested_at_utc >= activation.started_at_utc:
            scan = item
            break
    if scan is None and last_id is not None:
        # Refresh the last snapshot, including current authorization and deduplication.
        scan = repo_scans.get(UUID(last_id))
    if scan is None or scan.finished_at_utc is None or scan.requested_at_utc < activation.started_at_utc:
        return None
    new = existing = skipped = eligible = indications = offset = 0
    repo = ObservationRepository(db)
    while True:
        observations, total = repo.page(limit=100, offset=offset, scan_id=scan.scan_id)
        for obs in observations:
            # Authorization is checked before even reusing a previous result.
            if not experimental_monitor.authorized(db, obs):
                skipped += 1
                continue
            row = db.get(ExperimentalResultRow, (str(obs.observation_id), model.version))
            if row is None:
                result = experimental_monitor.analyze_one(db, model, obs)
                new += 1
            else:
                result = row.payload
                existing += 1
            if result['eligibility'] == 'ELIGIBLE':
                eligible += 1
                if result['results']['one_class_svm']['state'] == 'ANOMALY_INDICATION':
                    indications += 1
        offset += len(observations)
        if not observations or offset >= total:
            break
    db.commit()
    # Advance only after all result rows were committed successfully.
    state.candidate_monitor = (activation, interface_id, monotonic() + LEASE_SECONDS, scan.finished_at_utc, str(scan.scan_id))
    return Snapshot(scan_id=scan.scan_id, finished_at_utc=scan.finished_at_utc,
        total=new+existing+skipped, newly_analyzed=new, already_recorded=existing,
        skipped_unauthorized=skipped, eligible=eligible, indications=indications)
