"""Administrative reference operations; no inference, training or implicit approval."""
from datetime import datetime, timezone
import re
from typing import Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from evil_twin_contracts.models import TrustedReference
from .models import ReferenceApprovalEvent
from .repositories import ReferenceRepository, RecordExists, RelatedRecordMissing


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class ReferenceApprovalInput(StrictModel):
    interface_id: str = Field(min_length=1, max_length=128)
    ssid: str = Field(min_length=1, max_length=32)
    allowed_bssids: list[str] = Field(min_length=1, max_length=64)
    expected_security: list[str] = Field(min_length=1, max_length=16)
    confirmation: Literal["APPROVE_VERIFIED_LOCAL_APS"]

    @field_validator("ssid")
    @classmethod
    def valid_ssid(cls, value):
        if not value.strip() or len(value.encode("utf-8")) > 32 or any(ord(c) < 32 or ord(c) == 127 for c in value):
            raise ValueError("Invalid SSID")
        return value

    @field_validator("allowed_bssids")
    @classmethod
    def valid_bssids(cls, values):
        normalized = [v.upper() for v in values]
        if len(set(normalized)) != len(normalized) or any(
            not re.fullmatch(r"(?:[0-9A-F]{2}:){5}[0-9A-F]{2}", v)
            or v == "00:00:00:00:00:00" or int(v[:2], 16) & 1 for v in normalized
        ):
            raise ValueError("Invalid or duplicated unicast BSSID")
        return normalized

    @field_validator("expected_security")
    @classmethod
    def valid_security(cls, values):
        normalized = [v.strip().upper() for v in values]
        if len(set(normalized)) != len(normalized) or any(
            not v or len(v) > 80 or any(ord(c) < 32 or ord(c) == 127 for c in v) for v in normalized
        ):
            raise ValueError("Invalid or duplicated security declaration")
        return normalized


class ReferenceRevocationInput(StrictModel):
    confirmation: Literal["REVOKE_REFERENCE"]


class ReferenceEntry(BaseModel):
    reference: TrustedReference
    status: Literal["ACTIVE", "REVOKED", "SUPERSEDED", "UNVERIFIED"]


class ReferenceManagementPage(BaseModel):
    items: list[ReferenceEntry]
    total: int
    limit: int
    offset: int


def entry(db: Session, ref: TrustedReference) -> ReferenceEntry:
    latest = db.scalars(select(ReferenceApprovalEvent).where(
        ReferenceApprovalEvent.reference_id == str(ref.reference_id)
    ).order_by(ReferenceApprovalEvent.occurred_at_utc.desc(),
               ReferenceApprovalEvent.event_id.desc()).limit(1)).first()
    if latest is not None and latest.action == "REVOKED":
        status = "REVOKED"
    elif not ref.frozen or latest is None or latest.action != "APPROVED":
        status = "UNVERIFIED"
    else:
        active = ReferenceRepository(db).active_for(ref.context_id, ref.ssid)
        status = "ACTIVE" if active and active.reference_id == ref.reference_id else "SUPERSEDED"
    return ReferenceEntry(reference=ref, status=status)


def approve(db: Session, body: ReferenceApprovalInput, context: str, actor: str) -> ReferenceEntry:
    # Serialize the active-check and write, including concurrent API requests.
    db.execute(text("BEGIN IMMEDIATE"))
    repo = ReferenceRepository(db)
    if repo.active_for(context, body.ssid) is not None:
        raise RecordExists("Revoke the active reference before approving a new revision")
    ref = TrustedReference(reference_id=uuid4(), version=str(uuid4()), context_id=context,
        ssid=body.ssid, allowed_bssids=body.allowed_bssids, expected_security=body.expected_security,
        approved_by=actor, approved_at_utc=datetime.now(timezone.utc), frozen=True)
    repo.approve_local(ref, actor)
    return entry(db, ref)


def revoke(db: Session, reference_id: UUID, actor: str) -> ReferenceEntry:
    db.execute(text("BEGIN IMMEDIATE"))
    repo = ReferenceRepository(db)
    ref = repo.get(reference_id)
    if ref is None:
        raise RelatedRecordMissing("Reference not found")
    if entry(db, ref).status != "ACTIVE":
        raise RecordExists("Reference is not active")
    repo.revoke_local(reference_id, actor)
    return entry(db, ref)
