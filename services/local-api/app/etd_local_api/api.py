"""Protected loopback API for local persistence and native desktop Wi-Fi scans."""

import hmac
import json
import sys
import logging
import os
from pathlib import Path as FilePath
from datetime import datetime, timedelta
from threading import Lock
import uuid
from contextlib import asynccontextmanager
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import Depends, FastAPI, HTTPException, Path, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.exceptions import HTTPException as StarletteHTTPException

from evil_twin_contracts.models import DetectionResult, ScanSession, TrustedReference, WifiObservation

from . import __version__
from .import_grants import GrantVerifier
from .imports import ImportFailure, ImportManager, build_import_router
from .db import Storage, initialize_data_directory
from .inference import AnalysisPage, AnalysisRunSummary, InferenceEngine, ModelState
from .experimental_inference import ExperimentalModelError, load_experimental_model
from . import experimental_monitor, experimental_publication, experimental_candidate, candidate_monitor, academic_runtime
from .collectors import CollectorError, system_collector
from .scanner import PeriodicSettings, ScannerCoordinator, ScannerState, StartScanRequest, WifiInterfaceResponse
from .repositories import (AnalysisRepository, ObservationRepository, RecordExists,
                           ReferenceRepository, RelatedRecordMissing, ScanRepository)
from .settings import Settings
from .request_security import check_request_metadata
from .laboratory import Laboratory, build_laboratory_router
from .permissions import local_admin_capability, verify_admin_request
from .reference_comparison import ReferenceComparison, compare_reference
from .models import ExperimentalResultRow
from .reference_monitor import ReferenceMonitorSnapshot, latest_snapshot, snapshot_for_scan
from .reference_management import (ReferenceApprovalInput, ReferenceRevocationInput, ReferenceEntry,
                                   ReferenceManagementPage, entry as reference_entry,
                                   approve as approve_reference, revoke as revoke_reference)
from .public_projection import technical_read, project
from .ui import build_ui_router
from .observability import build_observability_router
from .reports import build_reports_router
from .scientific_collection import build_scientific_router

LOGGER = logging.getLogger(__name__)


class StrictResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ApiError(StrictResponse):
    code: str
    message: str
    request_id: str
    details: list[dict[str, Any]] | None = None


class ErrorEnvelope(StrictResponse):
    error: ApiError


class HealthResponse(StrictResponse):
    status: str
    api_version: int
    database: str
    schema_revision: str


class RuntimeStatus(StrictResponse):
    service_version: str
    api_version: int
    database: str
    schema_revision: str
    scans_total: int
    observations_total: int
    scanner_available: bool
    model_available: bool


class ScanPage(StrictResponse):
    items: list[ScanSession]
    total: int = Field(ge=0)
    limit: int
    offset: int


class ObservationPage(StrictResponse):
    items: list[WifiObservation]
    total: int = Field(ge=0)
    limit: int
    offset: int


class IngestResult(StrictResponse):
    persisted: int = Field(ge=0)


class ExperimentalAnalysisRequest(StrictResponse):
    observation_id: UUID


class ExperimentalBatchRequest(StrictResponse):
    scan_id: UUID


class ExperimentalEvidenceRequest(StrictResponse):
    observation_ids: list[UUID] = Field(min_length=1, max_length=20)


class CandidatePageRequest(ExperimentalEvidenceRequest):
    confirmation: Literal["AUTHORIZED_EXPERIMENTAL_PAGE"]


class ExperimentalAutoRequest(StrictResponse):
    enabled: bool


def make_error(request: Request, code: str, message: str, status: int, details=None) -> JSONResponse:
    body = ErrorEnvelope(
        error=ApiError(
            code=code, message=message,
            request_id=getattr(request.state, "request_id", "unavailable"),
            details=details,
        )
    )
    return JSONResponse(body.model_dump(exclude_none=True), status_code=status)


def create_app(settings: Settings) -> FastAPI:
    def experimental_allowed():
        return settings.laboratory_enabled and not getattr(sys, 'frozen', False) and os.getenv('ETD_APP_ENV') != 'production'

    def academic_allowed():
        return bool(settings.profile_id and settings.import_gate_key and academic_runtime.candidate_directory() is not None)

    def publication_entries(state):
        return experimental_publication.read_policy(state.experimental_publication_path)

    def refresh_shared(state):
        # Revocation or invalid publication stops shared inference before any new scan.
        if state.experimental_shared and not publication_entries(state):
            state.experimental_auto = False
            state.experimental_model = None
            state.experimental_shared = False

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        db_path = initialize_data_directory(settings.data_dir)
        storage = Storage(db_path)
        app.state.storage = storage
        app.state.laboratory = Laboratory(settings.data_dir, settings.laboratory_enabled and not getattr(sys, "frozen", False))
        inference = InferenceEngine(storage, settings.data_dir)
        app.state.inference = inference
        app.state.experimental_model = None
        app.state.experimental_auto = False
        app.state.experimental_lock = Lock()
        app.state.candidate_monitor = None
        app.state.experimental_directory = os.getenv("ETD_EXPLORATORY_MODEL", "")
        app.state.experimental_publication_path = os.getenv('ETD_EXPERIMENTAL_PUBLICATION_PATH', '')
        app.state.experimental_shared = False
        if getattr(sys, 'frozen', False):
            embedded = academic_runtime.candidate_directory() if academic_allowed() else None
            app.state.experimental_candidate_directory = str(embedded) if embedded else ''
            app.state.experimental_directory = ''
            app.state.experimental_publication_path = ''
        else:
            app.state.experimental_candidate_directory = os.getenv('ETD_R10_CANDIDATE_MODEL', '')
        # Initialize only the exact hash-pinned candidate in a private
        # account runtime. Loading is not inference, publication or approval.
        if (app.state.experimental_candidate_directory and settings.profile_id and settings.import_gate_key
                and (experimental_allowed() or academic_allowed())):
            try:
                app.state.experimental_model = experimental_candidate.load_candidate(FilePath(app.state.experimental_candidate_directory))
            except ExperimentalModelError as exc:
                LOGGER.warning('Academic candidate startup unavailable: %s', str(exc))
        if not app.state.experimental_candidate_directory and experimental_allowed() and publication_entries(app.state):
            try:
                if not app.state.experimental_directory:
                    raise ExperimentalModelError('EXPERIMENTAL_DIRECTORY_NOT_CONFIGURED')
                app.state.experimental_model = load_experimental_model(FilePath(app.state.experimental_directory))
                app.state.experimental_auto = True
                app.state.experimental_shared = True
            except ExperimentalModelError as exc:
                LOGGER.warning('Published experimental model unavailable: %s', type(exc).__name__)
        app.state.import_grants = GrantVerifier(settings.import_gate_key) if settings.import_gate_key else None
        imports = ImportManager(storage, settings.data_dir, inference)
        app.state.import_manager = imports
        def after_scan(scan_id):
            try:
                inference.analyze_scan(scan_id)
            finally:
                # Automatic exploratory scoring must not change the official analysis outcome.
                try:
                    with app.state.experimental_lock:
                        refresh_shared(app.state)
                        if (app.state.experimental_auto and app.state.experimental_model is not None
                                and settings.laboratory_enabled and not getattr(sys, 'frozen', False)
                                and os.getenv('ETD_APP_ENV') != 'production'):
                            with storage.session() as db:
                                experimental_monitor.analyze_scan(db, app.state.experimental_model, scan_id,
                                    publication_entries(app.state) if app.state.experimental_shared else None)
                except Exception as exc:
                    LOGGER.error('Experimental post-scan analysis failed: %s', type(exc).__name__)
        coordinator = ScannerCoordinator(system_collector(), storage, on_scan_complete=after_scan)
        app.state.scanner = coordinator
        try:
            yield
        finally:
            with app.state.experimental_lock:
                app.state.experimental_model = None
            coordinator.close()
            imports.close()
            storage.close()

    app = FastAPI(
        title="Evil Twin Detector - Private Local API",
        version=__version__,
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )

    @app.middleware("http")
    async def protect_requests(request: Request, call_next):
        request.state.request_id = uuid.uuid4().hex
        # The loopback-only listener has no public routes, including /health.
        source = request.client.host if request.client else ""
        host = request.headers.get("host", "").split(":", 1)[0].lower()
        if source not in {"127.0.0.1", "::1", "testclient"} or host not in {"127.0.0.1", "localhost", "testserver"}:
            response = make_error(request, "ACCESS_DENIED", "Local access only", 403)
        else:
            supplied = request.headers.get("x-etd-runtime-key", "")
            if not hmac.compare_digest(supplied.encode("utf-8"), settings.token.encode("utf-8")):
                response = make_error(request, "ACCESS_DENIED", "Unauthorized local request", 401)
            else:
                issue = check_request_metadata(request.method, request.url.path, request.scope.get("headers", []))
                if issue is not None:
                    response = make_error(request, issue.code, issue.message, issue.status)
                elif (getattr(sys, "frozen", False) and request.url.path.startswith(("/api/v1/science/", "/api/v1/laboratory/", "/api/v1/internal/"))
                      and not (academic_allowed() and academic_runtime.authorization_registry_route(request.method, request.url.path))):
                    response = make_error(request, "RESEARCH_RUNTIME_DISABLED", "Research operations unavailable in packaged runtime", 403)
                elif settings.profile_id and request.url.path.startswith("/api/v1/internal/"):
                    response = make_error(request, "COLLECTOR_INGEST_DISABLED", "Direct ingestion unavailable for account runtime", 403)
                elif local_admin_capability(request.url.path) or (technical_read(request.url.path) and request.headers.get("x-etd-admin-grant")):
                    try:
                        await verify_admin_request(request, settings.profile_id)
                    except HTTPException as exc:
                        response = make_error(request, str(exc.detail), "Administrative authorization required", exc.status_code)
                    else:
                        response = await call_next(request)
                else:
                    response = await call_next(request)
                    if technical_read(request.url.path) and response.status_code < 300:
                        # Project after internal response validation, not by weakening scientific contracts.
                        payload = json.loads(b''.join([chunk async for chunk in response.body_iterator]))
                        response = JSONResponse(project(payload), status_code=response.status_code)
        response.headers["X-Request-ID"] = request.state.request_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        response.headers["Content-Security-Policy"] = "default-src 'none'"
        return response

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_error(request: Request, exception: StarletteHTTPException):
        labels = {404: "NOT_FOUND", 409: "CONFLICT", 422: "INVALID_INPUT"}
        science_codes = {'SCIENCE_EXPORT_ALREADY_EXISTS', 'SCIENCE_EXPORT_KEY_REQUIRED',
                         'SCIENCE_EXPORT_KEY_MISMATCH', 'SCIENCE_EXPORT_INVALID_OR_STORAGE'}
        code = labels.get(exception.status_code, "HTTP_ERROR")
        if exception.status_code == 409 and isinstance(exception.detail, str) and exception.detail in science_codes:
            code = exception.detail
        return make_error(
            request, code,
            str(exception.detail) if isinstance(exception.detail, str) else "Request failed",
            exception.status_code,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(request: Request, exception: RequestValidationError):
        # Never echo request payloads, SSIDs or tokens in validation errors.
        details = [
            {"location": ".".join(str(part) for part in err.get("loc", [])),
             "reason": err.get("type", "invalid")}
            for err in exception.errors()[:20]
        ]
        return make_error(request, "INVALID_INPUT", "Invalid request fields", 422, details)

    @app.exception_handler(CollectorError)
    async def handle_collector_error(request: Request, exception: CollectorError):
        return make_error(request, exception.code, str(exception), exception.http_status)

    @app.exception_handler(ImportFailure)
    async def handle_import_error(request: Request, exception: ImportFailure):
        return make_error(request, exception.code, "Historical import request rejected", exception.status)

    @app.exception_handler(SQLAlchemyError)
    async def handle_db_error(request: Request, exception: SQLAlchemyError):
        LOGGER.error("Storage operation failed (request_id=%s; exception_type=%s)",
                     request.state.request_id, type(exception).__name__)
        return make_error(request, "STORAGE_ERROR", "Local database operation failed", 503)

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exception: Exception):
        LOGGER.error("Unhandled error (request_id=%s; exception_type=%s)",
                     request.state.request_id, type(exception).__name__)
        return make_error(request, "INTERNAL_ERROR", "Unexpected local service error", 500)

    def get_session(request: Request):
        storage: Storage = request.app.state.storage
        with storage.session() as session:
            yield session

    DatabaseSession = Annotated[Session, Depends(get_session)]

    @app.get("/health", response_model=HealthResponse)
    def health(db: DatabaseSession, request: Request):
        db.execute(text("SELECT 1"))
        return HealthResponse(status="ok", api_version=1, database="ready",
                              schema_revision=request.app.state.storage.revision)

    @app.get("/api/v1/runtime/status", response_model=RuntimeStatus)
    def runtime_status(db: DatabaseSession, request: Request):
        db.execute(text("SELECT 1"))
        return RuntimeStatus(
            service_version=__version__, api_version=1, database="ready",
            schema_revision=request.app.state.storage.revision,
            scans_total=ScanRepository(db).count(),
            observations_total=ObservationRepository(db).count(),
            scanner_available=request.app.state.scanner.collector.health().status == "READY",
            model_available=request.app.state.inference.state().available,
        )

    @app.get("/api/v1/scans", response_model=ScanPage)
    def list_scans(db: DatabaseSession,
                   limit: Annotated[int, Query(ge=1, le=100)] = 30,
                   offset: Annotated[int, Query(ge=0)] = 0):
        items, total = ScanRepository(db).page(limit, offset)
        return ScanPage(items=items, total=total, limit=limit, offset=offset)

    @app.get("/api/v1/scans/{scan_id}", response_model=ScanSession)
    def get_scan(scan_id: UUID, db: DatabaseSession):
        record = ScanRepository(db).get(scan_id)
        if record is None:
            raise HTTPException(status_code=404, detail="Scan not found")
        return record

    @app.get("/api/v1/networks", response_model=ObservationPage)
    def list_networks(db: DatabaseSession,
                      limit: Annotated[int, Query(ge=1, le=100)] = 30,
                      offset: Annotated[int, Query(ge=0)] = 0,
                      scan_id: UUID | None = None):
        items, total = ObservationRepository(db).page(limit, offset, scan_id)
        return ObservationPage(items=items, total=total, limit=limit, offset=offset)

    @app.get("/api/v1/networks/{observation_id}", response_model=WifiObservation)
    def get_network(observation_id: UUID, db: DatabaseSession):
        row = ObservationRepository(db).get(observation_id)
        if row is None:
            raise HTTPException(status_code=404, detail="Observation not found")
        return row

    @app.get("/api/v1/model/active", response_model=ModelState)
    def active_model(request: Request):
        return request.app.state.inference.state()

    # Development or explicitly packaged academic evaluation; never an official model.
    # Keep this independent of the official model loader and alert repository.
    def require_experimental_runtime():
        if not experimental_allowed() and not academic_allowed():
            raise HTTPException(status_code=403, detail="EXPERIMENTAL_DEVELOPMENT_ONLY")

    def experimental_status(request: Request):
        refresh_shared(request.app.state)
        model = request.app.state.experimental_model
        if model is None:
            return {"available": False, "mode": "EXPLORATORY",
                    "reason_code": "EXPERIMENTAL_MODEL_NOT_LOADED",
                    "scientific_approved": False, "production_approved": False}
        return {"available": True, "reason_code": None, **model.status()}

    @app.get('/api/v1/experimental-runtime')
    def get_experimental_runtime(request: Request):
        require_experimental_runtime()
        if academic_allowed():
            return {'available': False, 'automatic': False, 'shared': False}
        with request.app.state.experimental_lock:
            state = request.app.state
            refresh_shared(state)
            if state.experimental_candidate_directory:
                return {'available': False, 'automatic': False, 'shared': False}
            return {'available': state.experimental_model is not None,
                    'automatic': state.experimental_auto, 'shared': state.experimental_shared}

    @app.get('/api/v1/model/experimental/publication')
    def get_experimental_publication(request: Request):
        require_experimental_runtime()
        with request.app.state.experimental_lock:
            entries = frozenset() if request.app.state.experimental_candidate_directory else publication_entries(request.app.state)
            return {'enabled': bool(entries), 'authorized_count': len(entries)}

    @app.post('/api/v1/model/experimental/publication')
    def set_experimental_publication(body: ExperimentalAutoRequest, request: Request, db: DatabaseSession):
        require_experimental_runtime()
        with request.app.state.experimental_lock:
            state = request.app.state
            if state.experimental_candidate_directory:
                raise HTTPException(status_code=409, detail='EXPERIMENTAL_CANDIDATE_MANUAL_ONLY')
            try:
                if body.enabled:
                    if state.experimental_model is None:
                        raise ExperimentalModelError('EXPERIMENTAL_MODEL_NOT_LOADED')
                    entries = experimental_publication.snapshot(db)
                    experimental_publication.write_policy(state.experimental_publication_path, entries)
                    state.experimental_shared = True
                    state.experimental_auto = True
                else:
                    entries = frozenset()
                    experimental_publication.write_policy(state.experimental_publication_path, entries)
                    if state.experimental_shared:
                        state.experimental_auto = False
                        state.experimental_model = None
                        state.experimental_shared = False
            except ExperimentalModelError as exc:
                raise HTTPException(status_code=409, detail=str(exc)) from exc
            return {'enabled': bool(entries), 'authorized_count': len(entries)}

    @app.get("/api/v1/model/experimental/status")
    def get_experimental_status(request: Request):
        require_experimental_runtime()
        with request.app.state.experimental_lock:
            return experimental_status(request)

    @app.post("/api/v1/model/experimental/load")
    def load_experimental(request: Request):
        require_experimental_runtime()
        with request.app.state.experimental_lock:
            # Explicit reload after startup or unload; no path supplied by callers.
            candidate_directory = request.app.state.experimental_candidate_directory
            directory = candidate_directory or request.app.state.experimental_directory
            request.app.state.experimental_model = None
            request.app.state.candidate_monitor = None
            request.app.state.experimental_auto = False
            request.app.state.experimental_shared = False
            if not directory:
                raise HTTPException(status_code=409, detail="EXPERIMENTAL_DIRECTORY_NOT_CONFIGURED")
            try:
                request.app.state.experimental_model = (experimental_candidate.load_candidate if candidate_directory else load_experimental_model)(FilePath(directory))
            except ExperimentalModelError as exc:
                raise HTTPException(status_code=409, detail=str(exc)) from exc
            return experimental_status(request)

    @app.post("/api/v1/model/experimental/analyze")
    def analyze_experimental(body: ExperimentalAnalysisRequest, db: DatabaseSession, request: Request):
        require_experimental_runtime()
        with request.app.state.experimental_lock:
            model = request.app.state.experimental_model
            if model is None:
                raise HTTPException(status_code=409, detail="EXPERIMENTAL_MODEL_NOT_LOADED")
            observation = ObservationRepository(db).get(body.observation_id)
            if observation is None:
                raise HTTPException(status_code=404, detail="OBSERVATION_NOT_FOUND")
            scan = ScanRepository(db).get(observation.scan_id)
            if scan is None or scan.status.value != "COMPLETED":
                raise HTTPException(status_code=409, detail="SCAN_NOT_COMPLETED")
            try:
                result = experimental_monitor.analyze_one(db, model, observation)
                db.commit()
            except ExperimentalModelError as exc:
                raise HTTPException(status_code=409, detail=str(exc)) from exc
            return {**result, "observation_id": str(observation.observation_id),
                    "scan_id": str(observation.scan_id)}

    @app.get("/api/v1/model/experimental/auto")
    def get_experimental_auto(request: Request):
        require_experimental_runtime()
        with request.app.state.experimental_lock:
            refresh_shared(request.app.state)
            return {'enabled': request.app.state.experimental_auto}

    @app.post("/api/v1/model/experimental/auto")
    def set_experimental_auto(body: ExperimentalAutoRequest, request: Request):
        require_experimental_runtime()
        with request.app.state.experimental_lock:
            refresh_shared(request.app.state)
            if body.enabled and request.app.state.experimental_candidate_directory:
                raise HTTPException(status_code=409, detail='EXPERIMENTAL_CANDIDATE_MANUAL_ONLY')
            if body.enabled and request.app.state.experimental_model is None:
                raise HTTPException(status_code=409, detail='EXPERIMENTAL_MODEL_NOT_LOADED')
            request.app.state.experimental_auto = body.enabled
            return {'enabled': body.enabled}

    # Separate page-driven candidate monitor; automatic inference and publication remain blocked.
    @app.post('/api/v1/model/experimental/candidate-monitor/start', response_model=candidate_monitor.Activation)
    def start_candidate_monitor(body: candidate_monitor.StartInput, request: Request):
        require_experimental_runtime()
        with request.app.state.experimental_lock:
            try:
                return candidate_monitor.start(request.app.state, body.interface_id)
            except ExperimentalModelError as exc:
                raise HTTPException(status_code=409, detail=str(exc)) from exc

    @app.post('/api/v1/model/experimental/candidate-monitor/poll', response_model=candidate_monitor.Snapshot | None)
    def poll_candidate_monitor(body: candidate_monitor.TokenInput, request: Request, db: DatabaseSession):
        require_experimental_runtime()
        with request.app.state.experimental_lock:
            try:
                return candidate_monitor.poll(request.app.state, db, body.token)
            except ExperimentalModelError as exc:
                db.rollback()
                raise HTTPException(status_code=409, detail=str(exc)) from exc

    @app.post('/api/v1/model/experimental/candidate-monitor/stop')
    def stop_candidate_monitor(body: candidate_monitor.TokenInput, request: Request):
        require_experimental_runtime()
        with request.app.state.experimental_lock:
            return candidate_monitor.stop(request.app.state, body.token)

    @app.post("/api/v1/model/experimental/batch")
    def batch_experimental(body: ExperimentalBatchRequest, db: DatabaseSession, request: Request):
        require_experimental_runtime()
        with request.app.state.experimental_lock:
            model = request.app.state.experimental_model
            if model is None:
                raise HTTPException(status_code=409, detail='EXPERIMENTAL_MODEL_NOT_LOADED')
            try:
                return experimental_monitor.analyze_scan(db, model, body.scan_id)
            except ExperimentalModelError as exc:
                raise HTTPException(status_code=409, detail=str(exc)) from exc

    @app.get("/api/v1/model/experimental/history")
    @app.get("/api/v1/experimental-results")
    def list_experimental_results(db: DatabaseSession, request: Request,
            limit: Annotated[int, Query(ge=1, le=200)] = 100,
            offset: Annotated[int, Query(ge=0)] = 0,
            scan_id: UUID | None = None, alerts_only: bool = False, observation_id: UUID | None = None,
            query: Annotated[str | None, Query(max_length=128)] = None,
            result: Literal["NO_ALERT", "ANOMALY_INDICATION", "INSUFFICIENT"] | None = None):
        # Read-only, profile-local projection. No raw BSSID, authorization notes or model paths.
        require_experimental_runtime()
        if academic_allowed() and request.url.path != "/api/v1/model/experimental/history":
            return {'total': 0, 'items': []}
        return experimental_monitor.history(db, limit, offset, scan_id, alerts_only, observation_id,
            include_candidate=request.url.path == "/api/v1/model/experimental/history", query=query, result=result)

    def evidence_rows(body: ExperimentalEvidenceRequest, db: Session, state, *, run_candidate=False):
        # Read-only by default; only the separate confirmed, grant-protected
        # route may score. Validate every ID before performing any write.
        if len(set(body.observation_ids)) != len(body.observation_ids):
            raise HTTPException(status_code=422, detail="Duplicate observation IDs")
        items = []
        observations = ObservationRepository(db)
        scans = ScanRepository(db)
        references = ReferenceRepository(db)
        from .correlation import evaluate, reference_persistence
        from .models import WifiObservationRow
        source_rows = [db.get(WifiObservationRow, str(oid)) for oid in body.observation_ids]
        if any(row is None for row in source_rows):
            raise HTTPException(status_code=404, detail="OBSERVATION_NOT_FOUND")
        correlations = evaluate(db, source_rows)
        model = state.experimental_model
        ready = bool(state.experimental_candidate_directory and model is not None
                     and model.version == experimental_candidate.VERSION and not state.experimental_shared)
        for observation_id in body.observation_ids:
            observation = observations.get(observation_id)
            if observation is None:
                raise HTTPException(status_code=404, detail="OBSERVATION_NOT_FOUND")
            scan = scans.get(observation.scan_id)
            candidate = None
            candidate_state = "SCAN_NOT_COMPLETED"
            reference = None
            persistence = None
            if scan is not None and scan.status.value == "COMPLETED":
                stored = db.get(ExperimentalResultRow, (str(observation_id), experimental_candidate.VERSION))
                # Historical results are not rescored. A current authorization is
                # required for every NEW inference, even with session consent.
                if stored is None:
                    if not experimental_monitor.authorized(db, observation):
                        candidate_state = "NOT_AUTHORIZED"
                    elif not ready:
                        candidate_state = "NOT_LOADED"
                    else:
                        candidate_state = "NOT_ANALYZED"
                        if run_candidate:
                            experimental_monitor.analyze_one(db, model, observation)
                            db.flush()
                            stored = db.get(ExperimentalResultRow, (str(observation_id), experimental_candidate.VERSION))
                if stored is not None:
                    candidate = {"analysis": stored.payload, "analyzed_at_utc": stored.analyzed_at_utc}
                    candidate_state = "SCORED" if stored.payload.get("eligibility") == "ELIGIBLE" else "INELIGIBLE"
                context = f"{observation.platform.value}:{observation.interface_id}"
                active = references.active_for(context, observation.ssid) if observation.ssid else None
                reference = compare_reference(observation, active)
                if reference.status in ("MATCH", "DIFFERENT"):
                    persistence = reference_persistence(db, db.get(WifiObservationRow, str(observation_id)), active)
            items.append({"observation_id": str(observation_id), "scan_id": str(observation.scan_id),
                          "candidate": candidate, "candidate_state": candidate_state,
                          "reference": reference, "reference_persistence": persistence,
                          "correlation": correlations[str(observation_id)].model_dump(mode="json"),
                          "observed_configuration": {key: getattr(observation,key) for key in ("security_protocol","authentication_type","cipher","is_cached")}})
        if run_candidate:
            db.commit()
        return {"items": items}

    @app.post("/api/v1/model/experimental/evidence")
    def experimental_evidence(body: ExperimentalEvidenceRequest, db: DatabaseSession, request: Request):
        require_experimental_runtime()
        with request.app.state.experimental_lock:
            return evidence_rows(body, db, request.app.state)

    @app.post("/api/v1/model/experimental/evaluate-page")
    def evaluate_candidate_page(body: CandidatePageRequest, db: DatabaseSession, request: Request):
        require_experimental_runtime()
        with request.app.state.experimental_lock:
            try:
                return evidence_rows(body, db, request.app.state, run_candidate=True)
            except ExperimentalModelError as exc:
                db.rollback()
                raise HTTPException(status_code=409, detail=str(exc)) from exc

    @app.post("/api/v1/model/experimental/unload")
    def unload_experimental(request: Request):
        require_experimental_runtime()
        with request.app.state.experimental_lock:
            request.app.state.experimental_model = None
            request.app.state.candidate_monitor = None
            request.app.state.experimental_auto = False
            request.app.state.experimental_shared = False
            return experimental_status(request)

    @app.get("/api/v1/references", response_model=list[TrustedReference])
    def list_references(db: DatabaseSession,
                        limit: Annotated[int, Query(ge=1, le=100)] = 30,
                        offset: Annotated[int, Query(ge=0)] = 0):
        references, _ = ReferenceRepository(db).list_all(limit, offset)
        return references

    @app.get("/api/v1/references/manage", response_model=ReferenceManagementPage)
    def manage_references(db: DatabaseSession,
                          limit: Annotated[int, Query(ge=1, le=100)] = 30,
                          offset: Annotated[int, Query(ge=0, le=1000000)] = 0):
        references, total = ReferenceRepository(db).list_all(limit, offset)
        return ReferenceManagementPage(items=[reference_entry(db, ref) for ref in references],
                                       total=total, limit=limit, offset=offset)

    @app.post("/api/v1/references", response_model=ReferenceEntry, status_code=201)
    def create_reference(body: ReferenceApprovalInput, db: DatabaseSession, request: Request):
        scanner = request.app.state.scanner
        if body.interface_id not in {item.interface_id for item in scanner.interfaces()}:
            raise CollectorError("INVALID_INTERFACE", "Interface Wi-Fi indisponível", 404)
        context = f"{scanner.collector.platform.value}:{body.interface_id}"
        try:
            return approve_reference(db, body, context, settings.profile_id)
        except RecordExists as exc:
            db.rollback()
            raise HTTPException(status_code=409, detail="Active reference already exists") from exc

    @app.post("/api/v1/references/{reference_id}/revoke", response_model=ReferenceEntry)
    def revoke_registered_reference(reference_id: UUID, body: ReferenceRevocationInput,
                                    db: DatabaseSession):
        try:
            return revoke_reference(db, reference_id, settings.profile_id)
        except RelatedRecordMissing as exc:
            db.rollback()
            raise HTTPException(status_code=404, detail="Reference not found") from exc
        except RecordExists as exc:
            db.rollback()
            raise HTTPException(status_code=409, detail="Reference is not active") from exc

    @app.get("/api/v1/references/monitor/latest", response_model=ReferenceMonitorSnapshot | None)
    def reference_monitor_latest(db: DatabaseSession,
            interface_id: Annotated[str, Query(min_length=1, max_length=128)], after: datetime):
        # The existing /references policy requires a fresh signed admin grant.
        if after.utcoffset() != timedelta(0):
            raise HTTPException(status_code=422, detail="UTC activation timestamp required")
        return latest_snapshot(db, interface_id, after)

    @app.get("/api/v1/references/monitor/scans/{scan_id}", response_model=ReferenceMonitorSnapshot)
    def reference_monitor_scan(scan_id: UUID, db: DatabaseSession):
        result = snapshot_for_scan(db, scan_id)
        if result is None:
            raise HTTPException(status_code=404, detail="Completed scan not found")
        return result

    @app.get("/api/v1/references/observations/{observation_id}/compare", response_model=ReferenceComparison)
    def compare_observation_reference(observation_id: UUID, db: DatabaseSession):
        observation = ObservationRepository(db).get(observation_id)
        if observation is None:
            raise HTTPException(status_code=404, detail="OBSERVATION_NOT_FOUND")
        scan = ScanRepository(db).get(observation.scan_id)
        if scan is None or scan.status.value != "COMPLETED":
            raise HTTPException(status_code=409, detail="SCAN_NOT_COMPLETED")
        context = f"{observation.platform.value}:{observation.interface_id}"
        reference = ReferenceRepository(db).active_for(context, observation.ssid) if observation.ssid else None
        return compare_reference(observation, reference)

    @app.get("/api/v1/references/{reference_id}", response_model=TrustedReference)
    def reference_details(reference_id: UUID, db: DatabaseSession):
        ref = ReferenceRepository(db).get(reference_id)
        if ref is None:
            raise HTTPException(status_code=404, detail="Reference not found")
        return ref

    @app.get("/api/v1/analyses", response_model=AnalysisPage)
    def analysis_history(db: DatabaseSession,
                         limit: Annotated[int, Query(ge=1, le=100)] = 30,
                         offset: Annotated[int, Query(ge=0)] = 0,
                         observation_id: UUID | None = None, scan_id: UUID | None = None):
        rows, total = AnalysisRepository(db).page(limit, offset, observation_id, scan_id)
        return AnalysisPage(items=rows, total=total, limit=limit, offset=offset)

    @app.get("/api/v1/analyses/{analysis_id}", response_model=DetectionResult)
    def analysis_details(analysis_id: UUID, db: DatabaseSession):
        result = AnalysisRepository(db).get(analysis_id)
        if result is None:
            raise HTTPException(status_code=404, detail="Analysis not found")
        return result

    @app.post("/api/v1/analysis/scans/{scan_id}", response_model=AnalysisRunSummary)
    def analyze_completed_scan(scan_id: UUID, request: Request):
        try:
            return request.app.state.inference.analyze_scan(scan_id)
        except LookupError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

    @app.get("/api/v1/diagnostics")
    def diagnostics(request: Request):
        scan = request.app.state.scanner.state()
        return {"collector": scan.model_dump(mode="json"),
                "model": request.app.state.inference.state().model_dump(mode="json"),
                "inference": "LOCAL_ONLY; does not update trained model or reference"}

    @app.get("/api/v1/scanner/interfaces", response_model=list[WifiInterfaceResponse])
    def list_wifi_interfaces(request: Request):
        return request.app.state.scanner.interfaces()

    @app.get("/api/v1/scanner/status", response_model=ScannerState)
    def scanner_status(request: Request):
        return request.app.state.scanner.state()

    @app.post("/api/v1/scanner/scans", response_model=ScanSession, status_code=202)
    def request_scan(body: StartScanRequest, request: Request):
        return request.app.state.scanner.start(body.interface_id)

    @app.post("/api/v1/scanner/scans/{scan_id}/cancel")
    def cancel_scan(scan_id: UUID, request: Request):
        if not request.app.state.scanner.cancel(scan_id):
            raise CollectorError("SCAN_NOT_ACTIVE", "Varredura não está ativa", 409)
        return {"accepted": True}

    @app.get("/api/v1/scanner/periodic", response_model=PeriodicSettings)
    def get_periodic(request: Request):
        return request.app.state.scanner.periodic()

    @app.put("/api/v1/scanner/periodic", response_model=PeriodicSettings)
    def configure_periodic(config: PeriodicSettings, request: Request):
        return request.app.state.scanner.update_periodic(config)

    # Private collector contracts. No renderer IPC method is allowed to invoke these.
    @app.post("/api/v1/internal/scans", response_model=ScanSession, status_code=201)
    def record_scan(scan: ScanSession, db: DatabaseSession):
        try:
            return ScanRepository(db).create(scan)
        except RecordExists as error:
            raise HTTPException(status_code=409, detail="Scan already exists") from error

    @app.post("/api/v1/internal/scans/{scan_id}/observations", response_model=IngestResult, status_code=201)
    def record_observations(scan_id: UUID, batch: list[WifiObservation], db: DatabaseSession):
        if not 1 <= len(batch) <= 500:
            raise HTTPException(status_code=422, detail="Batch size must be between 1 and 500")
        try:
            count = ObservationRepository(db).add_many(scan_id, batch)
        except RelatedRecordMissing as error:
            raise HTTPException(status_code=404, detail="Scan not found") from error
        except RecordExists as error:
            raise HTTPException(status_code=409, detail="Observation already exists") from error
        except ValueError as error:
            raise HTTPException(status_code=422, detail="Batch does not match the scan") from error
        return IngestResult(persisted=count)

    app.include_router(build_ui_router(get_session))
    app.include_router(build_import_router())
    app.include_router(build_observability_router(get_session))
    app.include_router(build_reports_router(get_session))
    app.include_router(build_scientific_router(get_session))
    app.include_router(build_laboratory_router())
    return app
