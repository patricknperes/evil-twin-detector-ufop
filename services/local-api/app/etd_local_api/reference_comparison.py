"""R11.04: read-only comparison with the current local reference, not a verdict."""
from datetime import datetime, timezone
from typing import Literal
from uuid import UUID
import re

from pydantic import BaseModel, ConfigDict
from evil_twin_contracts.models import WifiObservation, TrustedReference

State = Literal['MATCH', 'DIFFERENT', 'NO_REFERENCE', 'INSUFFICIENT_CONTEXT']
Reason = Literal['SSID_UNAVAILABLE', 'NO_ACTIVE_REFERENCE', 'REFERENCE_CONTEXT_DIFFERENT',
                 'OBSERVATION_PRECEDES_REFERENCE', 'FRESHNESS_NOT_CONFIRMED',
                 'QUALITY_FLAGS_PRESENT', 'IDENTITY_FIELDS_MISSING',
                 'BSSID_NOT_IN_APPROVED_REFERENCE', 'SECURITY_DIFFERS_FROM_APPROVED_REFERENCE']


class ReferenceComparison(BaseModel):
    model_config = ConfigDict(extra='forbid')
    observation_id: UUID
    scan_id: UUID
    compared_at_utc: datetime
    reference_id: UUID | None
    reference_version: str | None
    reference_approved_at_utc: datetime | None
    status: State
    reasons: list[Reason]


def compare_reference(observation: WifiObservation, reference: TrustedReference | None) -> ReferenceComparison:
    """Only compare observed metadata; no inference, authorization or persistence."""
    base = dict(observation_id=observation.observation_id, scan_id=observation.scan_id,
                compared_at_utc=datetime.now(timezone.utc),
                reference_id=reference.reference_id if reference else None,
                reference_version=reference.version if reference else None,
                reference_approved_at_utc=reference.approved_at_utc if reference else None)
    if not observation.ssid or not observation.ssid.strip():
        return ReferenceComparison(**base, status='INSUFFICIENT_CONTEXT', reasons=['SSID_UNAVAILABLE'])
    if reference is None:
        return ReferenceComparison(**base, status='NO_REFERENCE', reasons=['NO_ACTIVE_REFERENCE'])
    if not reference.frozen or reference.ssid != observation.ssid or reference.context_id != f'{observation.platform.value}:{observation.interface_id}':
        return ReferenceComparison(**base, status='INSUFFICIENT_CONTEXT', reasons=['REFERENCE_CONTEXT_DIFFERENT'])
    reasons: list[Reason] = []
    if observation.captured_at_utc < reference.approved_at_utc:
        reasons.append('OBSERVATION_PRECEDES_REFERENCE')
    if observation.is_cached is not False:
        reasons.append('FRESHNESS_NOT_CONFIRMED')
    if observation.quality_flags:
        reasons.append('QUALITY_FLAGS_PRESENT')
    bssid = (observation.bssid or '').strip().upper().replace('-', ':')
    security = (observation.security_protocol or '').strip().upper()
    if not re.fullmatch(r'(?:[0-9A-F]{2}:){5}[0-9A-F]{2}', bssid) or not security or not reference.allowed_bssids or not reference.expected_security:
        reasons.append('IDENTITY_FIELDS_MISSING')
    if reasons:
        return ReferenceComparison(**base, status='INSUFFICIENT_CONTEXT', reasons=reasons)
    if bssid not in {v.strip().upper().replace('-', ':') for v in reference.allowed_bssids}:
        reasons.append('BSSID_NOT_IN_APPROVED_REFERENCE')
    if security not in {v.strip().upper() for v in reference.expected_security}:
        reasons.append('SECURITY_DIFFERS_FROM_APPROVED_REFERENCE')
    return ReferenceComparison(**base, status='DIFFERENT' if reasons else 'MATCH', reasons=reasons)
