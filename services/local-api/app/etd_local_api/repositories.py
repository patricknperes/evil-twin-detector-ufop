"""Transactional repositories: no sample data or implicit training on persistence."""

from datetime import datetime, timezone
from uuid import UUID, uuid4

from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from evil_twin_contracts.models import DetectionResult, ScanSession, ScanStatus, TrustedReference, WifiObservation

from .models import AnalysisResultRow, LocalScan, ReferenceApprovalEvent, TrustedNetworkReference, WifiObservationRow


class RecordExists(Exception):
    pass


class RelatedRecordMissing(Exception):
    pass


def _row_to_contract(model, row):
    keys = model.model_fields
    return model.model_validate({key: getattr(row, key) for key in keys})


def _record_values(contract):
    # JSON mode formats UUID and aware UTC datetimes without losing original fields.
    return contract.model_dump(mode="json")


class ScanRepository:
    def __init__(self, session: Session):
        self.session = session

    def create(self, record: ScanSession) -> ScanSession:
        self.session.add(LocalScan(**_record_values(record)))
        try:
            self.session.commit()
        except IntegrityError as error:
            self.session.rollback()
            raise RecordExists("scan_id is already in use") from error
        return record

    def recover_interrupted(self) -> int:
        """On service restart, previous workers cannot still be running."""
        result = self.session.execute(
            update(LocalScan).where(LocalScan.status.in_(["PENDING", "RUNNING"]))
            .values(status="FAILED", error_code="SERVICE_INTERRUPTED",
                    finished_at_utc=datetime.now(timezone.utc).isoformat())
        )
        self.session.commit()
        return result.rowcount

    def finalize(self, scan_id: UUID, status: ScanStatus, error_code: str | None, duration_ms: float) -> None:
        row = self.session.get(LocalScan, str(scan_id))
        if row is None:
            raise RelatedRecordMissing("Scan no longer exists")
        if row.status not in {"PENDING", "RUNNING"}:
            raise RecordExists("Scan already finalized")
        row.status = status.value
        row.error_code = error_code
        row.duration_ms = max(0.0, duration_ms)
        row.finished_at_utc = datetime.now(timezone.utc).isoformat()
        self.session.commit()

    def complete_with_observations(
        self, scan_id: UUID, records: list[WifiObservation], duration_ms: float,
    ) -> None:
        """Commit observations and COMPLETED state as one atomic transaction."""
        row = self.session.get(LocalScan, str(scan_id))
        if row is None:
            raise RelatedRecordMissing("Scan does not exist")
        if row.status != "RUNNING":
            raise RecordExists("Scan already finalized")
        if any(record.scan_id != scan_id or record.platform.value != row.platform
               or record.interface_id != row.interface_id for record in records):
            raise ValueError("Scan observations do not match their context")
        self.session.add_all(WifiObservationRow(**_record_values(record)) for record in records)
        row.status = ScanStatus.COMPLETED.value
        row.error_code = None
        row.duration_ms = max(0.0, duration_ms)
        row.finished_at_utc = datetime.now(timezone.utc).isoformat()
        try:
            self.session.commit()
        except IntegrityError:
            self.session.rollback()
            raise

    def get(self, scan_id: UUID) -> ScanSession | None:
        row = self.session.get(LocalScan, str(scan_id))
        return _row_to_contract(ScanSession, row) if row else None

    def page(self, limit: int = 30, offset: int = 0) -> tuple[list[ScanSession], int]:
        rows = self.session.scalars(
            select(LocalScan).order_by(LocalScan.requested_at_utc.desc(), LocalScan.scan_id)
            .limit(limit).offset(offset)
        ).all()
        total = self.session.scalar(select(func.count()).select_from(LocalScan)) or 0
        return [_row_to_contract(ScanSession, row) for row in rows], total

    def count(self) -> int:
        return self.session.scalar(select(func.count()).select_from(LocalScan)) or 0


class ObservationRepository:
    def __init__(self, session: Session):
        self.session = session

    def add_many(self, scan_id: UUID, records: list[WifiObservation]) -> int:
        scan = self.session.get(LocalScan, str(scan_id))
        if scan is None:
            raise RelatedRecordMissing("Scan does not exist")
        if any(
            record.scan_id != scan_id
            or record.platform.value != scan.platform
            or record.interface_id != scan.interface_id
            for record in records
        ):
            raise ValueError("Observation batch does not match its scan context")
        self.session.add_all([WifiObservationRow(**_record_values(record)) for record in records])
        try:
            self.session.commit()
        except IntegrityError as error:
            self.session.rollback()
            raise RecordExists("Duplicate observation_id or invalid reference") from error
        return len(records)

    def page(self, limit: int = 30, offset: int = 0, scan_id: UUID | None = None) -> tuple[list[WifiObservation], int]:
        stmt = select(WifiObservationRow)
        count_stmt = select(func.count()).select_from(WifiObservationRow)
        if scan_id is not None:
            stmt = stmt.where(WifiObservationRow.scan_id == str(scan_id))
            count_stmt = count_stmt.where(WifiObservationRow.scan_id == str(scan_id))
        rows = self.session.scalars(
            stmt.order_by(WifiObservationRow.captured_at_utc.desc(), WifiObservationRow.observation_id)
            .limit(limit).offset(offset)
        ).all()
        return [_row_to_contract(WifiObservation, row) for row in rows], (self.session.scalar(count_stmt) or 0)

    def get(self, observation_id: UUID) -> WifiObservation | None:
        row = self.session.get(WifiObservationRow, str(observation_id))
        return _row_to_contract(WifiObservation, row) if row else None

    def count(self) -> int:
        return self.session.scalar(select(func.count()).select_from(WifiObservationRow)) or 0


class ReferenceRepository:
    """Storage-only in this phase: no user-facing confirmation without identity/authorization."""

    def __init__(self, session: Session):
        self.session = session

    def add(self, record: TrustedReference) -> TrustedReference:
        self.session.add(TrustedNetworkReference(**_record_values(record)))
        try:
            self.session.commit()
        except IntegrityError as error:
            self.session.rollback()
            raise RecordExists("Reference already exists") from error
        return record

    def get(self, reference_id: UUID) -> TrustedReference | None:
        row = self.session.get(TrustedNetworkReference, str(reference_id))
        return _row_to_contract(TrustedReference, row) if row else None

    def active_for(self, context_id: str, ssid: str) -> TrustedReference | None:
        """Latest frozen approved reference, excluding revoked revisions."""
        rows = self.session.scalars(
            select(TrustedNetworkReference).where(
                TrustedNetworkReference.context_id == context_id,
                TrustedNetworkReference.ssid == ssid,
                TrustedNetworkReference.frozen.is_(True),
            ).order_by(TrustedNetworkReference.approved_at_utc.desc(),
                       TrustedNetworkReference.reference_id.desc())
        ).all()
        if not rows:
            return None
        # A revoked current revision must NOT activate an obsolete predecessor.
        row = rows[0]
        latest = self.session.scalars(
            select(ReferenceApprovalEvent).where(ReferenceApprovalEvent.reference_id == row.reference_id)
            .order_by(ReferenceApprovalEvent.occurred_at_utc.desc(), ReferenceApprovalEvent.event_id.desc())
            .limit(1)
        ).first()
        if latest is not None and latest.action == "APPROVED":
            return _row_to_contract(TrustedReference, row)
        return None

    def list_all(self, limit: int, offset: int) -> tuple[list[TrustedReference], int]:
        rows = self.session.scalars(select(TrustedNetworkReference)
            .order_by(TrustedNetworkReference.approved_at_utc.desc(), TrustedNetworkReference.reference_id)
            .limit(limit).offset(offset)).all()
        total = self.session.scalar(select(func.count()).select_from(TrustedNetworkReference)) or 0
        return [_row_to_contract(TrustedReference, row) for row in rows], total

    def approve_local(self, record: TrustedReference, actor: str) -> TrustedReference:
        if not record.frozen or not record.allowed_bssids or not record.expected_security:
            raise ValueError("Approved reference must be frozen and have BSSIDs and security declared")
        duplicate = self.session.scalars(select(TrustedNetworkReference).where(
            TrustedNetworkReference.context_id == record.context_id,
            TrustedNetworkReference.ssid == record.ssid,
            TrustedNetworkReference.version == record.version,
        )).first()
        if duplicate is not None:
            raise RecordExists("Reference context, SSID and version already exist")
        self.session.add(TrustedNetworkReference(**_record_values(record)))
        # Persist the parent before the audit event in the same transaction.
        # There is no ORM relationship to order these independent objects.
        self.session.flush()
        self.session.add(ReferenceApprovalEvent(
            event_id=str(uuid4()), reference_id=str(record.reference_id), action="APPROVED",
            occurred_at_utc=datetime.now(timezone.utc).isoformat(), actor=actor,
            reason_code="EXPLICIT_LOCAL_OPERATOR_APPROVAL",
        ))
        self.session.commit()
        return record

    def revoke_local(self, reference_id: UUID, actor: str) -> None:
        row = self.session.get(TrustedNetworkReference, str(reference_id))
        if row is None:
            raise RelatedRecordMissing("Reference not found")
        latest = self.session.scalars(select(ReferenceApprovalEvent)
            .where(ReferenceApprovalEvent.reference_id == str(reference_id))
            .order_by(ReferenceApprovalEvent.occurred_at_utc.desc()).limit(1)).first()
        if latest and latest.action == "REVOKED":
            raise RecordExists("Reference already revoked")
        self.session.add(ReferenceApprovalEvent(
            event_id=str(uuid4()), reference_id=str(reference_id), action="REVOKED",
            occurred_at_utc=datetime.now(timezone.utc).isoformat(), actor=actor,
            reason_code="EXPLICIT_LOCAL_OPERATOR_REVOCATION",
        ))
        self.session.commit()


class AnalysisRepository:
    """Persist only externally produced/validated results; does not execute ML."""

    def __init__(self, session: Session):
        self.session = session

    def add(self, record: DetectionResult) -> DetectionResult:
        self.session.add(AnalysisResultRow(**_record_values(record)))
        try:
            self.session.commit()
        except IntegrityError as error:
            self.session.rollback()
            raise RelatedRecordMissing("Missing observation/reference or repeated analysis_id") from error
        return record

    def stage(self, record: DetectionResult) -> None:
        """Stage a result for caller-controlled atomic commit, without overwriting history."""
        if self.session.get(AnalysisResultRow, str(record.analysis_id)):
            raise RecordExists("Analysis already exists")
        self.session.add(AnalysisResultRow(**_record_values(record)))

    def page(self, limit: int, offset: int, observation_id: UUID | None = None,
             scan_id: UUID | None = None) -> tuple[list[DetectionResult], int]:
        stmt = select(AnalysisResultRow)
        count = select(func.count()).select_from(AnalysisResultRow)
        if observation_id is not None:
            stmt = stmt.where(AnalysisResultRow.observation_id == str(observation_id))
            count = count.where(AnalysisResultRow.observation_id == str(observation_id))
        if scan_id is not None:
            sub = select(WifiObservationRow.observation_id).where(WifiObservationRow.scan_id == str(scan_id))
            stmt = stmt.where(AnalysisResultRow.observation_id.in_(sub))
            count = count.where(AnalysisResultRow.observation_id.in_(sub))
        rows = self.session.scalars(stmt.order_by(AnalysisResultRow.analyzed_at_utc.desc(),
                                                AnalysisResultRow.analysis_id.desc())
                                   .limit(limit).offset(offset)).all()
        return [_row_to_contract(DetectionResult, row) for row in rows], self.session.scalar(count) or 0

    def get(self, analysis_id: UUID) -> DetectionResult | None:
        row = self.session.get(AnalysisResultRow, str(analysis_id))
        return _row_to_contract(DetectionResult, row) if row else None
