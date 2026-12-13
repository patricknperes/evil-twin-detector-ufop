"""Read-only ZIP structure inspection; never extract untrusted members automatically."""

from __future__ import annotations

import hashlib
import json
import zipfile
from pathlib import Path, PurePosixPath

from .records import DatasetSchemaError


def probe_zip(path: Path, *, max_members: int = 30000, max_uncompressed: int = 2_000_000_000) -> dict:
    if not zipfile.is_zipfile(path):
        raise DatasetSchemaError("Input is not a ZIP")
    recognized = set()
    folders = set()
    count = 0
    size = 0
    with zipfile.ZipFile(path) as archive:
        for member in archive.infolist():
            count += 1
            if count > max_members:
                raise DatasetSchemaError("Excessive ZIP member count")
            name = member.filename.replace("\\", "/")
            parts = PurePosixPath(name).parts
            if not parts or name.startswith("/") or ".." in parts:
                raise DatasetSchemaError("Archive contains unsafe member path")
            if member.file_size > max_uncompressed:
                raise DatasetSchemaError("Single ZIP member uncompressed size too large")
            size += member.file_size
            if size > max_uncompressed:
                raise DatasetSchemaError("Archive expanded size exceeds limit")
            base = parts[-1]
            if base in ("timestamps.csv", "coordinates.csv", "rssis.csv", "channels.csv"):
                recognized.add(base)
                folders.add("/".join(parts[:-1]))
    return {
        "raw_zip_sha256": _sha(path),
        "member_count": count,
        "uncompressed_bytes_reported": size,
        "required_file_types_present": sorted(recognized),
        "measurement_directory_count": len(folders),
        "format_status": "DOCUMENTED_STRUCTURE_ONLY_NOT_CONTENTS_VALIDATED",
        "normality_status": "UNVERIFIED",
        "notes": "Check actual column/row representation and timezone before defining an adapter; do not infer BSSID or security from AP ids",
    }


def _sha(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        while chunk := stream.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()
