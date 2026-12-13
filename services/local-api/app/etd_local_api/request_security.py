"""Bound private HTTP request metadata before reading bodies or reaching handlers.

No request body, runtime secret or wireless identifier is logged here.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable

MAX_JSON_BYTES = 1 * 1024 * 1024
MAX_IMPORT_BYTES = 8 * 1024 * 1024 + 4096


@dataclass(frozen=True)
class RequestIssue:
    code: str
    message: str
    status: int


def check_request_metadata(method: str, path: str, raw_headers: Iterable[tuple[bytes, bytes]]) -> RequestIssue | None:
    """Reject invalid/oversized requests using only safely bounded header metadata.

    Upload exceptions are restricted to the actual administrative upload endpoint.
    FastAPI's normal parameter validation remains authoritative for JSON schemas.
    """
    headers: dict[str, list[bytes]] = {}
    for name, value in raw_headers:
        key = name.decode('ascii', errors='ignore').lower()
        if key in {'content-length', 'transfer-encoding', 'content-type'}:
            headers.setdefault(key, []).append(value.strip())
    if method not in {'GET', 'POST', 'PUT', 'HEAD'}:
        return RequestIssue('METHOD_NOT_ALLOWED', 'Unsupported local operation', 405)
    if headers.get('transfer-encoding'):
        # No chunked/ambiguous request framing on the desktop's private JSON API.
        return RequestIssue('REQUEST_FRAMING_REJECTED', 'Unsupported request framing', 400)
    lengths = headers.get('content-length', [])
    if len(lengths) > 1:
        return RequestIssue('REQUEST_FRAMING_REJECTED', 'Ambiguous request length', 400)
    if lengths:
        value = lengths[0]
        if not value.isdigit() or len(value) > 12:
            return RequestIssue('REQUEST_FRAMING_REJECTED', 'Invalid request length', 400)
        size = int(value)
        limit = MAX_IMPORT_BYTES if (method == 'POST' and path == '/api/v1/admin/imports/upload') else MAX_JSON_BYTES
        if size > limit:
            return RequestIssue('REQUEST_TOO_LARGE', 'Local request exceeds the configured limit', 413)
        if method in {'GET', 'HEAD'} and size > 0:
            return RequestIssue('REQUEST_BODY_NOT_ALLOWED', 'Read-only operation cannot carry a body', 400)
    return None
