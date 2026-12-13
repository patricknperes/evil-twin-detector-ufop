"""Opt-in official Zenodo acquisition, never auto-download/redistribute at build time."""

from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import HTTPSHandler, HTTPRedirectHandler, Request, build_opener


class AcquisitionBlocked(ValueError):
    pass


class TrustedRedirects(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, msg, headers, newurl):
        parsed = urlparse(newurl)
        if parsed.scheme != "https" or parsed.hostname != "zenodo.org":
            raise AcquisitionBlocked("Redirect outside official Zenodo HTTPS host denied")
        return super().redirect_request(request, fp, code, msg, headers, newurl)


OPENER = build_opener(HTTPSHandler(), TrustedRedirects())
ZENODO_ID = "6646008"
FILE_NAME = "UM_DSI_DB_v1.0.0_lite.zip"
MAX_BYTES = 80 * 1024 * 1024


def _json_from_official_api() -> dict:
    address = f"https://zenodo.org/api/records/{ZENODO_ID}"
    with OPENER.open(Request(address, headers={"User-Agent": "ETD-dataset-research/1.0"}), timeout=30) as response:
        if int(response.headers.get("Content-Length", "0")) > 1024 * 1024:
            raise AcquisitionBlocked("Zenodo metadata unexpectedly large")
        payload = response.read(1024 * 1024 + 1)
    if len(payload) > 1024 * 1024:
        raise AcquisitionBlocked("Zenodo metadata exceeds maximum size")
    value = json.loads(payload)
    if str(value.get("id")) != ZENODO_ID:
        raise AcquisitionBlocked("Zenodo record identifier mismatch")
    return value


def _license_name(record: dict) -> str:
    metadata = record.get("metadata") or {}
    license_data = metadata.get("license") or {}
    ids = []
    if isinstance(license_data, dict):
        ids.append(license_data.get("id"))
    for entry in metadata.get("rights", []):
        if isinstance(entry, dict):
            ids.append(entry.get("id"))
    ids = [str(item).strip() for item in ids if item]
    if not ids or any(item.lower().startswith(("unknown", "other")) for item in ids):
        raise AcquisitionBlocked("License not machine-verifiable for this individual record")
    return ", ".join(ids)


def _official_file(record: dict) -> tuple[str, int, str | None]:
    files = record.get("files") or []
    if isinstance(files, dict):
        files = files.get("entries") or []
    choices = [item for item in files if item.get("key", item.get("filename")) == FILE_NAME]
    if len(choices) != 1:
        raise AcquisitionBlocked("Exact expected lite ZIP file not present in metadata")
    entry = choices[0]
    url = (entry.get("links") or {}).get("content") or (entry.get("links") or {}).get("self")
    parsed = urlparse(url or "")
    if parsed.scheme != "https" or parsed.hostname != "zenodo.org":
        raise AcquisitionBlocked("File download link is not official Zenodo HTTPS")
    size = int(entry.get("size") or 0)
    if size < 1 or size > MAX_BYTES:
        raise AcquisitionBlocked("File exceeds configured permitted transfer size")
    checksum = entry.get("checksum")
    return url, size, checksum


def acquire_zenodo_lite(raw_dir: Path, *, acknowledge_license: bool, acknowledge_privacy: bool) -> dict:
    if not (acknowledge_license and acknowledge_privacy):
        raise AcquisitionBlocked("Explicit license/privacy acknowledgments required")
    record = _json_from_official_api()
    license_id = _license_name(record)
    file_url, expected_size, declared_checksum = _official_file(record)
    raw_dir.mkdir(parents=True, exist_ok=True)
    target = raw_dir / FILE_NAME
    if target.exists():
        raise AcquisitionBlocked("Raw source already exists; immutable acquisition must not overwrite")
    temporary = raw_dir / (FILE_NAME + ".part")
    if temporary.exists():
        raise AcquisitionBlocked("Incomplete previous download needs manual investigation")
    sha, md5 = hashlib.sha256(), hashlib.md5()  # noqa: S324 - provider legacy checksum only
    total = 0
    try:
        with OPENER.open(Request(file_url, headers={"User-Agent": "ETD-dataset-research/1.0"}), timeout=60) as response:
            with temporary.open("xb") as out:
                while block := response.read(1024 * 1024):
                    total += len(block)
                    if total > MAX_BYTES:
                        raise AcquisitionBlocked("Transfer exceeded 80 MiB limit")
                    sha.update(block)
                    md5.update(block)
                    out.write(block)
        if total != expected_size:
            raise AcquisitionBlocked("Downloaded size does not match provider metadata")
        if declared_checksum and re.fullmatch(r"md5:[a-fA-F0-9]{32}", declared_checksum):
            if md5.hexdigest().lower() != declared_checksum[4:].lower():
                raise AcquisitionBlocked("Provider MD5 checksum differs; download rejected")
        temporary.replace(target)
    except Exception:
        temporary.unlink(missing_ok=True)
        raise
    receipt = {
        "dataset_id": "pt_uminho_zenodo_6646008",
        "zenodo_record_id": ZENODO_ID,
        "download_date": datetime.now(timezone.utc).date().isoformat(),
        "sha256": sha.hexdigest(),
        "bytes": total,
        "provider_md5_for_transport_only": declared_checksum,
        "verified_license_from_record": license_id,
        "redistribution_allowed_in_project": False,
        "training_approved": False,
        "note": "Local acquisition only. Requires raw schema, privacy and normality review before scientific use.",
    }
    (raw_dir / "_local_acquisition_receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    return receipt
