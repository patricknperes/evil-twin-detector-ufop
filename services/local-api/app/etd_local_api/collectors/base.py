"""Passive, platform-specific Wi-Fi observations and explicit collector errors."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from threading import Event
from typing import Any, Literal

from evil_twin_contracts.models import Platform


class CollectorError(Exception):
    """Stable machine-readable code; never includes SSID, keys, or command output."""

    def __init__(self, code: str, message: str, http_status: int = 503):
        super().__init__(message)
        self.code = code
        self.http_status = http_status


class ScanCancelled(Exception):
    """A cancellation request was honored before observations were committed."""


@dataclass(frozen=True)
class WifiInterface:
    interface_id: str
    description: str
    state: str
    radio_enabled: bool | None


@dataclass(frozen=True)
class CollectorCapabilities:
    platform: Platform
    available: bool
    active_scan: bool
    signal_dbm: bool
    frequency_mhz: bool
    per_bssid_security: bool
    reason_code: str | None = None


@dataclass(frozen=True)
class CollectorPermissions:
    allowed: bool | None
    status: Literal["ALLOWED", "DENIED", "UNKNOWN", "NOT_APPLICABLE"]
    reason_code: str | None = None


@dataclass(frozen=True)
class CollectorHealth:
    status: Literal["READY", "UNAVAILABLE", "RADIO_OFF", "NO_INTERFACE", "PERMISSION_DENIED"]
    reason_code: str | None = None


@dataclass(frozen=True)
class RawAccessPoint:
    ssid: str | None
    bssid: str | None
    signal_dbm: float | None
    channel: int | None
    frequency_mhz: int | None
    security_protocol: str | None
    authentication_type: str | None
    cipher: str | None
    is_connected: bool | None
    raw_metadata: dict[str, Any] = field(default_factory=dict)
    availability_flags: dict[str, str] = field(default_factory=dict)
    quality_flags: list[str] = field(default_factory=list)
    # A per-entry result overrides the scan-level result when available.
    is_cached: bool | None = None


@dataclass(frozen=True)
class CollectedScan:
    interface_id: str
    records: list[RawAccessPoint]
    is_cached: bool | None
    freshness_reason: str | None = None


class WifiCollector(ABC):
    platform: Platform

    @abstractmethod
    def capabilities(self) -> CollectorCapabilities: ...

    @abstractmethod
    def list_interfaces(self) -> list[WifiInterface]: ...

    @abstractmethod
    def permissions(self) -> CollectorPermissions: ...

    @abstractmethod
    def health(self) -> CollectorHealth: ...

    @abstractmethod
    def scan(self, interface_id: str, cancel: Event, timeout_seconds: float = 15.0) -> CollectedScan: ...
