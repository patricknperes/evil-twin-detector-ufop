"""Private academic evaluation build, never a production/model-release gate.
The frozen executable accepts only the embedded, hash-pinned R10 candidate.
Environment variables cannot provide external model paths in frozen mode.
"""
import os
import re
import sys
from pathlib import Path

RESOURCE = "r10-academic-candidate"


def candidate_directory() -> Path | None:
    if not getattr(sys, "frozen", False) or os.getenv("ETD_APP_ENV") != "academic":
        return None
    root = getattr(sys, "_MEIPASS", None)
    if not isinstance(root, str):
        return None
    path = Path(root) / "etd_runtime" / RESOURCE
    if not path.is_absolute() or not path.is_dir() or path.is_symlink() or getattr(path, "is_junction", lambda: False)():
        return None
    return path


def authorization_registry_route(method: str, path: str) -> bool:
    """Only allow explicit AP declarations, not scientific sessions or exports."""
    base = "/api/v1/science/environments"
    if path == base:
        return method in {"GET", "POST"}
    identifier = r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"
    return bool((method == "GET" and re.fullmatch(base + "/" + identifier, path)) or
                (method == "POST" and re.fullmatch(base + "/" + identifier + "/access-points", path)))
