"""Resolve immutable bundled resources without writing inside an installation."""
from __future__ import annotations

import sys
from pathlib import Path


def embedded_resource(relative: str, source: Path) -> Path:
    if getattr(sys, "frozen", False):
        root = getattr(sys, "_MEIPASS", None)
        if not isinstance(root, str):
            raise RuntimeError("FROZEN_RESOURCE_ROOT_UNAVAILABLE")
        candidate = Path(root) / "etd_runtime" / relative
        if not candidate.exists():
            raise RuntimeError("FROZEN_RESOURCE_MISSING")
        return candidate
    return source
