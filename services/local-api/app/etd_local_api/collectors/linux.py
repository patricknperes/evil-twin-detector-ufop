"""Read-only NetworkManager collector using argument-vector nmcli, never a shell."""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import time
from threading import Event

from evil_twin_contracts.models import Platform

from .base import (
    CollectedScan, CollectorCapabilities, CollectorError, CollectorHealth,
    CollectorPermissions, RawAccessPoint, ScanCancelled, WifiCollector, WifiInterface,
)
from .normalization import channel_from_frequency

MAX_OUTPUT = 2_000_000
VALID_IFNAME = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,14}$")


def parse_nmcli_rows(output: str, expected_columns: int) -> list[list[str]]:
    """Parse nmcli --terse --escape yes: escaped ':' and '\\' are not separators."""
    parsed: list[list[str]] = []
    for line in output.splitlines():
        if not line:
            continue
        cells: list[str] = []
        cell: list[str] = []
        escaping = False
        for char in line:
            if escaping:
                cell.append(char)
                escaping = False
            elif char == "\\":
                escaping = True
            elif char == ":":
                cells.append("".join(cell))
                cell = []
            else:
                cell.append(char)
        if escaping:
            cell.append("\\")
        cells.append("".join(cell))
        if len(cells) != expected_columns:
            raise CollectorError("MALFORMED_SCAN_RESPONSE", "Formato inesperado da resposta NetworkManager")
        parsed.append(cells)
    return parsed


def parse_wifi_rows(output: str) -> list[RawAccessPoint]:
    records: list[RawAccessPoint] = []
    for in_use, ssid, bssid, freq, channel, strength, security in parse_nmcli_rows(output, 7):
        try:
            freq_mhz = int(freq.removesuffix(" MHz")) if freq else None
        except ValueError:
            freq_mhz = None
        try:
            explicit_channel = int(channel) if channel else None
        except ValueError:
            explicit_channel = None
        if explicit_channel is not None and explicit_channel <= 0:
            explicit_channel = None
        inferred_channel = channel_from_frequency(freq_mhz)
        # nmcli SIGNAL is 0-100 link quality, *not* received power in dBm.
        try:
            percent = int(strength) if strength else None
        except ValueError:
            percent = None
        if percent is not None and not 0 <= percent <= 100:
            percent = None
        security_value = security.strip() if security.strip() not in {"--", ""} else "OPEN"
        # WPA2 WPA3 etc may be printed together; retain source in metadata.
        security_protocol = "OPEN" if security_value == "OPEN" else security_value
        records.append(RawAccessPoint(
            ssid=ssid if ssid not in {"", "--"} else None,
            bssid=bssid if bssid not in {"", "--"} else None,
            signal_dbm=None,
            frequency_mhz=freq_mhz,
            channel=explicit_channel or inferred_channel,
            security_protocol=security_protocol,
            authentication_type=None,
            cipher=None,
            is_connected=in_use.strip() == "*",
            raw_metadata={"networkmanager_signal_percent": percent, "security_display": security_value},
            availability_flags={
                "signal_dbm": "NETWORKMANAGER_REPORTS_PERCENT_NOT_DBM",
                "authentication_type": "NMCLI_SECURITY_NOT_AUTHENTICATION",
                "cipher": "NMCLI_SECURITY_NOT_CIPHER",
            },
            quality_flags=(["CHANNEL_CONFLICT_WITH_FREQUENCY"]
                           if explicit_channel and inferred_channel and explicit_channel != inferred_channel else []),
        ))
    return records


class LinuxNetworkManagerCollector(WifiCollector):
    platform = Platform.LINUX

    def __init__(self, executable: str | None = None):
        self.executable = executable if executable is not None else shutil.which("nmcli")

    def _command(self, args: list[str], cancel: Event | None = None, timeout: float = 8) -> str:
        if not self.executable:
            raise CollectorError("NETWORKMANAGER_UNAVAILABLE", "Ferramenta nmcli não instalada")
        if cancel is not None and cancel.is_set():
            raise ScanCancelled()
        env = {**os.environ, "LC_ALL": "C", "LANG": "C"}
        try:
            proc = subprocess.Popen(
                [self.executable, "--terse", "--escape", "yes", "--wait", str(max(1, int(timeout))), *args],
                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                text=True, encoding="utf-8", errors="replace", shell=False, env=env,
            )
        except (FileNotFoundError, OSError) as exc:
            raise CollectorError("NETWORKMANAGER_UNAVAILABLE", "Não foi possível executar nmcli") from exc
        start = time.monotonic()
        try:
            while True:
                if cancel is not None and cancel.is_set():
                    proc.terminate()
                    raise ScanCancelled()
                try:
                    stdout, stderr = proc.communicate(timeout=0.15)
                    break
                except subprocess.TimeoutExpired:
                    if time.monotonic() - start >= timeout:
                        proc.terminate()
                        raise CollectorError("SCAN_TIMEOUT", "NetworkManager excedeu o tempo limite", 504)
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.communicate()
        if len(stdout) > MAX_OUTPUT or len(stderr) > MAX_OUTPUT:
            raise CollectorError("MALFORMED_SCAN_RESPONSE", "Resposta NetworkManager excede o limite")
        if proc.returncode != 0:
            # Never return potentially private SSIDs or command stderr to the renderer or logs.
            message = stderr.lower()
            if "not authorized" in message or "not permitted" in message or "permission" in message:
                raise CollectorError("SCAN_PERMISSION_DENIED", "Permissão negada pelo NetworkManager/Polkit", 403)
            if "not running" in message or "could not create nmclient" in message or "not found" in message:
                raise CollectorError("NETWORKMANAGER_UNAVAILABLE", "Serviço NetworkManager indisponível")
            if "disabled" in message:
                raise CollectorError("RADIO_DISABLED", "Rádio Wi-Fi desligado")
            if "busy" in message or "scanning not allowed" in message or "suppressed" in message:
                raise CollectorError("SCAN_THROTTLED", "NetworkManager limitou a varredura", 429)
            raise CollectorError("NETWORKMANAGER_ERROR", "NetworkManager não conseguiu executar a operação")
        return stdout

    def _service_ready(self) -> None:
        if not self.executable:
            raise CollectorError("NETWORKMANAGER_UNAVAILABLE", "Ferramenta nmcli não instalada")
        state = self._command(["--fields", "RUNNING", "general"]).strip().lower()
        if state != "running":
            raise CollectorError("NETWORKMANAGER_UNAVAILABLE", "Serviço NetworkManager não está ativo")

    def _radio_ready(self) -> None:
        state = self._command(["--fields", "WIFI", "general"]).strip().lower()
        if state != "enabled":
            raise CollectorError("RADIO_DISABLED", "Rádio Wi-Fi está desativado")

    def capabilities(self) -> CollectorCapabilities:
        available = bool(self.executable and sys.platform.startswith("linux"))
        return CollectorCapabilities(
            platform=self.platform, available=available, active_scan=available,
            signal_dbm=False, frequency_mhz=available, per_bssid_security=False,
            reason_code=None if available else "NETWORKMANAGER_UNAVAILABLE",
        )

    def list_interfaces(self) -> list[WifiInterface]:
        self._service_ready()
        rows = parse_nmcli_rows(self._command(["--fields", "DEVICE,TYPE,STATE", "device", "status"]), 3)
        return [WifiInterface(dev, dev, state, None) for dev, kind, state in rows
                if kind in {"wifi", "802-11-wireless"} and dev and dev != "--"]

    def permissions(self) -> CollectorPermissions:
        if not self.executable:
            return CollectorPermissions(None, "UNKNOWN", "NETWORKMANAGER_UNAVAILABLE")
        try:
            self._service_ready()
            rows = parse_nmcli_rows(self._command(["--fields", "PERMISSION,VALUE", "general", "permissions"]), 2)
        except CollectorError as exc:
            return CollectorPermissions(None, "UNKNOWN", exc.code)
        matching = [value for key, value in rows if key.endswith("wifi.scan")]
        if not matching:
            return CollectorPermissions(None, "UNKNOWN", "SCAN_PERMISSION_NOT_REPORTED")
        if "yes" in matching:
            return CollectorPermissions(True, "ALLOWED")
        if "auth" in matching:
            return CollectorPermissions(None, "UNKNOWN", "POLKIT_AUTHENTICATION_REQUIRED")
        return CollectorPermissions(False, "DENIED", "SCAN_PERMISSION_DENIED")

    def health(self) -> CollectorHealth:
        try:
            self._service_ready()
            self._radio_ready()
            if not self.list_interfaces():
                return CollectorHealth("NO_INTERFACE", "NO_WIFI_INTERFACE")
            if self.permissions().status == "DENIED":
                return CollectorHealth("PERMISSION_DENIED", "SCAN_PERMISSION_DENIED")
            return CollectorHealth("READY")
        except CollectorError as exc:
            return CollectorHealth("RADIO_OFF" if exc.code == "RADIO_DISABLED" else "UNAVAILABLE", exc.code)

    def scan(self, interface_id: str, cancel: Event, timeout_seconds: float = 15.0) -> CollectedScan:
        if not VALID_IFNAME.fullmatch(interface_id):
            raise CollectorError("INVALID_INTERFACE", "Identificador de interface inválido", 422)
        self._service_ready()
        self._radio_ready()
        interfaces = self.list_interfaces()
        if interface_id not in {item.interface_id for item in interfaces}:
            raise CollectorError("INVALID_INTERFACE", "Interface Wi-Fi não encontrada", 404)
        permission = self.permissions()
        if permission.status == "DENIED":
            raise CollectorError("SCAN_PERMISSION_DENIED", "Permissão de varredura negada", 403)
        # nmcli list --rescan yes uses NetworkManager-managed active scan and may itself
        # fall back to a cache if the service decides to throttle. We conservatively mark
        # these results as cached unless a distinct rescan call was accepted.
        cached: bool | None = None
        freshness_reason: str | None = "SCAN_REQUEST_ACCEPTED_FRESHNESS_UNVERIFIED"
        try:
            self._command(["device", "wifi", "rescan", "ifname", interface_id], cancel, timeout_seconds)
        except CollectorError as exc:
            if exc.code == "SCAN_THROTTLED":
                cached = True
                freshness_reason = exc.code
            else:
                raise
        output = self._command(
            ["--fields", "IN-USE,SSID,BSSID,FREQ,CHAN,SIGNAL,SECURITY", "device", "wifi", "list",
             "--rescan", "no", "ifname", interface_id], cancel, timeout_seconds,
        )
        records = parse_wifi_rows(output)
        return CollectedScan(interface_id, records, cached, freshness_reason)
