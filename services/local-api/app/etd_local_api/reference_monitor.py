"""R11.05.01: read-only current-reference snapshot of a new completed scan."""
from datetime import datetime, timezone
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import LocalScan
from .reference_comparison import ReferenceComparison, compare_reference
from .repositories import ObservationRepository, ReferenceRepository, ScanRepository


class ReferenceMonitorCounts(BaseModel):
    model_config = ConfigDict(extra='forbid')
    MATCH: int = Field(default=0, ge=0)
    DIFFERENT: int = Field(default=0, ge=0)
    NO_REFERENCE: int = Field(default=0, ge=0)
    INSUFFICIENT_CONTEXT: int = Field(default=0, ge=0)


class ReferenceMonitorDivergence(ReferenceComparison):
    ssid: str
    status: Literal['DIFFERENT']


class ReferenceMonitorSnapshot(BaseModel):
    model_config = ConfigDict(extra='forbid')
    scan_id: UUID
    source: Literal['MANUAL', 'PERIODIC']
    requested_at_utc: datetime
    finished_at_utc: datetime
    compared_at_utc: datetime
    counts: ReferenceMonitorCounts
    total: int = Field(ge=0)
    divergences: list[ReferenceMonitorDivergence] = Field(max_length=20)


def latest_snapshot(db: Session, interface_id: str, after: datetime) -> ReferenceMonitorSnapshot | None:
    """No collector, estimator or writes: query only the selected adapter and current profile.

    A new scan must have started after activation. Re-query the current reference
    on each poll, so revocation takes effect without resurrecting older revisions.
    A snapshot is a view, not an event log or an attack verdict.
    """
    scan_id = db.scalar(select(LocalScan.scan_id).where(
        LocalScan.interface_id == interface_id,
        LocalScan.status == 'COMPLETED',
        LocalScan.finished_at_utc.is_not(None),
    ).order_by(func.julianday(LocalScan.requested_at_utc).desc(), LocalScan.scan_id.desc()).limit(1))
    if scan_id is None:
        return None
    scan = ScanRepository(db).get(UUID(scan_id))
    if scan is None or scan.finished_at_utc is None or scan.requested_at_utc < after:
        return None
    return snapshot_for_scan(db, scan.scan_id)


def snapshot_for_scan(db: Session, scan_id: UUID) -> ReferenceMonitorSnapshot | None:
    """Explicit read of a completed scan against current references, not historical truth."""
    scan = ScanRepository(db).get(scan_id)
    if scan is None or scan.status.value != 'COMPLETED' or scan.finished_at_utc is None:
        return None
    counts = dict(MATCH=0, DIFFERENT=0, NO_REFERENCE=0, INSUFFICIENT_CONTEXT=0)
    divergences = []
    # Cache reference lookup for this snapshot only. Never cache across requests.
    references = {}
    observations = ObservationRepository(db)
    repo = ReferenceRepository(db)
    offset = 0
    while True:
        items, total = observations.page(limit=100, offset=offset, scan_id=scan.scan_id)
        for obs in items:
            key = (f'{obs.platform.value}:{obs.interface_id}', obs.ssid)
            if key not in references:
                references[key] = repo.active_for(*key) if obs.ssid else None
            result = compare_reference(obs, references[key])
            counts[result.status] += 1
            if result.status == 'DIFFERENT' and len(divergences) < 20:
                divergences.append(ReferenceMonitorDivergence(**result.model_dump(), ssid=obs.ssid))
        offset += len(items)
        if not items or offset >= total:
            break
    return ReferenceMonitorSnapshot(scan_id=scan.scan_id, source=scan.source,
        requested_at_utc=scan.requested_at_utc, finished_at_utc=scan.finished_at_utc,
        compared_at_utc=datetime.now(timezone.utc), counts=ReferenceMonitorCounts(**counts),
        total=sum(counts.values()), divergences=divergences)
