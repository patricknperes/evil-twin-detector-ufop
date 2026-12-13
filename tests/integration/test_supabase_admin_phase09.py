"""External authorization test plan. Run only in the dedicated final integration-validation phase.

Environment variables refer to temporary TEST identities and a dedicated Supabase TEST project;
never supply production tokens, private emails, or service keys to the repository.
"""
from __future__ import annotations

import json
import os
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import pytest

URL = os.getenv('ETD_TEST_ADMIN_FUNCTION_URL', '')
ANON = os.getenv('ETD_TEST_PUBLISHABLE_KEY', '')
USER = os.getenv('ETD_TEST_USER_AAL1_JWT', '')
MASTER_AAL1 = os.getenv('ETD_TEST_MASTER_AAL1_JWT', '')
MASTER_AAL2 = os.getenv('ETD_TEST_MASTER_AAL2_JWT', '')
pytestmark=pytest.mark.skipif(not all((URL,ANON,USER,MASTER_AAL1,MASTER_AAL2)),
 reason='Requires temporary test identities, project deployment and verification in Phase 15')


def invoke(jwt:str,action:str,payload:dict|None=None):
    body=json.dumps({'action':action,'payload':payload or {}}).encode()
    req=Request(URL,data=body,method='POST',headers={
        'authorization':'Bearer '+jwt,'apikey':ANON,'content-type':'application/json'})
    try:
        with urlopen(req,timeout=10) as resp:
            return resp.status,json.loads(resp.read().decode())
    except HTTPError as e:
        return e.code,json.loads(e.read().decode())


def test_user_has_no_admin_read_access():
    assert invoke(USER,'users.list',{'page':1,'limit':5})[0]==403
    assert invoke(USER,'audit.list',{'page':1,'limit':5})[0]==403


def test_admin_requires_current_mfa_assurance():
    assert invoke(MASTER_AAL1,'users.list',{'page':1,'limit':5})[0]==403
    assert invoke(MASTER_AAL2,'users.list',{'page':1,'limit':5})[0]==200


def test_untrusted_user_cannot_change_role():
    status,_=invoke(USER,'roles.change',{'user_id':'00000000-0000-4000-8000-000000000001','role':'MASTER_ADMIN'})
    assert status==403


def test_admin_me_is_subject_to_signed_access_token():
    status,body=invoke(USER,'me')
    assert status==200 and body['role']=='USER'
    status,body=invoke(MASTER_AAL1,'me')
    assert status==200 and body['role']=='MASTER_ADMIN' and body['mfa_required'] is True


def test_local_authorization_for_laboratory_requires_master_aal2():
    for capability in ('science','models','metrics','reports','diagnostics'):
        payload={'capability':capability}
        assert invoke(USER,'local.authorize',payload)[0]==403
        assert invoke(MASTER_AAL1,'local.authorize',payload)[0]==403
        status,body=invoke(MASTER_AAL2,'local.authorize',payload)
        assert status==200 and body['permitted'] is True and body['capability']==capability
    assert invoke(MASTER_AAL2,'local.authorize',{'capability':'arbitrary'})[0]==400
