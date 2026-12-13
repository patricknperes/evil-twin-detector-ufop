"""Desktop read models and deliberate local preferences; no synthetic network data.

All searches, counts and pagination are executed on the SQLite database. The renderer
never receives raw SQL or an arbitrary HTTP forwarding capability.
"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from typing import Literal
from uuid import UUID
import unicodedata

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, or_, select, text
from sqlalchemy.orm import Session

from evil_twin_contracts.models import DetectionResult, ScanSession, WifiObservation
from .models import (AnalysisResultRow, DeviceSetting, LocalScan, WifiObservationRow, ScientificSession)
from .repositories import _row_to_contract
from .correlation import Correlation, evaluate

SETTING_KEY = "desktop_ui_preferences_v1"


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class DashboardSummary(StrictModel):
    scans_total: int
    observations_total: int
    analyses_total: int
    suspicion_total: int
    inconclusive_total: int
    completed_scans: int
    failed_scans: int
    last_scan: ScanSession | None


class NetworkItem(StrictModel):
    observation: WifiObservation
    latest_analysis: DetectionResult | None
    correlation: Correlation | None = None


class NetworkPage(StrictModel):
    items: list[NetworkItem]
    total: int
    limit: int
    offset: int


class NetworkDetails(StrictModel):
    observation: WifiObservation
    analyses: list[DetectionResult]
    matching_observations: list[WifiObservation]
    correlation: Correlation | None = None


class ScanResults(StrictModel):
    items: list[ScanSession]
    total: int
    limit: int
    offset: int


class AnalysisResults(StrictModel):
    items: list[DetectionResult]
    total: int
    limit: int
    offset: int


class DesktopPreferences(StrictModel):
    refresh_seconds: int = Field(default=10, ge=5, le=120)
    mask_bssid: bool = True
    manual_retention_days: int = Field(default=90, ge=1, le=3650)


class PurgeRequest(StrictModel):
    confirm: Literal[True]


class PurgeResult(StrictModel):
    deleted_scans: int
    deleted_observations: int
    deleted_analyses: int
    cutoff_utc: datetime


def _date_bound(date_value: date | None, *, end: bool = False) -> str | None:
    if date_value is None:
        return None
    day = date_value + timedelta(days=1) if end else date_value
    return datetime.combine(day, time.min, timezone.utc).isoformat()


def _page(db: Session, query, *, limit: int, offset: int):
    total = db.scalar(select(func.count()).select_from(query.order_by(None).subquery())) or 0
    rows = db.scalars(query.limit(limit).offset(offset)).all()
    return rows, total


def _latest_for(db: Session, observations: list[WifiObservationRow]) -> dict[str, DetectionResult]:
    if not observations:
        return {}
    ids = [row.observation_id for row in observations]
    records = db.scalars(select(AnalysisResultRow)
        .where(AnalysisResultRow.observation_id.in_(ids))
        .order_by(AnalysisResultRow.analyzed_at_utc.desc(), AnalysisResultRow.analysis_id.desc())).all()
    result: dict[str, DetectionResult] = {}
    for analysis in records:
        if analysis.observation_id not in result:
            result[analysis.observation_id] = _row_to_contract(DetectionResult, analysis)
    return result


def _latest_status():
    # Correlated scalar subquery; unlike a join, it does not duplicate observations.
    return (select(AnalysisResultRow.status)
        .where(AnalysisResultRow.observation_id == WifiObservationRow.observation_id)
        .order_by(AnalysisResultRow.analyzed_at_utc.desc(), AnalysisResultRow.analysis_id.desc())
        .limit(1).correlate(WifiObservationRow).scalar_subquery())


def build_ui_router(get_session) -> APIRouter:
    router = APIRouter(prefix="/api/v1/ui", tags=["desktop"])

    @router.get("/dashboard", response_model=DashboardSummary)
    def dashboard(db: Session = Depends(get_session)):
        counts = dict(db.execute(select(AnalysisResultRow.status, func.count())
                                 .group_by(AnalysisResultRow.status)).all())
        scans = dict(db.execute(select(LocalScan.status, func.count())
                                .group_by(LocalScan.status)).all())
        last = db.scalar(select(LocalScan).order_by(LocalScan.requested_at_utc.desc(),
                                                   LocalScan.scan_id.desc()).limit(1))
        return DashboardSummary(
            scans_total=sum(scans.values()),
            observations_total=db.scalar(select(func.count()).select_from(WifiObservationRow)) or 0,
            analyses_total=sum(counts.values()),
            suspicion_total=counts.get("SUSPEITA", 0),
            inconclusive_total=counts.get("CONTEXTO_INSUFICIENTE", 0),
            completed_scans=scans.get("COMPLETED", 0),
            failed_scans=scans.get("FAILED", 0),
            last_scan=_row_to_contract(ScanSession, last) if last else None,
        )

    @router.get("/scans", response_model=ScanResults)
    def scans(db: Session = Depends(get_session), limit: int = Query(default=20, ge=1, le=100), offset: int = Query(default=0, ge=0, le=1_000_000),
              status: str | None = Query(default=None, pattern="^(PENDING|RUNNING|COMPLETED|FAILED|CANCELLED)$"),
              query: str | None = Query(default=None, max_length=128),
              date_from: date | None = None, date_to: date | None = None):
        if date_from and date_to and date_from > date_to:
            raise HTTPException(status_code=422, detail="Invalid date range")
        stmt = select(LocalScan)
        if query and query.strip():
            # Search literal UTC timestamps and the user-facing origin/status labels.
            # Do not search hidden identifiers or expose unmasked fields.
            term = query.strip()
            normalized = "".join(c for c in unicodedata.normalize("NFD", term.lower()) if not unicodedata.combining(c))
            escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            matches = [LocalScan.requested_at_utc.ilike(f"%{escaped}%", escape="\\")]
            origins = {"MANUAL": "manual", "PERIODIC": "automatica"}
            statuses = {"PENDING": "pendente", "RUNNING": "em andamento", "COMPLETED": "concluida", "FAILED": "falha falhou", "CANCELLED": "cancelada"}
            matching_origins = [key for key, label in origins.items() if normalized in label]
            matching_statuses = [key for key, label in statuses.items() if normalized in label]
            if matching_origins:
                matches.append(LocalScan.source.in_(matching_origins))
            if matching_statuses:
                matches.append(LocalScan.status.in_(matching_statuses))
            stmt = stmt.where(or_(*matches))
        if status:
            stmt = stmt.where(LocalScan.status == status)
        if date_from:
            stmt = stmt.where(LocalScan.requested_at_utc >= _date_bound(date_from))
        if date_to:
            stmt = stmt.where(LocalScan.requested_at_utc < _date_bound(date_to, end=True))
        rows, total = _page(db, stmt.order_by(LocalScan.requested_at_utc.desc(),
                                              LocalScan.scan_id.desc()), limit=limit, offset=offset)
        return ScanResults(items=[_row_to_contract(ScanSession, row) for row in rows],
                           total=total, limit=limit, offset=offset)

    @router.get("/networks", response_model=NetworkPage)
    def networks(db: Session = Depends(get_session), limit: int = Query(default=20, ge=1, le=100), offset: int = Query(default=0, ge=0, le=1_000_000),
                 query: str | None = Query(default=None, max_length=128),
                 security: str | None = Query(default=None, max_length=100),
                 status: str | None = Query(default=None, pattern="^(SEM_ANOMALIA|SUSPEITA|CONTEXTO_INSUFICIENTE|ERRO|SEM_ANALISE)$"),
                 scan_id: UUID | None = None,
                 date_from: date | None = None, date_to: date | None = None):
        if date_from and date_to and date_from > date_to:
            raise HTTPException(status_code=422, detail="Invalid date range")
        stmt = select(WifiObservationRow)
        if query:
            # Escape wildcard characters: the search field is literal text, not SQL patterns.
            escaped = query.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            stmt = stmt.where(or_(WifiObservationRow.ssid.ilike(f"%{escaped}%", escape="\\"),
                                  WifiObservationRow.bssid.ilike(f"%{escaped}%", escape="\\")))
        if security:
            stmt = stmt.where(WifiObservationRow.security_protocol == security)
        if scan_id:
            stmt = stmt.where(WifiObservationRow.scan_id == str(scan_id))
        if date_from:
            stmt = stmt.where(WifiObservationRow.captured_at_utc >= _date_bound(date_from))
        if date_to:
            stmt = stmt.where(WifiObservationRow.captured_at_utc < _date_bound(date_to, end=True))
        if status == "SEM_ANALISE":
            stmt = stmt.where(_latest_status().is_(None))
        elif status:
            stmt = stmt.where(_latest_status() == status)
        rows, total = _page(db, stmt.order_by(WifiObservationRow.captured_at_utc.desc(),
                                              WifiObservationRow.observation_id.desc()), limit=limit, offset=offset)
        latest = _latest_for(db, rows)
        correlations = evaluate(db, rows)
        return NetworkPage(items=[NetworkItem(observation=_row_to_contract(WifiObservation, row),
                                               latest_analysis=latest.get(row.observation_id),
                                               correlation=correlations[row.observation_id]) for row in rows],
                           total=total, limit=limit, offset=offset)

    @router.get("/networks/{observation_id}", response_model=NetworkDetails)
    def network_details(observation_id: UUID, db: Session = Depends(get_session)):
        row = db.get(WifiObservationRow, str(observation_id))
        if not row:
            raise HTTPException(status_code=404, detail="Observation not found")
        analyses = db.scalars(select(AnalysisResultRow).where(
            AnalysisResultRow.observation_id == str(observation_id))
            .order_by(AnalysisResultRow.analyzed_at_utc.desc(), AnalysisResultRow.analysis_id.desc()).limit(100)).all()
        # History is defined by the exact BSSID and SSID, never by SSID alone.
        matches: list[WifiObservationRow] = []
        if row.bssid and row.ssid:
            matches = db.scalars(select(WifiObservationRow).where(
                WifiObservationRow.bssid == row.bssid,
                WifiObservationRow.ssid == row.ssid,
                WifiObservationRow.observation_id != row.observation_id,
            ).order_by(WifiObservationRow.captured_at_utc.desc()).limit(20)).all()
        return NetworkDetails(
            observation=_row_to_contract(WifiObservation, row),
            analyses=[_row_to_contract(DetectionResult, item) for item in analyses],
            matching_observations=[_row_to_contract(WifiObservation, item) for item in matches],
            correlation=evaluate(db, [row])[row.observation_id],
        )

    @router.get("/analyses", response_model=AnalysisResults)
    def analyses(db: Session = Depends(get_session), limit: int = Query(default=20, ge=1, le=100), offset: int = Query(default=0, ge=0, le=1_000_000),
                 query: str | None = Query(default=None, max_length=128),
                 status: str | None = Query(default=None, pattern="^(SEM_ANOMALIA|SUSPEITA|CONTEXTO_INSUFICIENTE|ERRO)$"),
                 scan_id: UUID | None = None,
                 date_from: date | None = None, date_to: date | None = None):
        if date_from and date_to and date_from > date_to:
            raise HTTPException(status_code=422, detail="Invalid date range")
        stmt = select(AnalysisResultRow)
        if query or scan_id:
            stmt = stmt.join(WifiObservationRow, AnalysisResultRow.observation_id == WifiObservationRow.observation_id)
        if query:
            escaped = query.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            stmt = stmt.where(or_(WifiObservationRow.ssid.ilike(f"%{escaped}%", escape="\\"),
                                  WifiObservationRow.bssid.ilike(f"%{escaped}%", escape="\\")))
        if scan_id:
            stmt = stmt.where(WifiObservationRow.scan_id == str(scan_id))
        if status:
            stmt = stmt.where(AnalysisResultRow.status == status)
        if date_from:
            stmt = stmt.where(AnalysisResultRow.analyzed_at_utc >= _date_bound(date_from))
        if date_to:
            stmt = stmt.where(AnalysisResultRow.analyzed_at_utc < _date_bound(date_to, end=True))
        rows, total = _page(db, stmt.order_by(AnalysisResultRow.analyzed_at_utc.desc(),
                                              AnalysisResultRow.analysis_id.desc()), limit=limit, offset=offset)
        return AnalysisResults(items=[_row_to_contract(DetectionResult, row) for row in rows],
                               total=total, limit=limit, offset=offset)

    @router.get("/preferences", response_model=DesktopPreferences)
    def get_preferences(db: Session = Depends(get_session)):
        row = db.get(DeviceSetting, SETTING_KEY)
        if row is None:
            return DesktopPreferences()
        return DesktopPreferences.model_validate(row.value)

    @router.put("/preferences", response_model=DesktopPreferences)
    def put_preferences(body: DesktopPreferences, db: Session = Depends(get_session)):
        row = db.get(DeviceSetting, SETTING_KEY)
        if row is None:
            row = DeviceSetting(key=SETTING_KEY, value={}, updated_at_utc="")
            db.add(row)
        row.value = body.model_dump(mode="json")
        row.updated_at_utc = datetime.now(timezone.utc).isoformat()
        db.commit()
        return body

    @router.post("/history/purge", response_model=PurgeResult)
    def purge_history(body: PurgeRequest, db: Session = Depends(get_session)):
        # Explicit action only; settings never silently erase scientific observations.
        db.execute(text("BEGIN IMMEDIATE"))
        preferences_row = db.get(DeviceSetting, SETTING_KEY)
        prefs = DesktopPreferences.model_validate(preferences_row.value) if preferences_row else DesktopPreferences()
        cutoff = datetime.now(timezone.utc) - timedelta(days=prefs.manual_retention_days)
        old = select(LocalScan.scan_id).where(
            func.julianday(LocalScan.requested_at_utc) < func.julianday(cutoff.isoformat()),
            LocalScan.status.in_(("COMPLETED", "FAILED", "CANCELLED")),
        )
        # Conservative retention: all periodic scans in a profile with any scientific
        # session are preserved, including incomplete/cancelled sessions and legacy data.
        # Snapshot IDs additionally protect explicitly recorded scans regardless of source.
        sessions = db.scalars(select(ScientificSession)).all()
        if sessions:
            old = old.where(LocalScan.source != 'PERIODIC')
        protected = {ident for session in sessions for ident in (session.snapshot or {}).get('scan_ids', [])}
        # Avoid SQLite bind limits with chunked exclusion predicates.
        # A JSON subquery uses one bound value even for thousands of identifiers.
        if protected:
            import json
            old = old.where(LocalScan.scan_id.not_in(select(func.json_each(json.dumps(sorted(protected))).table_valued('value').c.value)))
        scans_count = db.scalar(select(func.count()).select_from(old.subquery())) or 0
        observations = select(WifiObservationRow.observation_id).where(WifiObservationRow.scan_id.in_(old))
        obs_count = db.scalar(select(func.count()).select_from(observations.subquery())) or 0
        analysis_count = db.scalar(select(func.count()).select_from(AnalysisResultRow)
                                   .where(AnalysisResultRow.observation_id.in_(observations))) or 0
        db.execute(delete(LocalScan).where(LocalScan.scan_id.in_(old)))
        db.commit()
        return PurgeResult(deleted_scans=scans_count, deleted_observations=obs_count,
                           deleted_analyses=analysis_count, cutoff_utc=cutoff)

    return router
