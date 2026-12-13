"""One-shot, short-lived local administrative capabilities.

The trusted Electron main process issues grants ONLY after a successful remote
MASTER_ADMIN/aal2 authorization. The private local HTTP key alone cannot open
import routes. Grants bind the actor, exact route, method and request digest.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
import threading
import time
from typing import Callable

from fastapi import HTTPException, Request

_ID = re.compile(r'^[0-9a-f-]{36}$')
_NONCE = re.compile(r'^[0-9a-f]{32}$')
_SECRET = re.compile(r'^[0-9a-f]{64}$')


class GrantVerifier:
    def __init__(self, hex_secret: str):
        if not _SECRET.fullmatch(hex_secret):
            raise ValueError('Import signing key must be a 256-bit random hex string')
        self.key = bytes.fromhex(hex_secret)
        self.used: dict[str, int] = {}
        self.lock = threading.Lock()

    def check(self, header: str, method: str, route: str, body: bytes = b'') -> str:
        try:
            if len(header) > 1200 or '.' not in header:
                raise ValueError()
            encoded, signature = header.split('.', 1)
            raw = base64.urlsafe_b64decode(encoded + '=' * (-len(encoded) % 4))
            grant = json.loads(raw)
            if not isinstance(grant, dict) or set(grant) != {'actor', 'method', 'route', 'expires', 'nonce', 'sha256'}:
                raise ValueError()
            actor = grant['actor']
            nonce = grant['nonce']
            expires = grant['expires']
            now = int(time.time())
            if (not isinstance(actor, str) or not _ID.fullmatch(actor)
                or not isinstance(nonce, str) or not _NONCE.fullmatch(nonce)
                or not isinstance(expires, int) or not now <= expires <= now + 90
                or grant['method'] != method or grant['route'] != route
                or grant['sha256'] != hashlib.sha256(body).hexdigest()
                or not re.fullmatch(r'[a-f0-9]{64}', signature)):
                raise ValueError()
            expected = hmac.new(self.key, encoded.encode('ascii'), hashlib.sha256).hexdigest()
            if not hmac.compare_digest(expected, signature):
                raise ValueError()
            with self.lock:
                for key, expiry in list(self.used.items()):
                    if expiry < now:
                        del self.used[key]
                if nonce in self.used:
                    raise ValueError()
                if len(self.used) >= 5000:
                    raise ValueError()
                self.used[nonce] = expires
            return actor
        except (ValueError, TypeError, UnicodeError, KeyError, json.JSONDecodeError, base64.binascii.Error) as exc:
            raise HTTPException(status_code=403, detail='ADMIN_GRANT_INVALID_OR_EXPIRED') from exc


async def require_import_actor(request: Request) -> str:
    verifier: GrantVerifier | None = getattr(request.app.state, 'import_grants', None)
    if verifier is None:
        raise HTTPException(status_code=503, detail='IMPORT_ADMIN_GATE_UNAVAILABLE')
    # Requests are bounded before body parsing; an import upload can be at most 8 MiB.
    length = request.headers.get('content-length')
    if length and (not length.isdigit() or int(length) > 8 * 1024 * 1024):
        raise HTTPException(status_code=413, detail='IMPORT_FILE_TOO_LARGE')
    body = await request.body()
    if len(body) > 8 * 1024 * 1024:
        raise HTTPException(status_code=413, detail='IMPORT_FILE_TOO_LARGE')
    route = request.url.path + ('?' + request.url.query if request.url.query else '')
    return verifier.check(request.headers.get('x-etd-admin-grant', ''), request.method, route, body)
