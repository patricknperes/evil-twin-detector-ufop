"""Operator-declared collection sessions over existing local PERIODIC scans.

Metadata and observed progress are not ground truth, training approval, or an
export. No scan configuration, observation, reference or model is modified.
"""
import hashlib
import json
from datetime import datetime, timezone
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from .scientific_export import export_state, ScienceExportError
from .models import DeviceSetting, LocalScan, WifiObservationRow, ScientificEnvironment, ScientificAccessPoint, ScientificSession

PREFIX = '/api/v1/science'
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Note = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]


class Strict(BaseModel):
    model_config = ConfigDict(extra='forbid')


class EnvironmentInput(Strict):
    code: str = Field(pattern=r'^[A-Z0-9][A-Z0-9_-]{0,63}$')
    description: Note


class APInput(Strict):
    label: ShortText
    ssid: str = Field(min_length=1, max_length=256)
    bssid: str = Field(pattern=r'^(?:[0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$')
    authorization_note: Note
    operator_authorized: Literal[True]


class SessionInput(Strict):
    purpose: Literal['PILOT', 'NORMAL_CAMPAIGN', 'CONTROLLED_LAB']
    ap_id: UUID
    label: ShortText
    condition: Note
    interface_id: str = Field(min_length=1, max_length=128)
    target_scans: int = Field(ge=1, le=1000, strict=True)
    planned_interval_seconds: int = Field(ge=120, le=86400, strict=True)


class ExportInput(Strict):
    confirm: Literal[True]


class CloseInput(Strict):
    action: Literal['FINISHED', 'CANCELLED']
    confirm: Literal[True]


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec='microseconds')


def utc(value: str) -> datetime:
    return datetime.fromisoformat(value.replace('Z', '+00:00')).astimezone(timezone.utc)


def require(db, cls, key):
    row = db.get(cls, str(key))
    if row is None:
        raise HTTPException(404, 'Scientific record not found')
    return row


def conflict(message):
    raise HTTPException(409, message)


def begin_write(db):
    # Serialize boundary creation/closing, concurrent scanner commits and purge.
    db.execute(text('BEGIN IMMEDIATE'))


def require_periodic_disabled(db):
    policy = db.get(DeviceSetting, 'scanner_periodic')
    if policy and policy.value.get('enabled') is True:
        conflict('Disable periodic scanning before changing session boundaries')


def environment_view(row):
    return {key: getattr(row, key) for key in ('environment_id', 'code', 'description', 'created_at_utc')}


def ap_view(row):
    return {
        'ap_id': row.ap_id, 'environment_id': row.environment_id, 'label': row.label,
        'ssid': row.ssid, 'masked_bssid': '**:**:**:**:' + row.bssid[-5:],
        'authorization_note': row.authorization_note, 'created_at_utc': row.created_at_utc,
        'normality_evidence': 'UNVERIFIED', 'authorization': 'OPERATOR_DECLARED',
    }


def measure(db: Session, row: ScientificSession, ap: ScientificAccessPoint, end: str):
    # UTC timestamps in legacy data use both Z and +00:00. Compare aware datetimes,
    # not lexicographic suffixes. Date prefix limits the search without rounding.
    start_time, end_time = utc(row.started_at_utc), utc(end)
    candidates = db.scalars(select(LocalScan).where(
        LocalScan.platform == row.platform, LocalScan.interface_id == row.interface_id,
        LocalScan.source == 'PERIODIC', LocalScan.requested_at_utc >= row.started_at_utc[:10],
        LocalScan.requested_at_utc < (end_time.date().isoformat() + 'Z'),
    ).order_by(LocalScan.requested_at_utc, LocalScan.scan_id)).all()
    scans = [s for s in candidates if start_time <= utc(s.requested_at_utc) < end_time]
    completed = [s for s in scans if s.status == 'COMPLETED' and s.finished_at_utc and utc(s.finished_at_utc) <= end_time]
    ids = [s.scan_id for s in completed]
    target_by_scan = {key: [] for key in ids}
    other = set()
    observed = []
    # Batch to avoid SQLite variable limits. No unrelated SSIDs returned.
    for offset in range(0, len(ids), 400):
        observations = db.scalars(select(WifiObservationRow).where(
            WifiObservationRow.scan_id.in_(ids[offset:offset+400]),
            WifiObservationRow.platform == row.platform, WifiObservationRow.interface_id == row.interface_id,
            WifiObservationRow.ssid == ap.ssid,
        )).all()
        observed.extend(observations)
        for obs in observations:
            if (obs.bssid or '').lower() == ap.bssid:
                target_by_scan[obs.scan_id].append(obs)
            elif obs.bssid:
                other.add(obs.scan_id)
    matches = [o for batch in target_by_scan.values() for o in batch]
    matched = sum(bool(batch) for batch in target_by_scan.values())
    pending = sum(s.status in ('RUNNING', 'PENDING') or not s.finished_at_utc or utc(s.finished_at_utc) > end_time for s in scans)
    progress = {
        'total_scans': len(scans), 'completed_scans': len(completed),
        'pending_scans': pending, 'failed_or_cancelled_scans': len(scans) - len(completed) - pending,
        'matched_scans': matched, 'missing_scans': len(completed) - matched,
        'multiple_match_scans': sum(len(batch) > 1 for batch in target_by_scan.values()),
        'other_bssid_scans': len(other), 'target_observations': len(matches),
        'quality_flagged_observations': sum(bool(o.quality_flags) or o.is_cached is not False for o in matches),
        'channels': sorted({o.channel for o in matches if o.channel is not None}),
        'frequencies_mhz': sorted({o.frequency_mhz for o in matches if o.frequency_mhz is not None}),
        'security_protocols': sorted({o.security_protocol for o in matches if o.security_protocol is not None}),
    }
    # Fingerprint relevant stored source rows, not AP identity/authenticity. This is
    # a local change check, not a signed scientific manifest or export hash.
    def values(item):
        return {column.name: getattr(item, column.name) for column in item.__table__.columns}
    source = {'scans': [values(s) for s in sorted(scans, key=lambda s: s.scan_id)],
              'observations': [values(o) for o in sorted(observed, key=lambda o: o.observation_id)]}
    fingerprint = hashlib.sha256(json.dumps(source, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode('utf-8')).hexdigest()
    return {'progress': progress, 'scan_ids': sorted(s.scan_id for s in scans),
            'observation_ids': sorted(o.observation_id for o in matches), 'source_fingerprint': fingerprint}


def session_view(db, row, ap):
    current = measure(db, row, ap, row.ended_at_utc or now())
    frozen = row.snapshot if row.status != 'ACTIVE' else None
    return {
        'session_id': row.session_id, 'ap_id': row.ap_id, 'label': row.label,
        'condition': row.condition, 'purpose': row.purpose, 'platform': row.platform, 'interface_id': row.interface_id,
        'target_scans': row.target_scans, 'planned_interval_seconds': row.planned_interval_seconds, 'started_at_utc': row.started_at_utc,
        'ended_at_utc': row.ended_at_utc, 'status': row.status,
        'source': 'PERIODIC', 'training_status': 'BLOCKED', 'normality_evidence': 'UNVERIFIED',
        'progress': (frozen or current)['progress'],
        'source_state': 'LIVE' if frozen is None else ('UNCHANGED' if frozen == current else 'CHANGED_OR_REMOVED'),
    }


def build_scientific_router(get_session):
    router = APIRouter(prefix=PREFIX)

    @router.get('/environments')
    def list_environments(db: Session = Depends(get_session)):
        active = db.scalar(select(ScientificSession).where(ScientificSession.status == 'ACTIVE'))
        return {'items': [environment_view(r) for r in db.scalars(select(ScientificEnvironment).order_by(ScientificEnvironment.code))],
                'active_environment_id': db.get(ScientificAccessPoint, active.ap_id).environment_id if active else None,
                'training_status': 'BLOCKED'}

    @router.post('/environments', status_code=201)
    def create_environment(body: EnvironmentInput, db: Session = Depends(get_session)):
        begin_write(db)
        if db.scalar(select(ScientificEnvironment).where(ScientificEnvironment.code == body.code)):
            conflict('Environment code already registered')
        if db.scalar(select(func.count()).select_from(ScientificEnvironment)) >= 100:
            conflict('Local environment limit reached')
        row = ScientificEnvironment(environment_id=str(uuid4()), created_at_utc=now(), **body.model_dump())
        db.add(row)
        db.commit()
        return environment_view(row)

    @router.get('/environments/{environment_id}')
    def details(environment_id: UUID, request: Request, db: Session = Depends(get_session)):
        db.execute(text('BEGIN'))  # consistent read transaction, including scanner progress
        env = require(db, ScientificEnvironment, environment_id)
        aps = list(db.scalars(select(ScientificAccessPoint).where(ScientificAccessPoint.environment_id == env.environment_id).order_by(ScientificAccessPoint.label)))
        by_id = {ap.ap_id: ap for ap in aps}
        sessions = db.scalars(select(ScientificSession).where(ScientificSession.ap_id.in_(by_id)).order_by(ScientificSession.started_at_utc.desc())).all()
        return {'environment': environment_view(env), 'access_points': [ap_view(ap) for ap in aps],
                'sessions': [{**session_view(db, s, by_id[s.ap_id]),
                              **({'export_state': export_state(request.app.state.storage.path.parent / 'scientific-exports', s.session_id)}
                                 if s.status == 'FINISHED' else {})} for s in sessions]}

    @router.post('/environments/{environment_id}/access-points', status_code=201)
    def create_ap(environment_id: UUID, body: APInput, db: Session = Depends(get_session)):
        begin_write(db)
        env = require(db, ScientificEnvironment, environment_id)
        bssid = body.bssid.lower()
        if db.scalar(select(ScientificAccessPoint).where(ScientificAccessPoint.environment_id == env.environment_id,
                ScientificAccessPoint.ssid == body.ssid, ScientificAccessPoint.bssid == bssid)):
            conflict('Access point already registered')
        if db.scalar(select(func.count()).select_from(ScientificAccessPoint).where(ScientificAccessPoint.environment_id == env.environment_id)) >= 50:
            conflict('Local access point limit reached')
        row = ScientificAccessPoint(ap_id=str(uuid4()), environment_id=env.environment_id,
              label=body.label, ssid=body.ssid, bssid=bssid, authorization_note=body.authorization_note, created_at_utc=now())
        db.add(row)
        db.commit()
        return ap_view(row)

    @router.post('/environments/{environment_id}/sessions', status_code=201)
    def start_session(environment_id: UUID, body: SessionInput, request: Request, db: Session = Depends(get_session)):
        scanner = request.app.state.scanner
        if body.interface_id not in {i.interface_id for i in scanner.interfaces()}:
            raise HTTPException(422, 'Selected interface is unavailable')
        platform = scanner.collector.platform.value
        begin_write(db)
        env = require(db, ScientificEnvironment, environment_id)
        ap = require(db, ScientificAccessPoint, body.ap_id)
        if ap.environment_id != env.environment_id:
            raise HTTPException(404, 'Access point not in selected environment')
        if db.scalar(select(ScientificSession).where(ScientificSession.status == 'ACTIVE')):
            conflict('Another scientific session is active')
        require_periodic_disabled(db)
        scoped = select(ScientificSession).join(ScientificAccessPoint, ScientificSession.ap_id == ScientificAccessPoint.ap_id).where(ScientificAccessPoint.environment_id == env.environment_id)
        if db.scalar(scoped.where(ScientificSession.label == body.label)):
            conflict('Session label already registered in environment')
        if db.scalar(select(func.count()).select_from(scoped.subquery())) >= 100:
            conflict('Local session limit reached')
        row = ScientificSession(session_id=str(uuid4()), ap_id=ap.ap_id, label=body.label,
              condition=body.condition, purpose=body.purpose, platform=platform, interface_id=body.interface_id, target_scans=body.target_scans,
              planned_interval_seconds=body.planned_interval_seconds, started_at_utc=now(), ended_at_utc=None, status='ACTIVE', snapshot=None)
        db.add(row)
        db.commit()
        return session_view(db, row, ap)

    @router.post('/sessions/{session_id}/close')
    def close_session(session_id: UUID, body: CloseInput, db: Session = Depends(get_session)):
        begin_write(db)
        row = require(db, ScientificSession, session_id)
        if row.status != 'ACTIVE':
            conflict('Session is already closed')
        require_periodic_disabled(db)
        ap = require(db, ScientificAccessPoint, row.ap_id)
        end = now()
        if utc(end) <= utc(row.started_at_utc):
            conflict('Clock moved backwards; correct the device clock')
        snapshot = measure(db, row, ap, end)
        if snapshot['progress']['pending_scans']:
            conflict('Wait for pending periodic scans before closing')
        row.ended_at_utc, row.status, row.snapshot = end, body.action, snapshot
        db.commit()
        return session_view(db, row, ap)

    @router.post('/sessions/{session_id}/export', status_code=201)
    def export_closed(session_id: UUID, body: ExportInput, request: Request, db: Session = Depends(get_session)):
        from .scientific_export import export_session, key_from_env
        begin_write(db)
        row = require(db, ScientificSession, session_id)
        if row.status != 'FINISHED' or not row.snapshot or not row.ended_at_utc:
            conflict('Only finished sessions can be exported')
        ap = require(db, ScientificAccessPoint, row.ap_id)
        env = require(db, ScientificEnvironment, ap.environment_id)
        current = measure(db, row, ap, row.ended_at_utc)
        if current != row.snapshot:
            conflict('Closed session source changed; export refused')
        if current['progress']['multiple_match_scans']:
            conflict('Ambiguous duplicate target observations; review session first')
        observations = [db.get(WifiObservationRow, ident) for ident in current['observation_ids']]
        root = request.app.state.storage.path.parent / 'scientific-exports'
        state = export_state(root, row.session_id)['status']
        if state != 'NOT_EXPORTED':
            raise HTTPException(409, {
                'EXPORTED': 'SCIENCE_EXPORT_ALREADY_EXISTS', 'KEY_REQUIRED': 'SCIENCE_EXPORT_KEY_REQUIRED',
                'KEY_MISMATCH': 'SCIENCE_EXPORT_KEY_MISMATCH', 'INVALID': 'SCIENCE_EXPORT_INVALID_OR_STORAGE',
            }[state])
        try:
            return export_session(root,
                                  key_from_env(), env, ap, row, current, observations)
        except ScienceExportError as exc:
            raise HTTPException(409, exc.code) from None
        except (ValueError, OSError):
            raise HTTPException(409, 'SCIENCE_EXPORT_INVALID_OR_STORAGE') from None

    return router
