"""Serialized local scans and persistent periodic policy; no ML or simulated APs."""

from __future__ import annotations

import logging
import threading
import time
from datetime import datetime, timezone
from typing import Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.exc import IntegrityError

from evil_twin_contracts.models import ScanSession, ScanStatus

from .collectors.base import CollectorError, ScanCancelled, WifiCollector
from .collectors.normalization import normalize_scan
from .db import Storage
from .models import DeviceSetting
from .observability import upsert_scan_metrics
from .repositories import ScanRepository
from .source_provenance import capture_source_provenance

LOGGER = logging.getLogger(__name__)
COLLECTOR_VERSION = "2.0.0-v23"
PERIODIC_KEY = "scanner_periodic"


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PeriodicSettings(StrictModel):
    enabled: bool = False
    interface_id: str | None = Field(default=None, max_length=128)
    interval_seconds: int = Field(default=180, ge=120, le=86400)


class StartScanRequest(StrictModel):
    interface_id: str = Field(min_length=1, max_length=128)


class WifiInterfaceResponse(StrictModel):
    interface_id: str
    description: str
    state: str
    radio_enabled: bool | None


class ScannerState(StrictModel):
    platform: Literal["WINDOWS", "LINUX"]
    service_available: bool
    active_scan_id: UUID | None
    active_interface_id: str | None
    collector_status: str
    collector_reason_code: str | None
    permissions_status: str
    permissions_reason_code: str | None
    last_scan_id: UUID | None
    periodic: PeriodicSettings


class ScannerCoordinator:
    def __init__(self, collector: WifiCollector, storage: Storage, *, on_scan_complete=None):
        self.collector = collector
        self.storage = storage
        self._source_provenance = capture_source_provenance()
        self._on_scan_complete = on_scan_complete
        self._lock = threading.RLock()
        self._active_scan_id: UUID | None = None
        self._active_interface_id: str | None = None
        self._cancel: threading.Event | None = None
        self._scan_thread: threading.Thread | None = None
        self._stop = threading.Event()
        self._changed = threading.Event()
        self._periodic = self._read_periodic()
        with self.storage.session() as session:
            ScanRepository(session).recover_interrupted()
        self._scheduler = threading.Thread(target=self._periodic_loop, name="etd-periodic-scanner", daemon=True)
        self._scheduler.start()

    def _read_periodic(self) -> PeriodicSettings:
        with self.storage.session() as db:
            setting = db.get(DeviceSetting, PERIODIC_KEY)
            if setting is None:
                return PeriodicSettings()
            try:
                return PeriodicSettings.model_validate(setting.value)
            except ValueError:
                LOGGER.warning("Invalid persisted scanner preferences; periodic scanning disabled")
                return PeriodicSettings()

    def periodic(self) -> PeriodicSettings:
        with self._lock:
            return self._periodic.model_copy()

    def update_periodic(self, value: PeriodicSettings) -> PeriodicSettings:
        if value.enabled:
            if value.interface_id is None:
                raise CollectorError("INVALID_INTERFACE", "Selecione uma interface para a varredura periódica", 422)
            self._validate_interface(value.interface_id)
        with self._lock:
            with self.storage.session() as db:
                db.merge(DeviceSetting(
                    key=PERIODIC_KEY,
                    value=value.model_dump(mode="json"),
                    updated_at_utc=datetime.now(timezone.utc).isoformat(),
                ))
                db.commit()
            self._periodic = value.model_copy()
            self._changed.set()
            return self._periodic.model_copy()

    def interfaces(self) -> list[WifiInterfaceResponse]:
        return [WifiInterfaceResponse(**vars(item)) for item in self.collector.list_interfaces()]

    def _validate_interface(self, interface_id: str) -> None:
        available = {item.interface_id for item in self.collector.list_interfaces()}
        if interface_id not in available:
            raise CollectorError("INVALID_INTERFACE", "Interface Wi-Fi selecionada não está disponível", 404)

    def state(self) -> ScannerState:
        # A denied permission can be shown before a scan; actual runtime calls
        # may still discover a new permission denial after this inspection.
        health = self.collector.health()
        permissions = self.collector.permissions()
        with self.storage.session() as db:
            latest, _ = ScanRepository(db).page(limit=1, offset=0)
        with self._lock:
            return ScannerState(
                platform=self.collector.platform.value,
                service_available=health.status == "READY",
                active_scan_id=self._active_scan_id,
                active_interface_id=self._active_interface_id,
                collector_status=health.status,
                collector_reason_code=health.reason_code,
                permissions_status=permissions.status,
                permissions_reason_code=permissions.reason_code,
                last_scan_id=latest[0].scan_id if latest else None,
                periodic=self._periodic.model_copy(),
            )

    def start(self, interface_id: str, source: Literal["MANUAL", "PERIODIC"] = "MANUAL") -> ScanSession:
        with self._lock:
            if self._stop.is_set():
                raise CollectorError("SCANNER_STOPPED", "O scanner está encerrando", 503)
            if self._active_scan_id is not None:
                raise CollectorError("SCAN_ALREADY_RUNNING", "Já existe uma varredura em andamento", 409)
            self._validate_interface(interface_id)
            record = ScanSession(
                scan_id=uuid4(), platform=self.collector.platform,
                interface_id=interface_id,
                requested_at_utc=datetime.now(timezone.utc), finished_at_utc=None,
                status=ScanStatus.RUNNING, source=source, error_code=None, duration_ms=None,
            )
            with self.storage.session() as db:
                ScanRepository(db).create(record)
            self._active_scan_id = record.scan_id
            self._active_interface_id = interface_id
            self._cancel = threading.Event()
            acquisition_config = {
                'source': source,
                'requested_at_utc': (
                    record.requested_at_utc.isoformat()
                ),
                'periodic_enabled': self._periodic.enabled,
                'configured_interval_seconds': (
                    self._periodic.interval_seconds
                ),
                'configured_interface_matches': (
                    self._periodic.interface_id == interface_id
                ),
                'collector_timeout_seconds': 15,
            }
            worker = threading.Thread(
                target=self._run_scan,
                args=(
                    record,
                    self._cancel,
                    acquisition_config,
                ),
                name="etd-native-wifi-scan", daemon=True,
            )
            self._scan_thread = worker
            worker.start()
            return record

    def _run_scan(
        self,
        record: ScanSession,
        cancel: threading.Event,
        acquisition_config: dict,
    ) -> None:
        started = time.monotonic()
        cpu_started = time.process_time()
        scan_ms: float | None = None
        normalize_ms: float | None = None
        persistence_ms: float | None = None
        analysis_ms: float | None = None
        count_observations = 0
        status = ScanStatus.COMPLETED
        failure_code: str | None = None
        try:
            result = self.collector.scan(
                record.interface_id,
                cancel,
                timeout_seconds=(
                    acquisition_config[
                        'collector_timeout_seconds'
                    ]
                ),
            )
            scan_ms = (time.monotonic() - started) * 1000
            if cancel.is_set():
                raise ScanCancelled()
            normalize_started = time.perf_counter()

            observations = normalize_scan(
                result,
                record.scan_id,
                self.collector.platform,
                COLLECTOR_VERSION,
            )


            normalize_started = time.perf_counter()

            observations = normalize_scan(
                result,
                record.scan_id,
                self.collector.platform,
                COLLECTOR_VERSION,
            )

            observations = [
                observation.model_copy(
                    update={
                        'raw_metadata': {
                            **observation.raw_metadata,
                            'etd_source_provenance': dict(
                                self._source_provenance
                            ),
                            'etd_acquisition_config': dict(
                                acquisition_config
                            ),
                        }
                    }
                )
                for observation in observations
            ]

            normalize_ms = (
                time.perf_counter() - normalize_started
            ) * 1000

            if cancel.is_set():
                raise ScanCancelled()

            persistence_started = time.perf_counter()


            normalize_ms = (
                time.perf_counter() - normalize_started
            ) * 1000

            if cancel.is_set():
                raise ScanCancelled()
            persistence_started = time.perf_counter()
            with self.storage.session() as db:
                ScanRepository(db).complete_with_observations(
                    record.scan_id, observations, (time.monotonic() - started) * 1000,
                )
            persistence_ms = (time.perf_counter() - persistence_started) * 1000
            count_observations = len(observations)
            if self._on_scan_complete and not cancel.is_set():
                analysis_started = time.perf_counter()
                try:
                    self._on_scan_complete(record.scan_id)
                    analysis_ms = (time.perf_counter() - analysis_started) * 1000
                except Exception as exc:
                    # Collected observations remain valid when analysis fails.
                    LOGGER.error("Post-scan analysis did not finish: %s", type(exc).__name__)
            return
        except ScanCancelled:
            status = ScanStatus.CANCELLED
            failure_code = "SCAN_CANCELLED"
        except CollectorError as exc:
            status, failure_code = ScanStatus.FAILED, exc.code
            LOGGER.warning("Wi-Fi scan failed: %s", exc.code)
        except Exception as exc:
            status, failure_code = ScanStatus.FAILED, "SCAN_INTERNAL_ERROR"
            LOGGER.error("Scan worker failed: %s", type(exc).__name__)
        finally:
            if status != ScanStatus.COMPLETED:
                try:
                    with self.storage.session() as db:
                        ScanRepository(db).finalize(
                            record.scan_id, status, failure_code, (time.monotonic() - started) * 1000,
                        )
                except Exception as exc:
                    LOGGER.error("Could not persist scan failure state: %s", type(exc).__name__)
            try:
                with self.storage.session() as db:
                    upsert_scan_metrics(
                        db, scan_id=record.scan_id, observation_count=count_observations,
                        scan_ms=scan_ms, normalize_ms=normalize_ms, persistence_ms=persistence_ms,
                        end_to_end_ms=(time.monotonic() - started) * 1000,
                        process_cpu_ms=max(0.0, (time.process_time() - cpu_started) * 1000),
                    )
                    from .models import ScanPerformanceRow
                    if analysis_ms is not None:
                        metric = db.get(ScanPerformanceRow, str(record.scan_id))
                        if metric is not None:
                            metric.analysis_duration_ms = analysis_ms
                            db.commit()
            except Exception as exc:
                LOGGER.error('Could not persist scan metrics: %s', type(exc).__name__)
            with self._lock:
                if self._active_scan_id == record.scan_id:
                    self._active_scan_id = None
                    self._active_interface_id = None
                    self._cancel = None
                    self._scan_thread = None

    def cancel(self, scan_id: UUID) -> bool:
        with self._lock:
            if scan_id != self._active_scan_id or self._cancel is None:
                return False
            self._cancel.set()
            return True

    def _periodic_loop(self) -> None:
        while not self._stop.is_set():
            config = self.periodic()
            if not config.enabled or not config.interface_id:
                self._changed.wait(2)
                self._changed.clear()
                continue
            # The schedule is best effort: unavailable devices, sleep and OS scan
            # throttling can change the actual interval. Never overlap scans.
            changed = self._changed.wait(config.interval_seconds)
            self._changed.clear()
            if changed or self._stop.is_set():
                continue
            try:
                self.start(config.interface_id, source="PERIODIC")
            except CollectorError as exc:
                # No fake scan row on a missing adapter; try at the next interval.
                LOGGER.warning("Periodic scan not started: %s", exc.code)
            except Exception as exc:
                LOGGER.error("Periodic scheduler error: %s", type(exc).__name__)

    def close(self) -> None:
        self._stop.set()
        self._changed.set()
        with self._lock:
            if self._cancel is not None:
                self._cancel.set()
            thread = self._scan_thread
        if thread and thread.is_alive():
            thread.join(timeout=20)
        self._scheduler.join(timeout=2)
