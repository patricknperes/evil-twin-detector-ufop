"""Platform-neutral collector selection; unsupported OS does not fabricate scans."""

from __future__ import annotations

import sys

from .base import CollectorError, WifiCollector
from .linux import LinuxNetworkManagerCollector
from .windows import WindowsNativeWifiCollector


def system_collector() -> WifiCollector:
    if sys.platform == "win32":
        return WindowsNativeWifiCollector()
    if sys.platform.startswith("linux"):
        return LinuxNetworkManagerCollector()
    raise CollectorError("PLATFORM_UNSUPPORTED", "Sistema sem coletor Wi-Fi nativo suportado")


__all__ = ["CollectorError", "WifiCollector", "system_collector"]
