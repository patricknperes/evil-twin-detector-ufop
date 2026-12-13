"""Test-only signed local grants. No production authorization bypass."""
import base64
import hashlib
import hmac
import json
import time
from contextlib import contextmanager
from dataclasses import replace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from etd_local_api.api import create_app
from etd_local_api.permissions import local_admin_capability

PROFILE = '11111111-1111-4111-8111-111111111111'
KEY = 'ab' * 32


@pytest.fixture
def signed_admin_client():
    @contextmanager
    def open_client(settings):
        settings = replace(settings, import_gate_key=KEY, profile_id=PROFILE)
        with TestClient(create_app(settings)) as client:
            def sign(request):
                if not request.headers.get('x-etd-runtime-key') or not local_admin_capability(request.url.path):
                    return
                route = request.url.raw_path.decode('ascii')
                grant = dict(actor=PROFILE, method=request.method, route=route,
                             expires=int(time.time())+45, nonce=uuid4().hex,
                             sha256=hashlib.sha256(request.content).hexdigest())
                encoded = base64.urlsafe_b64encode(json.dumps(grant).encode()).decode().rstrip('=')
                request.headers['x-etd-admin-grant'] = encoded + '.' + hmac.new(bytes.fromhex(KEY), encoded.encode(), hashlib.sha256).hexdigest()
            client.event_hooks['request'].append(sign)
            yield client
    return open_client
