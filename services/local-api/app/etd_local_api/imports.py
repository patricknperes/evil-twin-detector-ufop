"""Restricted CSV/JSON historical investigations, never part of ML training.

Imports use a separate store from live scans and never edit frozen model, threshold,
trusted references or the scientific dataset registry. Every HTTP operation requires
both the local API key and a one-time grant issued after remote RBAC/MFA validation.
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import logging
import math
import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select, update

from evil_twin_contracts.models import Platform, TrustedReference, WifiObservation
from .db import Storage
from .import_grants import require_import_actor
from .inference import InferenceEngine, _extract, evidence_for
from .models import HistoricalImportJobRow as Job, HistoricalImportResultRow as Result
from .repositories import ReferenceRepository

LOG = logging.getLogger(__name__)
MAX_BYTES = 8 * 1024 * 1024
MAX_ROWS = 20_000
MAX_COLUMNS = 64
MAX_FIELD = 2048
BATCH_SIZE = 100
MAX_DEPTH = 3
ALLOWED_FIELDS = ('ssid','bssid','captured_at_utc','platform','interface_id',
                  'signal_dbm','channel','frequency_mhz','security_protocol','authentication_type','cipher')
REQUIRED_FIELDS = frozenset(('ssid','bssid','captured_at_utc','platform','interface_id'))
_BSSID = re.compile(r'^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$')
_DATE_FORMAT = '%Y-%m-%dT%H:%M:%SZ'


class ImportFailure(Exception):
    def __init__(self, code: str, status: int = 422):
        self.code, self.status = code, status
        super().__init__(code)


class HistoricalImportJobView(BaseModel):
    model_config = ConfigDict(extra='forbid')
    import_id: UUID
    actor_user_id: UUID
    created_at_utc: str
    started_at_utc: str | None = None
    finished_at_utc: str | None = None
    original_filename: str
    format: Literal['CSV','JSON']
    file_sha256: str = Field(pattern=r'^[a-f0-9]{64}$')
    file_bytes: int = Field(ge=0)
    column_names: list[str]
    source_rows: int = Field(ge=0)
    field_mapping: dict[str,str]
    status: Literal['STAGED','QUEUED','RUNNING','COMPLETED','FAILED','CANCELLED']
    reference_id: UUID | None = None
    model_version: str | None = None
    artifact_sha256: str | None = None
    feature_schema_version: str | None = None
    processed_count: int = Field(ge=0)
    invalid_count: int = Field(ge=0)
    normal_count: int = Field(ge=0)
    suspicious_count: int = Field(ge=0)
    inconclusive_count: int = Field(ge=0)
    error_count: int = Field(ge=0)
    cancel_requested: bool
    error_code: str | None = None


class HistoricalImportUploadView(HistoricalImportJobView):
    preview: dict[str, Any]


class HistoricalImportResultView(BaseModel):
    model_config = ConfigDict(extra='forbid')
    import_id: UUID
    source_line: int = Field(ge=1)
    captured_at_utc: str | None
    ssid: str | None
    bssid: str | None
    status: Literal['INVALID','SEM_ANOMALIA','SUSPEITA','CONTEXTO_INSUFICIENTE','ERRO']
    reason_code: str | None
    eligibility: str | None
    score: float | None
    threshold: float | None
    reference_id: UUID | None
    model_version: str | None
    artifact_sha256: str | None
    evidence_codes: list[str]
    processing_ms: float | None
    feature_duration_ms: float | None
    inference_duration_ms: float | None


class HistoricalImportPageView(BaseModel):
    model_config = ConfigDict(extra='forbid')
    items: list[HistoricalImportJobView]
    total: int = Field(ge=0)
    limit: int = Field(ge=1,le=100)
    offset: int = Field(ge=0)


class HistoricalImportResultPageView(BaseModel):
    model_config = ConfigDict(extra='forbid')
    items: list[HistoricalImportResultView]
    total: int = Field(ge=0)
    limit: int = Field(ge=1,le=100)
    offset: int = Field(ge=0)


class HistoricalImportReportView(BaseModel):
    model_config = ConfigDict(extra='forbid')
    format: Literal['CSV','PDF']
    content_type: str
    content_base64: str
    sha256: str = Field(pattern=r'^[a-f0-9]{64}$')


class StartImport(BaseModel):
    model_config = ConfigDict(extra='forbid')
    field_mapping: dict[str, str] = Field(min_length=5, max_length=len(ALLOWED_FIELDS))
    reference_id: UUID
    model_version: str = Field(min_length=1, max_length=160)


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat()


def _json_pairs(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    obj: dict[str, Any] = {}
    for key, value in pairs:
        if key in obj:
            raise ImportFailure('JSON_DUPLICATE_KEY')
        obj[key] = value
    return obj


def _depth(value: Any, level: int = 0) -> None:
    if level > MAX_DEPTH:
        raise ImportFailure('JSON_TOO_DEEP')
    if isinstance(value, dict):
        if len(value) > MAX_COLUMNS:
            raise ImportFailure('TOO_MANY_COLUMNS')
        for key, child in value.items():
            if not isinstance(key, str) or len(key) > 128:
                raise ImportFailure('INVALID_COLUMN_NAME')
            _depth(child, level + 1)
    elif isinstance(value, list):
        if len(value) > MAX_ROWS:
            raise ImportFailure('TOO_MANY_ROWS')
        for item in value:
            _depth(item, level + 1)
    elif not (value is None or isinstance(value, (str, bool, int, float))):
        raise ImportFailure('JSON_INVALID_VALUE')


def _load_rows(data: bytes, format_name: str) -> tuple[list[str], list[tuple[int, dict[str, Any]]]]:
    if not 1 <= len(data) <= MAX_BYTES:
        raise ImportFailure('IMPORT_SIZE_INVALID', 413)
    if b'\x00' in data:
        raise ImportFailure('BINARY_FILE_REJECTED')
    try:
        text = data.decode('utf-8-sig', errors='strict')
    except UnicodeError as exc:
        raise ImportFailure('UNSUPPORTED_ENCODING') from exc
    if format_name == 'CSV':
        try:
            # No arbitrary delimiter guessing; a valid header must be unambiguous.
            sample = text[:8192]
            try:
                dialect = csv.Sniffer().sniff(sample, delimiters=',;\t')
                delimiter = dialect.delimiter
            except csv.Error:
                delimiter = ','
            previous_limit = csv.field_size_limit()
            try:
                csv.field_size_limit(MAX_FIELD)
                reader = csv.DictReader(io.StringIO(text, newline=''), delimiter=delimiter, strict=True)
                headers = reader.fieldnames or []
                if (not headers or len(headers) > MAX_COLUMNS or len(set(headers)) != len(headers)
                    or any(not h or h.strip() != h or len(h) > 128 for h in headers)):
                    raise ImportFailure('CSV_INVALID_HEADER')
                rows = []
                for index, row in enumerate(reader, 1):
                    if index > MAX_ROWS:
                        raise ImportFailure('TOO_MANY_ROWS')
                    if None in row or any(v is None for v in row.values()):
                        raise ImportFailure('CSV_MALFORMED_ROW')
                    rows.append((index, row))
            finally:
                csv.field_size_limit(previous_limit)
        except (csv.Error, OverflowError) as exc:
            raise ImportFailure('CSV_INVALID_FORMAT') from exc
    elif format_name == 'JSON':
        try:
            root = json.loads(text, object_pairs_hook=_json_pairs,
                              parse_constant=lambda _: (_ for _ in ()).throw(ImportFailure('JSON_INVALID_NUMBER')))
        except (json.JSONDecodeError, RecursionError) as exc:
            raise ImportFailure('JSON_INVALID_FORMAT') from exc
        _depth(root)
        if isinstance(root, dict) and set(root) == {'records'}:
            root = root['records']
        if not isinstance(root, list) or not root or any(not isinstance(item, dict) for item in root):
            raise ImportFailure('JSON_EXPECTED_ARRAY_OF_OBJECTS')
        if len(root) > MAX_ROWS:
            raise ImportFailure('TOO_MANY_ROWS')
        headers = sorted({key for item in root for key in item})
        if not headers or len(headers) > MAX_COLUMNS:
            raise ImportFailure('TOO_MANY_COLUMNS')
        for item in root:
            if any(isinstance(value,(list,dict)) or (isinstance(value,str) and len(value)>MAX_FIELD)
                   for value in item.values()):
                raise ImportFailure('JSON_NESTED_OR_OVERSIZE_FIELD')
        rows = list(enumerate(root, 1))
    else:
        raise ImportFailure('UNSUPPORTED_FORMAT')
    if not rows:
        raise ImportFailure('EMPTY_DATASET')
    return headers, rows


def _safe_string(value: Any, limit: int) -> str | None:
    if value is None or value == '':
        return None
    if not isinstance(value, str) or len(value) > limit or any(ord(x) < 32 for x in value):
        raise ImportFailure('INVALID_TEXT_VALUE')
    return value


def _number(value: Any, low: float, high: float, *, integer: bool = False):
    if value is None or value == '':
        return None
    if isinstance(value, bool) or not isinstance(value, (str,int,float)):
        raise ImportFailure('INVALID_NUMERIC_VALUE')
    try:
        n = float(value)
    except (TypeError, ValueError) as exc:
        raise ImportFailure('INVALID_NUMERIC_VALUE') from exc
    if not math.isfinite(n) or not low <= n <= high or (integer and not n.is_integer()):
        raise ImportFailure('INVALID_NUMERIC_RANGE')
    return int(n) if integer else n


def _converted(row: dict[str, Any], mapping: dict[str, str], job_id: str, line: int) -> WifiObservation:
    values = {key: row.get(source) for key, source in mapping.items()}
    ssid = _safe_string(values.get('ssid'), 32)
    bssid = _safe_string(values.get('bssid'), 17)
    if ssid is None or bssid is None:
        raise ImportFailure('SSID_OR_BSSID_REQUIRED')
    bssid = bssid.replace('-',':').upper()
    if not _BSSID.fullmatch(bssid) or bssid in ('00:00:00:00:00:00','FF:FF:FF:FF:FF:FF'):
        raise ImportFailure('INVALID_BSSID')
    try:
        dt = datetime.fromisoformat(str(values['captured_at_utc']).replace('Z','+00:00'))
        if dt.tzinfo is None or dt.utcoffset() != timedelta(0):
            raise ValueError()
        if dt > datetime.now(timezone.utc) + timedelta(minutes=5):
            raise ValueError()
    except (ValueError, TypeError) as exc:
        raise ImportFailure('INVALID_UTC_TIMESTAMP') from exc
    try:
        platform = Platform(values['platform'])
    except (ValueError, TypeError) as exc:
        raise ImportFailure('INVALID_PLATFORM') from exc
    if platform == Platform.ANDROID:
        raise ImportFailure('DESKTOP_MODEL_UNSUPPORTED_PLATFORM')
    interface_id = _safe_string(values['interface_id'], 128)
    if not interface_id:
        raise ImportFailure('INTERFACE_REQUIRED')
    fields = {
        'signal_dbm': _number(values.get('signal_dbm'), -140, 0),
        'channel': _number(values.get('channel'), 1, 233, integer=True),
        'frequency_mhz': _number(values.get('frequency_mhz'), 2400, 7125, integer=True),
        'security_protocol': _safe_string(values.get('security_protocol'), 100),
        'authentication_type': _safe_string(values.get('authentication_type'), 100),
        'cipher': _safe_string(values.get('cipher'), 100),
    }
    absences = {key: 'NOT_PROVIDED_IN_HISTORICAL_IMPORT' for key,val in fields.items() if val is None}
    absences.update({'is_connected':'NOT_AVAILABLE_FOR_HISTORICAL_IMPORT',
                     'is_cached':'CANNOT_VERIFY_HISTORICAL_CACHE'})
    return WifiObservation(
        observation_id=uuid4(), scan_id=UUID(job_id), captured_at_utc=dt,
        platform=platform, interface_id=interface_id, collector_version='HISTORICAL_IMPORT_V1',
        ssid=ssid, bssid=bssid, is_connected=None, is_cached=None,
        availability_flags=absences, quality_flags=['HISTORICAL_SOURCE_UNVERIFIED_ATOMICITY'],
        raw_metadata={'historical_source_line': line}, **fields)


def _public(job: Job) -> dict[str, Any]:
    return {key: getattr(job, key) for key in (
        'import_id','actor_user_id','created_at_utc','started_at_utc','finished_at_utc',
        'original_filename','format','file_sha256','file_bytes','column_names','source_rows',
        'field_mapping','status','reference_id','model_version','artifact_sha256',
        'feature_schema_version','processed_count','invalid_count','normal_count','suspicious_count',
        'inconclusive_count','error_count','cancel_requested','error_code')}


def _safe_csv(value: Any) -> str:
    text = '' if value is None else str(value)
    # Do not allow a spreadsheet to evaluate values supplied by an untrusted file.
    if text.lstrip(' \t\r\n').startswith(('=', '+','-','@')) or text.startswith(('\t','\r','\n')):
        return "'" + text
    return text


class ImportManager:
    def __init__(self, storage: Storage, data_dir: Path, inference: InferenceEngine):
        self.storage, self.inference = storage, inference
        self.folder = data_dir / 'historical_imports'
        self.folder.mkdir(parents=True, exist_ok=True, mode=0o700)
        if os.name != 'nt':
            self.folder.chmod(0o700)
        self.executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix='etd-historical-import')
        self.lock = threading.Lock()
        self.active: str | None = None
        self.leases: dict[str, float] = {}
        self.stop_requested=threading.Event()
        with storage.session() as db:
            interrupted=db.scalars(select(Job).where(Job.status.in_(['RUNNING','QUEUED']))).all()
            for job in interrupted:
                job.status='FAILED'
                job.error_code='IMPORT_INTERRUPTED'
                job.finished_at_utc=utcnow()
                (self.folder/job.storage_name).unlink(missing_ok=True)
            # Unprocessed uploaded files are not retained indefinitely.
            cutoff=datetime.now(timezone.utc)-timedelta(hours=24)
            for job in db.scalars(select(Job).where(Job.status=='STAGED')).all():
                try:
                    expired=datetime.fromisoformat(job.created_at_utc)<cutoff
                except (ValueError,TypeError):
                    expired=True
                if expired:
                    job.status='FAILED'
                    job.error_code='IMPORT_STAGING_EXPIRED'
                    job.finished_at_utc=utcnow()
                    (self.folder/job.storage_name).unlink(missing_ok=True)
            db.commit()

    def close(self):
        self.stop_requested.set()
        self.executor.shutdown(wait=True, cancel_futures=False)

    def _own(self, db, import_id: UUID, actor: str) -> Job:
        job = db.get(Job, str(import_id))
        if not job or job.actor_user_id != actor:
            raise ImportFailure('IMPORT_NOT_FOUND', 404)
        return job

    def upload(self, actor: str, filename: str, data: bytes) -> dict[str, Any]:
        if (len(filename) > 200 or any(c in filename for c in '/\\\0\r\n')
                or filename in {'.','..'}):
            raise ImportFailure('INVALID_FILENAME')
        ext = Path(filename).suffix.lower()
        if ext not in {'.csv','.json'}:
            raise ImportFailure('UNSUPPORTED_EXTENSION')
        fmt = 'CSV' if ext == '.csv' else 'JSON'
        headers, rows = _load_rows(data, fmt)
        import_id = str(uuid4())
        storage_name = uuid4().hex + '.data'
        path = self.folder / storage_name
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        try:
            with os.fdopen(fd,'wb') as output:
                output.write(data)
        except Exception:
            path.unlink(missing_ok=True)
            raise
        job = Job(import_id=import_id, actor_user_id=actor, created_at_utc=utcnow(),
                  original_filename=filename, format=fmt, file_sha256=hashlib.sha256(data).hexdigest(),
                  file_bytes=len(data), storage_name=storage_name, column_names=headers,
                  source_rows=len(rows), field_mapping={}, status='STAGED',
                  processed_count=0, invalid_count=0, normal_count=0, suspicious_count=0,
                  inconclusive_count=0, error_count=0, cancel_requested=False)
        try:
            with self.storage.session() as db:
                db.add(job)
                db.commit()
        except Exception:
            path.unlink(missing_ok=True)
            raise
        return {**_public(job), 'preview': {'columns': headers, 'row_count':len(rows)}}

    def page(self, actor: str, limit: int, offset: int) -> dict[str, Any]:
        with self.storage.session() as db:
            stmt=select(Job).where(Job.actor_user_id == actor)
            total=db.scalar(select(func.count()).select_from(Job).where(Job.actor_user_id == actor)) or 0
            rows=db.scalars(stmt.order_by(Job.created_at_utc.desc(),Job.import_id).limit(limit).offset(offset)).all()
            return {'items':[_public(x) for x in rows], 'total':total,'limit':limit,'offset':offset}

    def details(self, actor: str, import_id: UUID) -> dict[str, Any]:
        with self.storage.session() as db:
            job=self._own(db,import_id,actor)
            # A successful call is already authorized remotely and locally. Renew
            # only the matching job's bounded worker lease; never elevate privileges.
            if job.status in {'RUNNING','QUEUED'}:
                with self.lock:
                    self.leases[str(import_id)]=time.monotonic()+90
            return _public(job)

    def start(self, actor: str, import_id: UUID, settings: StartImport) -> dict[str, Any]:
        with self.lock:
            if self.active:
                raise ImportFailure('OTHER_IMPORT_RUNNING',409)
            with self.storage.session() as db:
                job=self._own(db,import_id,actor)
                if job.status != 'STAGED':
                    raise ImportFailure('IMPORT_NOT_STAGED',409)
                mapping=settings.field_mapping
                if (set(mapping)-set(ALLOWED_FIELDS) or not REQUIRED_FIELDS <= set(mapping)
                    or len(set(mapping.values())) != len(mapping.values())
                    or any(value not in job.column_names for value in mapping.values())):
                    raise ImportFailure('INVALID_FIELD_MAPPING')
                release=self.inference.loader.loaded
                if not release or not self.inference.state().available:
                    raise ImportFailure('MODEL_NOT_ACTIVATED',409)
                if settings.model_version != release.manifest.model_version:
                    raise ImportFailure('MODEL_VERSION_MISMATCH',409)
                reference=ReferenceRepository(db).get(settings.reference_id)
                if reference is None or not reference.frozen:
                    raise ImportFailure('APPROVED_REFERENCE_REQUIRED',409)
                if ReferenceRepository(db).active_for(reference.context_id,reference.ssid) is None:
                    raise ImportFailure('APPROVED_REFERENCE_REQUIRED',409)
                active=ReferenceRepository(db).active_for(reference.context_id,reference.ssid)
                if active is None or active.reference_id != settings.reference_id:
                    raise ImportFailure('REFERENCE_VERSION_NOT_ACTIVE',409)
                # No historical upload can attest that rows were part of one atomic scan.
                # Context-only models require such proof and cannot be scored from imports.
                from .inference import _json, SCHEMA_FILE
                schema = _json(SCHEMA_FILE)
                profile=schema['profiles'][release.profile]
                if profile['requires_verified_atomic_scan']:
                    raise ImportFailure('HISTORICAL_ATOMIC_CONTEXT_UNVERIFIED',409)
                job.field_mapping=mapping
                job.reference_id=str(settings.reference_id)
                job.model_version=release.manifest.model_version
                job.artifact_sha256=release.manifest.model_sha256
                job.feature_schema_version=release.manifest.feature_schema_version
                job.status='QUEUED'
                db.commit()
                result=_public(job)
            self.active=str(import_id)
            self.leases[str(import_id)]=time.monotonic()+90
            try:
                self.executor.submit(self._run, str(import_id), release, reference)
            except RuntimeError:
                self.active=None
                self.leases.pop(str(import_id),None)
                raise ImportFailure('IMPORT_WORKER_UNAVAILABLE',503)
            return result

    def cancel(self, actor: str, import_id: UUID) -> dict[str, Any]:
        with self.storage.session() as db:
            job=self._own(db,import_id,actor)
            if job.status=='STAGED':
                job.status='CANCELLED';job.finished_at_utc=utcnow()
                (self.folder / job.storage_name).unlink(missing_ok=True)
            elif job.status in {'RUNNING','QUEUED'}:
                job.cancel_requested=True
            else:
                raise ImportFailure('IMPORT_ALREADY_FINISHED',409)
            db.commit()
            return _public(job)

    def _run(self, job_id: str, release, reference: TrustedReference) -> None:
        try:
            with self.storage.session() as db:
                job=db.get(Job,job_id)
                if not job:return
                job.status='RUNNING';job.started_at_utc=utcnow()
                db.commit()
                source=(self.folder/job.storage_name)
                if source.is_symlink() or not source.is_file():
                    raise ImportFailure('IMPORT_STORAGE_UNSAFE')
                data=source.read_bytes()
                if len(data)!=job.file_bytes or hashlib.sha256(data).hexdigest()!=job.file_sha256:
                    raise ImportFailure('FILE_DIGEST_MISMATCH')
                _, rows=_load_rows(data,job.format)
                mapping=dict(job.field_mapping)
            for start in range(0,len(rows),BATCH_SIZE):
                if self.stop_requested.is_set():
                    raise ImportFailure('IMPORT_INTERRUPTED',503)
                with self.lock:
                    lease=self.leases.get(job_id,0.0)
                if time.monotonic()>lease:
                    raise ImportFailure('ADMIN_LEASE_EXPIRED',503)
                with self.storage.session() as db:
                    job=db.get(Job,job_id)
                    if job.cancel_requested:
                        job.status='CANCELLED';job.finished_at_utc=utcnow()
                        db.commit()
                        (self.folder/job.storage_name).unlink(missing_ok=True)
                        return
                    for line, raw in rows[start:start+BATCH_SIZE]:
                        started=time.perf_counter()
                        outcome=self._one(job_id,line,raw,mapping,reference,release)
                        outcome.processing_ms=max(0,(time.perf_counter()-started)*1000)
                        db.add(outcome)
                        job.processed_count+=1
                        if outcome.status=='INVALID':job.invalid_count+=1
                        elif outcome.status=='SEM_ANOMALIA':job.normal_count+=1
                        elif outcome.status=='SUSPEITA':job.suspicious_count+=1
                        elif outcome.status=='ERRO':job.error_count+=1
                        else:job.inconclusive_count+=1
                    db.commit()
            with self.storage.session() as db:
                job=db.get(Job,job_id)
                job.status='COMPLETED';job.finished_at_utc=utcnow()
                db.commit()
                (self.folder/job.storage_name).unlink(missing_ok=True)
        except Exception as exc:
            LOG.warning('Historical import failed: exception_type=%s',type(exc).__name__)
            with self.storage.session() as db:
                job=db.get(Job,job_id)
                if job:
                    job.status='FAILED';job.error_code=exc.code if isinstance(exc,ImportFailure) else 'IMPORT_PROCESSING_FAILED'
                    job.finished_at_utc=utcnow();db.commit()
                    (self.folder/job.storage_name).unlink(missing_ok=True)
        finally:
            with self.lock:
                self.leases.pop(job_id,None)
                if self.active == job_id:self.active=None

    @staticmethod
    def _one(job_id:str,line:int,raw:dict,mapping:dict,reference:TrustedReference,release) -> Result:
        obj=dict(import_id=job_id,source_line=line,ssid=None,bssid=None,captured_at_utc=None,
                 status='INVALID',reason_code=None,eligibility=None,score=None,threshold=None,
                 reference_id=str(reference.reference_id), model_version=release.manifest.model_version,
                 artifact_sha256=release.manifest.model_sha256, evidence_codes=[],processing_ms=None,
                 feature_duration_ms=None,inference_duration_ms=None)
        try:
            record=_converted(raw,mapping,job_id,line)
            obj.update(ssid=record.ssid,bssid=record.bssid,captured_at_utc=record.captured_at_utc.isoformat())
            if f'{record.platform.value}:{record.interface_id}' != reference.context_id or record.ssid != reference.ssid:
                obj.update(status='CONTEXTO_INSUFICIENTE',reason_code='REFERENCE_CONTEXT_MISMATCH',
                           eligibility='INSUFFICIENT_CONTEXT',evidence_codes=['REFERENCE_CONTEXT_MISMATCH'])
            else:
                evidence=evidence_for(record,reference)
                # The individual row is not attested as an atomic scan, no peer data is guessed.
                feature_started=time.perf_counter()
                try:
                    values, missing, eligibility=_extract(record,[record],release,atomic_verified=False)
                finally:
                    obj['feature_duration_ms']=max(0.0,(time.perf_counter()-feature_started)*1000)
                if eligibility.value=='ELIGIBLE':
                    inference_started=time.perf_counter()
                    try:
                        score=release.score(values)
                    finally:
                        obj['inference_duration_ms']=max(0.0,(time.perf_counter()-inference_started)*1000)
                    obj.update(status='SUSPEITA' if score>release.manifest.threshold else 'SEM_ANOMALIA',
                               score=score,threshold=release.manifest.threshold,eligibility='ELIGIBLE',
                               evidence_codes=evidence)
                else:
                    code=next(iter(missing.values()), eligibility.value)
                    obj.update(status='CONTEXTO_INSUFICIENTE',reason_code=code,
                               eligibility=eligibility.value,evidence_codes=evidence+[code])
        except ImportFailure as exc:
            obj.update(status='INVALID',reason_code=exc.code,evidence_codes=[exc.code])
        except Exception as exc:
            LOG.warning('Historical row evaluation failed: exception_type=%s',type(exc).__name__)
            obj.update(status='ERRO',reason_code='INFERENCE_FAILED',evidence_codes=['INFERENCE_FAILED'])
        return Result(**obj)

    def records(self, actor: str, import_id: UUID, limit:int, offset:int, status:str|None) -> dict:
        with self.storage.session() as db:
            self._own(db,import_id,actor)
            stmt=select(Result).where(Result.import_id==str(import_id))
            count=select(func.count()).select_from(Result).where(Result.import_id==str(import_id))
            if status:
                stmt=stmt.where(Result.status==status)
                count=count.where(Result.status==status)
            rows=db.scalars(stmt.order_by(Result.source_line).limit(limit).offset(offset)).all()
            return {'items':[{k:getattr(r,k) for k in ('import_id','source_line','captured_at_utc',
                'ssid','bssid','status','reason_code','eligibility','score','threshold',
                'reference_id','model_version','artifact_sha256','evidence_codes','processing_ms',
                'feature_duration_ms','inference_duration_ms')}
                for r in rows],'total':db.scalar(count) or 0,'limit':limit,'offset':offset}

    def export(self, actor: str, import_id:UUID, fmt:str, status:str|None) -> tuple[bytes,str]:
        with self.storage.session() as db:
            job=self._own(db,import_id,actor)
            stmt=select(Result).where(Result.import_id==str(import_id))
            if status:stmt=stmt.where(Result.status==status)
            rows=db.scalars(stmt.order_by(Result.source_line).limit(MAX_ROWS)).all()
            if fmt=='CSV':
                stream=io.StringIO()
                writer=csv.writer(stream,lineterminator='\r\n')
                writer.writerow(['source_line','captured_at_utc','ssid','bssid_masked','status','reason_code',
                                 'score','threshold','model_version','reference_id','evidence_codes',
                                 'feature_duration_ms','inference_duration_ms'])
                for r in rows:
                    bssid=r.bssid[:8]+'**:**:**' if r.bssid else ''
                    writer.writerow([_safe_csv(x) for x in (r.source_line,r.captured_at_utc,r.ssid,
                        bssid,r.status,r.reason_code,r.score,r.threshold,r.model_version,
                        r.reference_id,';'.join(r.evidence_codes),r.feature_duration_ms,r.inference_duration_ms)])
                return stream.getvalue().encode('utf-8-sig'), 'text/csv'
            if fmt!='PDF':raise ImportFailure('UNSUPPORTED_REPORT_FORMAT')
            from reportlab.pdfgen.canvas import Canvas
            from reportlab.lib.pagesizes import A4
            import textwrap
            output=io.BytesIO()
            pdf=Canvas(output,pagesize=A4,pageCompression=1)
            width,height=A4
            def page():
                pdf.showPage();pdf.setFont('Helvetica',9);return height-45
            pdf.setTitle('Evil Twin Detector - Analise Historica')
            pdf.setFont('Helvetica-Bold',13)
            pdf.drawString(38,height-45,'Evil Twin Detector - Analise historica')
            pdf.setFont('Helvetica',9)
            y=height-75
            summary=[('Importacao',job.import_id),('SHA-256',job.file_sha256),
                     ('Modelo',job.model_version or 'Indisponivel'),('Referencia',job.reference_id or 'Nao definida'),
                     ('Status',job.status),('Registros',str(job.source_rows)),
                     ('Processados',str(job.processed_count)),('Invalidos',str(job.invalid_count)),
                     ('Sem anomalia',str(job.normal_count)),('Suspeitos',str(job.suspicious_count)),
                     ('Inconclusivos',str(job.inconclusive_count)),('Erros tecnicos',str(job.error_count))]
            for label,value in summary:
                pdf.drawString(38,y,f'{label}: {value[:94]}');y-=15
            y-=15
            pdf.drawString(38,y,'Anomalia estatistica nao comprova ataque Evil Twin.')
            y-=30
            for row in rows:
                if y < 60:y=page()
                line=f'{row.source_line} | {row.status} | {row.reason_code or "-"} | {str(row.ssid or "-")[:40]}'
                # ReportLab Helvetica cannot print arbitrary Unicode safely. Preserve as Latin-1 replacement.
                pdf.drawString(38,y,line.encode('latin-1','replace').decode('latin-1')[:110]);y-=13
            pdf.save()
            return output.getvalue(),'application/pdf'


def build_import_router() -> APIRouter:
    router=APIRouter(prefix='/api/v1/admin/imports')

    def manager(request:Request) -> ImportManager:
        return request.app.state.import_manager

    @router.post('/upload',status_code=201,response_model=HistoricalImportUploadView)
    async def upload(request:Request, actor:str=Depends(require_import_actor)):
        from urllib.parse import unquote
        name=unquote(request.headers.get('x-etd-filename',''),encoding='utf-8',errors='strict')
        return manager(request).upload(actor,name,await request.body())

    @router.get('',response_model=HistoricalImportPageView)
    def page(request:Request,actor:str=Depends(require_import_actor),
             limit:int=Query(20,ge=1,le=100),offset:int=Query(0,ge=0)):
        return manager(request).page(actor,limit,offset)

    @router.get('/{import_id}',response_model=HistoricalImportJobView)
    def details(import_id:UUID,request:Request,actor:str=Depends(require_import_actor)):
        return manager(request).details(actor,import_id)

    @router.post('/{import_id}/start',status_code=202,response_model=HistoricalImportJobView)
    def start(import_id:UUID,body:StartImport,request:Request,actor:str=Depends(require_import_actor)):
        return manager(request).start(actor,import_id,body)

    @router.post('/{import_id}/cancel',response_model=HistoricalImportJobView)
    def cancel(import_id:UUID,request:Request,actor:str=Depends(require_import_actor)):
        return manager(request).cancel(actor,import_id)

    @router.get('/{import_id}/results',response_model=HistoricalImportResultPageView)
    def results(import_id:UUID,request:Request,actor:str=Depends(require_import_actor),
                limit:int=Query(30,ge=1,le=100),offset:int=Query(0,ge=0),
                status:str|None=Query(None,pattern=r'^(INVALID|SEM_ANOMALIA|SUSPEITA|CONTEXTO_INSUFICIENTE|ERRO)$')):
        return manager(request).records(actor,import_id,limit,offset,status)

    @router.get('/{import_id}/export',response_model=HistoricalImportReportView)
    def export(import_id:UUID,request:Request,actor:str=Depends(require_import_actor),
               format:str=Query('CSV',pattern=r'^(CSV|PDF)$'),
               status:str|None=Query(None,pattern=r'^(INVALID|SEM_ANOMALIA|SUSPEITA|CONTEXTO_INSUFICIENTE|ERRO)$')):
        payload,mime=manager(request).export(actor,import_id,format,status)
        import base64
        return {'format':format,'content_type':mime,'content_base64':base64.b64encode(payload).decode('ascii'),
                'sha256':hashlib.sha256(payload).hexdigest()}

    return router
