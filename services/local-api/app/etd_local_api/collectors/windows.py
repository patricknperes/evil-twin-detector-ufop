"""Windows Native Wi-Fi via wlanapi.dll (ctypes; no netsh or shell calls).

Windows must be tested on a real Windows 11 machine with a Wi-Fi adapter and
location consent. WLAN scans are asynchronous and completion is notified by ACM.
"""

from __future__ import annotations

import ctypes
import os
import sys
import time
from dataclasses import replace
from contextlib import contextmanager
from ctypes import POINTER, Structure, byref, c_byte, c_int, c_long, c_ubyte, c_uint16, c_uint32, c_uint64, c_void_p, c_wchar
from threading import Event
from typing import Iterator
from uuid import UUID

from evil_twin_contracts.models import Platform

from .base import (
    CollectedScan, CollectorCapabilities, CollectorError, CollectorHealth,
    CollectorPermissions, RawAccessPoint, ScanCancelled, WifiCollector, WifiInterface,
)
from .normalization import channel_from_frequency
from .radio_signature import advertised_profile

DWORD = c_uint32
BOOL = c_int
HANDLE = c_void_p
WLAN_CLIENT_VERSION = 2
DOT11_BSS_TYPE_ANY = 3
WLAN_NOTIFICATION_SOURCE_ACM = 8
ACM_SCAN_COMPLETE = 7
ACM_SCAN_FAIL = 8
ERROR_ACCESS_DENIED = 5
ERROR_SERVICE_NOT_ACTIVE = 1062
ERROR_NOT_SUPPORTED = 50
MAX_BSS_COUNT = 8192
MAX_BSS_BYTES = 16_000_000
FILETIME_UNIX_EPOCH = 116444736000000000


def host_timestamp_freshness(host_ticks: int, started_ns: int, finished_ns: int,
                             elapsed_ns: int) -> tuple[bool | None, str]:
    """Compare host reception FILETIME with the local request/read window.

    No tolerance widens the accepted window. A wall clock discontinuity or
    invalid driver timestamp leaves freshness unknown. This is reception-time
    evidence, not proof of an atomic scan or AP authenticity.
    """
    wall_elapsed = finished_ns - started_ns
    if wall_elapsed < 0 or elapsed_ns < 0 or abs(wall_elapsed - elapsed_ns) > 500_000_000:
        return None, 'BSS_HOST_CLOCK_UNCERTAIN'
    if host_ticks <= FILETIME_UNIX_EPOCH:
        return None, 'BSS_HOST_TIMESTAMP_INVALID'
    received_ns = (host_ticks - FILETIME_UNIX_EPOCH) * 100
    if received_ns > finished_ns:
        return None, 'BSS_HOST_TIMESTAMP_FUTURE'
    if received_ns < started_ns:
        return True, 'BSS_HOST_TIMESTAMP_BEFORE_SCAN'
    return False, 'BSS_HOST_TIMESTAMP_IN_SCAN_WINDOW'



class GUID(Structure):
    _fields_ = [("Data1", DWORD), ("Data2", c_uint16), ("Data3", c_uint16), ("Data4", c_ubyte * 8)]


class DOT11_SSID(Structure):
    _fields_ = [("uSSIDLength", DWORD), ("ucSSID", c_ubyte * 32)]


class WLAN_INTERFACE_INFO(Structure):
    _fields_ = [("InterfaceGuid", GUID), ("strInterfaceDescription", c_wchar * 256), ("isState", DWORD)]


class WLAN_INTERFACE_INFO_LIST(Structure):
    _fields_ = [("dwNumberOfItems", DWORD), ("dwIndex", DWORD), ("InterfaceInfo", WLAN_INTERFACE_INFO * 1)]


class WLAN_RATE_SET(Structure):
    _fields_ = [("uRateSetLength", DWORD), ("usRateSet", c_uint16 * 126)]


class WLAN_BSS_ENTRY(Structure):
    _fields_ = [
        ("dot11Ssid", DOT11_SSID), ("uPhyId", DWORD), ("dot11Bssid", c_ubyte * 6),
        ("dot11BssType", DWORD), ("dot11BssPhyType", DWORD),
        ("lRssi", c_long if os.name == "nt" else ctypes.c_int32),
        ("uLinkQuality", DWORD), ("bInRegDomain", c_ubyte), ("usBeaconPeriod", c_uint16),
        ("ullTimestamp", c_uint64), ("ullHostTimestamp", c_uint64),
        ("usCapabilityInformation", c_uint16), ("ulChCenterFrequency", DWORD),
        ("wlanRateSet", WLAN_RATE_SET), ("ulIeOffset", DWORD), ("ulIeSize", DWORD),
    ]


class WLAN_BSS_LIST(Structure):
    _fields_ = [("dwTotalSize", DWORD), ("dwNumberOfItems", DWORD), ("wlanBssEntries", WLAN_BSS_ENTRY * 1)]


class WLAN_NOTIFICATION_DATA(Structure):
    _fields_ = [
        ("NotificationSource", DWORD), ("NotificationCode", DWORD),
        ("InterfaceGuid", GUID), ("dwDataSize", DWORD), ("pData", c_void_p),
    ]


class WLAN_ASSOCIATION_ATTRIBUTES(Structure):
    _fields_ = [
        ("dot11Ssid", DOT11_SSID), ("dot11BssType", DWORD), ("dot11Bssid", c_ubyte * 6),
        ("dot11PhyType", DWORD), ("wlanSignalQuality", DWORD),
        ("ulRxRate", DWORD), ("ulTxRate", DWORD),
    ]


class WLAN_SECURITY_ATTRIBUTES(Structure):
    _fields_ = [
        ("bSecurityEnabled", BOOL), ("bOneXEnabled", BOOL),
        ("dot11AuthAlgorithm", DWORD), ("dot11CipherAlgorithm", DWORD),
    ]


class WLAN_PHY_RADIO_STATE(Structure):
    _fields_ = [
        ("dwPhyIndex", DWORD), ("dot11SoftwareRadioState", DWORD),
        ("dot11HardwareRadioState", DWORD),
    ]


class WLAN_RADIO_STATE(Structure):
    _fields_ = [("dwNumberOfPhys", DWORD), ("PhyRadioState", WLAN_PHY_RADIO_STATE * 64)]


class WLAN_CONNECTION_ATTRIBUTES(Structure):
    _fields_ = [
        ("isState", DWORD), ("wlanConnectionMode", DWORD),
        ("strProfileName", c_wchar * 256),
        ("wlanAssociationAttributes", WLAN_ASSOCIATION_ATTRIBUTES),
        ("wlanSecurityAttributes", WLAN_SECURITY_ATTRIBUTES),
    ]


def guid_to_string(guid: GUID) -> str:
    return str(UUID(bytes_le=bytes(guid))).lower()


def guid_from_string(value: str) -> GUID:
    try:
        raw = UUID(value).bytes_le
    except (ValueError, TypeError) as exc:
        raise CollectorError("INVALID_INTERFACE", "GUID de interface Wi-Fi inválido", 422) from exc
    return GUID.from_buffer_copy(raw)

def decode_ssid(
    raw: bytes,
    reported_length: int,
) -> tuple[str | None, bool]:
    """Preserve decoded SSID identity without replacement."""

    if (
        not 0 < reported_length <= 32
        or len(raw) != reported_length
    ):
        return None, False

    try:
        return raw.decode("utf-8", errors="strict"), False

    except UnicodeDecodeError:
        return None, True

def parse_information_elements(ie_blob: bytes, has_privacy: bool) -> tuple[str | None, str | None, str | None, list[str]]:
    """Conservative per-BSSID parsing: open, RSN or WPA; unknown is not WEP."""
    offset = 0
    rsn = None
    legacy_wpa = False
    truncated = False
    while offset + 2 <= len(ie_blob):
        element_id, length = ie_blob[offset], ie_blob[offset + 1]
        offset += 2
        if offset + length > len(ie_blob):
            truncated = True
            break
        body = ie_blob[offset:offset + length]
        offset += length
        if element_id == 48:
            rsn = body
        if element_id == 221 and body.startswith(b"\x00\x50\xf2\x01"):
            legacy_wpa = True
    if offset != len(ie_blob):
        truncated = True

    flags = (
        ["TRUNCATED_INFORMATION_ELEMENTS"]
        if truncated else []
    )

    if truncated:
        return None, None, None, flags
    if rsn is not None:
        # RSN version 2B, group cipher 4B, pairwise_count 2B, pairwise list,
        # AKM_count 2B, AKM suites. Ignore malformed suites rather than infer.
        if len(rsn) < 8 or int.from_bytes(rsn[:2], "little") != 1:
            return "RSN_UNKNOWN", None, None, flags + ["MALFORMED_RSN_IE"]
        offset = 2
        group_suite = rsn[offset:offset + 4]
        offset += 4
        if len(rsn) < offset + 2:
            return "RSN_UNKNOWN", None, None, flags + ["MALFORMED_RSN_IE"]
        pair_count = int.from_bytes(rsn[offset:offset + 2], "little")
        offset += 2
        if pair_count > 32 or len(rsn) < offset + 4 * pair_count + 2:
            return "RSN_UNKNOWN", None, None, flags + ["MALFORMED_RSN_IE"]
        pair_suites = [rsn[offset + 4 * i:offset + 4 * (i + 1)] for i in range(pair_count)]
        offset += 4 * pair_count
        akm_count = int.from_bytes(rsn[offset:offset + 2], "little")
        offset += 2
        if akm_count > 32 or len(rsn) < offset + 4 * akm_count:
            return "RSN_UNKNOWN", None, None, flags + ["MALFORMED_RSN_IE"]
        akms = [rsn[offset + 4 * i:offset + 4 * (i + 1)] for i in range(akm_count)]
        rsn_oui = b"\x00\x0f\xac"
        suite_types = {suite[3] for suite in akms if suite[:3] == rsn_oui}
        cipher_types = {suite[3] for suite in pair_suites if suite[:3] == rsn_oui}
        cipher_map = {2: "TKIP", 4: "CCMP", 8: "GCMP-128", 9: "GCMP-256", 10: "CCMP-256"}
        ciphers = sorted(cipher_map[t] for t in cipher_types if t in cipher_map)
        cipher = "+".join(ciphers) if ciphers else None
        if 8 in suite_types or 9 in suite_types:
            # SAE and FT-SAE are usually WPA3 personal; mixed AKMs are transition mode.
            security = "WPA2/WPA3" if 2 in suite_types else "WPA3"
            auth = "SAE"
        elif 18 in suite_types:
            security, auth = "OWE", "OWE"
        elif 2 in suite_types or 4 in suite_types:
            security, auth = "WPA2", "PSK"
        elif 1 in suite_types or 3 in suite_types or 5 in suite_types or 6 in suite_types:
            security, auth = "WPA2", "802.1X"
        else:
            security, auth = "RSN_UNKNOWN", None
        if group_suite[:3] != rsn_oui:
            flags.append("NONSTANDARD_GROUP_CIPHER")
        return security, auth, cipher, flags
    if legacy_wpa:
        return "WPA_LEGACY", None, None, flags
    if has_privacy:
        return "ENCRYPTED_UNKNOWN", None, None, flags + ["PROTECTED_WITHOUT_KNOWN_IE"]
    return "OPEN", "OPEN", "NONE", flags


def _wlan_error(code: int) -> CollectorError:
    if code == ERROR_ACCESS_DENIED:
        return CollectorError("SCAN_PERMISSION_DENIED", "Acesso Wi-Fi negado. Verifique privacidade/localização do Windows", 403)
    if code == ERROR_SERVICE_NOT_ACTIVE:
        return CollectorError("WLAN_SERVICE_UNAVAILABLE", "Serviço WLAN AutoConfig está inativo")
    if code == ERROR_NOT_SUPPORTED:
        return CollectorError("WLAN_UNSUPPORTED", "API Wi-Fi não disponível neste adaptador")
    return CollectorError("WINDOWS_WLAN_ERROR", f"Falha na API Native Wi-Fi (código Win32 {code})")


class WindowsNativeWifiCollector(WifiCollector):
    platform = Platform.WINDOWS

    def __init__(self):
        self.dll = None
        if sys.platform == "win32":
            self.dll = ctypes.WinDLL("wlanapi.dll", use_last_error=True)
            self.dll.WlanOpenHandle.argtypes = [DWORD, c_void_p, POINTER(DWORD), POINTER(HANDLE)]
            self.dll.WlanOpenHandle.restype = DWORD
            self.dll.WlanCloseHandle.argtypes = [HANDLE, c_void_p]
            self.dll.WlanCloseHandle.restype = DWORD
            self.dll.WlanEnumInterfaces.argtypes = [HANDLE, c_void_p, POINTER(c_void_p)]
            self.dll.WlanEnumInterfaces.restype = DWORD
            self.dll.WlanFreeMemory.argtypes = [c_void_p]
            self.dll.WlanFreeMemory.restype = None
            self.dll.WlanScan.argtypes = [HANDLE, POINTER(GUID), c_void_p, c_void_p, c_void_p]
            self.dll.WlanScan.restype = DWORD
            self.dll.WlanGetNetworkBssList.argtypes = [
                HANDLE, POINTER(GUID), c_void_p, DWORD, BOOL, c_void_p, POINTER(c_void_p),
            ]
            self.dll.WlanGetNetworkBssList.restype = DWORD
            self.dll.WlanQueryInterface.argtypes = [
                HANDLE, POINTER(GUID), DWORD, c_void_p, POINTER(DWORD), POINTER(c_void_p), POINTER(DWORD),
            ]
            self.dll.WlanQueryInterface.restype = DWORD
            self._callback_type = getattr(ctypes, "WINFUNCTYPE", ctypes.CFUNCTYPE)(None, POINTER(WLAN_NOTIFICATION_DATA), c_void_p)
            self.dll.WlanRegisterNotification.argtypes = [
                HANDLE, DWORD, BOOL, self._callback_type, c_void_p, c_void_p, POINTER(DWORD),
            ]
            self.dll.WlanRegisterNotification.restype = DWORD

    @contextmanager
    def _handle(self) -> Iterator[HANDLE]:
        if self.dll is None:
            raise CollectorError("PLATFORM_UNSUPPORTED", "Coletor Windows disponível apenas no Windows")
        handle = HANDLE()
        negotiated = DWORD(0)
        code = self.dll.WlanOpenHandle(WLAN_CLIENT_VERSION, None, byref(negotiated), byref(handle))
        if code:
            raise _wlan_error(code)
        try:
            yield handle
        finally:
            self.dll.WlanCloseHandle(handle, None)

    def capabilities(self) -> CollectorCapabilities:
        available = self.dll is not None
        return CollectorCapabilities(self.platform, available, available, available, available,
                                     available, None if available else "PLATFORM_UNSUPPORTED")

    def _radio_enabled(self, handle: HANDLE, guid: GUID) -> bool | None:
        size = DWORD()
        buffer = c_void_p()
        op_type = DWORD()
        code = self.dll.WlanQueryInterface(handle, byref(guid), 4, None, byref(size), byref(buffer), byref(op_type))
        if code or not buffer.value or size.value < ctypes.sizeof(DWORD):
            if buffer.value:
                self.dll.WlanFreeMemory(buffer)
            return None
        try:
            count = DWORD.from_address(buffer.value).value
            if count < 1 or count > 64 or size.value < 4 + count * ctypes.sizeof(WLAN_PHY_RADIO_STATE):
                return None
            states = [WLAN_PHY_RADIO_STATE.from_address(buffer.value + 4 + i * 12)
                      for i in range(count)]
            if any(s.dot11SoftwareRadioState == 1 and s.dot11HardwareRadioState == 1 for s in states):
                return True
            if all(s.dot11SoftwareRadioState == 2 or s.dot11HardwareRadioState == 2 for s in states):
                return False
            return None
        finally:
            self.dll.WlanFreeMemory(buffer)

    def _interfaces(self, handle: HANDLE) -> list[WifiInterface]:
        pointer = c_void_p()
        code = self.dll.WlanEnumInterfaces(handle, None, byref(pointer))
        if code:
            raise _wlan_error(code)
        if not pointer.value:
            return []
        try:
            info = ctypes.cast(pointer, POINTER(WLAN_INTERFACE_INFO_LIST)).contents
            count = int(info.dwNumberOfItems)
            if count > 256:
                raise CollectorError("MALFORMED_SCAN_RESPONSE", "Lista de interfaces WLAN inválida")
            start = pointer.value + WLAN_INTERFACE_INFO_LIST.InterfaceInfo.offset
            size = ctypes.sizeof(WLAN_INTERFACE_INFO)
            result = []
            for i in range(count):
                info = WLAN_INTERFACE_INFO.from_address(start + i * size)
                result.append(WifiInterface(
                    guid_to_string(info.InterfaceGuid), info.strInterfaceDescription,
                    str(info.isState), self._radio_enabled(handle, info.InterfaceGuid),
                ))
            return result
        finally:
            self.dll.WlanFreeMemory(pointer)

    def list_interfaces(self) -> list[WifiInterface]:
        with self._handle() as handle:
            return self._interfaces(handle)

    def permissions(self) -> CollectorPermissions:
        if self.dll is None:
            return CollectorPermissions(None, "NOT_APPLICABLE", "PLATFORM_UNSUPPORTED")
        # Windows location permission can be denied only at scan/read time. Avoid
        # reporting permission granted before a real API query confirms it.
        return CollectorPermissions(None, "UNKNOWN", "WINDOWS_LOCATION_PERMISSION_RUNTIME")

    def health(self) -> CollectorHealth:
        try:
            interfaces = self.list_interfaces()
            if not interfaces:
                return CollectorHealth("NO_INTERFACE", "NO_WIFI_INTERFACE")
            if all(item.radio_enabled is False for item in interfaces):
                return CollectorHealth("RADIO_OFF", "RADIO_DISABLED")
            if all(item.state == "0" for item in interfaces):
                return CollectorHealth("UNAVAILABLE", "WLAN_INTERFACES_NOT_READY")
            return CollectorHealth("READY")
        except CollectorError as exc:
            code = "PERMISSION_DENIED" if exc.http_status == 403 else "UNAVAILABLE"
            return CollectorHealth(code, exc.code)

    def _connected_bssid(self, handle: HANDLE, guid: GUID) -> str | None:
        buffer = c_void_p()
        size = DWORD()
        op_type = DWORD()
        code = self.dll.WlanQueryInterface(handle, byref(guid), 7, None, byref(size), byref(buffer), byref(op_type))
        if code or not buffer.value or size.value < ctypes.sizeof(WLAN_CONNECTION_ATTRIBUTES):
            if buffer.value:
                self.dll.WlanFreeMemory(buffer)
            return None
        try:
            attr = ctypes.cast(buffer, POINTER(WLAN_CONNECTION_ATTRIBUTES)).contents
            if attr.isState != 1:  # wlan_interface_state_connected
                return None
            return ":".join(f"{v:02x}" for v in attr.wlanAssociationAttributes.dot11Bssid)
        finally:
            self.dll.WlanFreeMemory(buffer)

    def _get_bss(self, handle: HANDLE, guid: GUID, connected_bssid: str | None) -> list[RawAccessPoint]:
        buffer = c_void_p()
        code = self.dll.WlanGetNetworkBssList(
            handle, byref(guid), None, DOT11_BSS_TYPE_ANY, BOOL(False), None, byref(buffer),
        )
        if code:
            raise _wlan_error(code)
        if not buffer.value:
            return []
        try:
            header = ctypes.cast(buffer, POINTER(WLAN_BSS_LIST)).contents
            count, total = int(header.dwNumberOfItems), int(header.dwTotalSize)
            start_offset = WLAN_BSS_LIST.wlanBssEntries.offset
            size = ctypes.sizeof(WLAN_BSS_ENTRY)
            if count > MAX_BSS_COUNT or total > MAX_BSS_BYTES or start_offset + count * size > total:
                raise CollectorError("MALFORMED_SCAN_RESPONSE", "Estrutura WLAN BSS inválida")
            records: list[RawAccessPoint] = []
            for i in range(count):
                relative = start_offset + size * i
                entry_address = buffer.value + relative
                entry = WLAN_BSS_ENTRY.from_address(entry_address)
                length = int(entry.dot11Ssid.uSSIDLength)
                ssid_raw = bytes(entry.dot11Ssid.ucSSID[:min(32, length)])
                ssid, invalid_utf8 = decode_ssid(
                    ssid_raw,
                    length,
                )
                frequency_khz = int(entry.ulChCenterFrequency)
                freq = frequency_khz // 1000 if frequency_khz > 0 and frequency_khz % 1000 == 0 else None
                bssid = ":".join(f"{v:02x}" for v in entry.dot11Bssid)
                ie_offset, ie_size = int(entry.ulIeOffset), int(entry.ulIeSize)
                valid_ie = (ie_offset >= size and ie_size <= 65_535
                            and relative + ie_offset + ie_size <= total)
                ies = ctypes.string_at(entry_address + ie_offset, ie_size) if valid_ie else b""
                security, auth, cipher, flags = parse_information_elements(
                    ies, bool(entry.usCapabilityInformation & 0x10),
                )
                if not valid_ie:
                    security = None
                    auth = None
                    cipher = None

                    flags.append(
                        "IE_DATA_UNAVAILABLE"
                    )
                signature = advertised_profile(ies, int(entry.usCapabilityInformation)) if valid_ie and not flags else None
                if invalid_utf8:
                    flags.append("SSID_UTF8_REPLACEMENT")
                rssi = int(entry.lRssi)
                signal = float(rssi) if -150 <= rssi <= 0 else None
                channel = channel_from_frequency(freq)
                records.append(RawAccessPoint(
                    ssid=ssid, bssid=bssid, signal_dbm=signal, channel=channel,
                    frequency_mhz=freq, security_protocol=security,
                    authentication_type=auth, cipher=cipher,
                    is_connected=(bssid == connected_bssid) if connected_bssid is not None else None,
                    raw_metadata={
                        "native_link_quality_percent": int(entry.uLinkQuality),
                        "beacon_interval_tu": int(entry.usBeaconPeriod),
                        **({"r13_radio_signature": signature} if signature is not None else {}),
                        "bss_host_timestamp_100ns": int(entry.ullHostTimestamp),
                        "frequency_khz": frequency_khz,
                        **({"ssid_bytes_hex": ssid_raw.hex()} if invalid_utf8 else {}),
                    },
                    availability_flags={
                        **({"ssid": "HIDDEN_OR_INVALID_SSID"} if ssid is None else {}),
                        **({"signal_dbm": "DRIVER_RSSI_INVALID"} if signal is None else {}),
                        **({"frequency_mhz": "DRIVER_FREQUENCY_UNAVAILABLE"} if freq is None else {}),
                        **({"channel": "FREQUENCY_TO_CHANNEL_UNAVAILABLE"} if channel is None else {}),
                        **({"is_connected": "WLAN_CONNECTION_STATE_UNAVAILABLE"} if connected_bssid is None else {}),
                        **({"authentication_type": "NO_RECOGNIZED_SECURITY_AKM"} if auth is None else {}),
                        **({"cipher": "NO_RECOGNIZED_SECURITY_CIPHER"} if cipher is None else {}),
                    },
                    quality_flags=flags,
                ))
            return records
        finally:
            self.dll.WlanFreeMemory(buffer)

    def scan(self, interface_id: str, cancel: Event, timeout_seconds: float = 15.0) -> CollectedScan:
        guid = guid_from_string(interface_id)
        with self._handle() as handle:
            selected = next((i for i in self._interfaces(handle) if i.interface_id == interface_id.lower()), None)
            if selected is None:
                raise CollectorError("INVALID_INTERFACE", "Interface WLAN não encontrada", 404)
            if selected.radio_enabled is False:
                raise CollectorError("RADIO_DISABLED", "Rádio Wi-Fi desligado")
            completed = Event()
            failed = Event()
            expected = interface_id.lower()

            @self._callback_type
            def on_notification(data, _context):
                if not data:
                    return
                notification = data.contents
                if (notification.NotificationSource == WLAN_NOTIFICATION_SOURCE_ACM
                        and guid_to_string(notification.InterfaceGuid) == expected):
                    if notification.NotificationCode == ACM_SCAN_COMPLETE:
                        completed.set()
                    elif notification.NotificationCode == ACM_SCAN_FAIL:
                        failed.set()

            previous_source = DWORD()
            code = self.dll.WlanRegisterNotification(
                handle, WLAN_NOTIFICATION_SOURCE_ACM, BOOL(False), on_notification,
                None, None, byref(previous_source),
            )
            if code:
                raise _wlan_error(code)
            try:
                if cancel.is_set():
                    raise ScanCancelled()
                started_mono = time.monotonic_ns()
                started_ns = time.time_ns()
                code = self.dll.WlanScan(handle, byref(guid), None, None, None)
                if code:
                    raise _wlan_error(code)
                deadline = time.monotonic() + timeout_seconds
                while not completed.is_set():
                    if cancel.is_set():
                        raise ScanCancelled()
                    if failed.is_set():
                        raise CollectorError("SCAN_FAILED", "Windows informou falha de varredura WLAN")
                    if time.monotonic() >= deadline:
                        raise CollectorError("SCAN_TIMEOUT", "Tempo limite da varredura WLAN atingido", 504)
                    completed.wait(0.1)
                connected = self._connected_bssid(handle, guid)
                if cancel.is_set():
                    raise ScanCancelled()
                if failed.is_set():
                    raise CollectorError("SCAN_FAILED", "Windows informou falha de varredura WLAN")
                records = self._get_bss(handle, guid, connected)
                finished_ns = time.time_ns()
                elapsed_ns = time.monotonic_ns() - started_mono
                checked = []
                for record in records:
                    cached, reason = host_timestamp_freshness(
                        record.raw_metadata["bss_host_timestamp_100ns"], started_ns, finished_ns, elapsed_ns)
                    checked.append(replace(record, is_cached=cached, raw_metadata={
                        **record.raw_metadata, "bss_freshness_evidence": reason,
                        "scan_started_unix_ns": started_ns, "scan_read_finished_unix_ns": finished_ns,
                    }, quality_flags=[*record.quality_flags, *([reason] if cached is not False else [])]))
                # Retain scan-wide uncertainty; only the individual entries have temporal evidence.
                return CollectedScan(interface_id, checked, None,
                                     "SCAN_COMPLETED_BSS_FRESHNESS_PER_ENTRY")
            finally:
                # Unsubscribe before releasing callback and client handle.
                self.dll.WlanRegisterNotification(handle, DWORD(0), BOOL(False), on_notification, None, None, byref(previous_source))
