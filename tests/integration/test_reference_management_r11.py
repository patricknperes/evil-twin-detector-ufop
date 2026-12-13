"""R11.03: explicit, audited reference CRUD without training or actual Wi-Fi."""
from types import SimpleNamespace
from uuid import uuid4
import pytest
from sqlalchemy import select
from etd_local_api.settings import Settings
from etd_local_api.models import ReferenceApprovalEvent

BASE = '/api/v1/references'
HEADERS = {'x-etd-runtime-key': 'x' * 48}
ACTOR = '11111111-1111-4111-8111-111111111111'
BODY = dict(interface_id='wifi-fixture', ssid='Rede-fixture',
            allowed_bssids=['02:00:00:00:ab:cd'], expected_security=['wpa2'],
            confirmation='APPROVE_VERIFIED_LOCAL_APS')
REVOKE = {'confirmation': 'REVOKE_REFERENCE'}


@pytest.fixture
def client(tmp_path, signed_admin_client, monkeypatch):
    with signed_admin_client(Settings('127.0.0.1', 58435, HEADERS['x-etd-runtime-key'], tmp_path)) as c:
        monkeypatch.setattr(c.app.state.scanner, 'interfaces',
                            lambda: [SimpleNamespace(interface_id=BODY['interface_id'])])
        yield c


@pytest.mark.parametrize('method,route,body', [
    ('GET', BASE+'/manage', None), ('POST', BASE, BODY),
    ('POST', BASE+'/'+str(uuid4())+'/revoke', REVOKE)])
def test_requires_signed_admin(client, method, route, body):
    client.event_hooks['request'].clear()
    assert client.request(method, route, json=body).status_code == 401
    assert client.request(method, route, json=body, headers=HEADERS).status_code == 403


@pytest.mark.parametrize('override', [
    {'approved_by': 'forged'}, {'context_id': 'forged'}, {'confirmation': 'NO'},
    {'allowed_bssids': ['ff:ff:ff:ff:ff:ff']}, {'allowed_bssids': ['00:00:00:00:00:00']},
    {'allowed_bssids': ['02:00:00:00:ab:cd','02:00:00:00:AB:CD']},
    {'expected_security': ['WPA2','wpa2']}, {'ssid': 'é'*17}])
def test_invalid_approval(client, override):
    assert client.post(BASE, headers=HEADERS, json={**BODY, **override}).status_code == 422
    assert client.get(BASE+'/manage', headers=HEADERS).json()['total'] == 0


def test_unknown_interface(client):
    assert client.post(BASE, headers=HEADERS, json={**BODY, 'interface_id':'unknown'}).status_code == 404


def test_approve_revoke_revision_and_audit(client):
    first = client.post(BASE, headers=HEADERS, json=BODY)
    assert first.status_code == 201, first.text
    item = first.json()
    ref = item['reference']
    old_id = ref['reference_id']
    assert item['status'] == 'ACTIVE'
    assert ref['approved_by'] == ACTOR
    assert ref['context_id'] == f"{client.app.state.scanner.collector.platform.value}:wifi-fixture"
    assert ref['allowed_bssids'] == ['02:00:00:00:AB:CD']
    assert ref['expected_security'] == ['WPA2']
    assert ref['frozen'] is True
    assert client.post(BASE, headers=HEADERS, json=BODY).status_code == 409
    route = f'{BASE}/{old_id}/revoke'
    assert client.post(route, headers=HEADERS, json={}).status_code == 422
    assert client.post(route, headers=HEADERS, json=REVOKE).json()['status'] == 'REVOKED'
    assert client.post(route, headers=HEADERS, json=REVOKE).status_code == 409
    assert client.post(f'{BASE}/{uuid4()}/revoke', headers=HEADERS, json=REVOKE).status_code == 404
    second = client.post(BASE, headers=HEADERS, json=BODY)
    assert second.status_code == 201, second.text
    new_id = second.json()['reference']['reference_id']
    assert old_id != new_id
    page = client.get(BASE+'/manage?limit=30&offset=0', headers=HEADERS).json()
    assert page['total'] == 2
    assert {x['reference']['reference_id']:x['status'] for x in page['items']} == {old_id:'REVOKED',new_id:'ACTIVE'}
    with client.app.state.storage.session() as db:
        events = db.scalars(select(ReferenceApprovalEvent)).all()
        assert {(r.reference_id,r.action,r.actor) for r in events} == {
            (old_id,'APPROVED',ACTOR),(old_id,'REVOKED',ACTOR),(new_id,'APPROVED',ACTOR)}


def test_revoked_current_revision_does_not_restore_predecessor(client):
    from datetime import datetime, timedelta, timezone
    from evil_twin_contracts.models import TrustedReference
    from etd_local_api.repositories import ReferenceRepository
    context = f"{client.app.state.scanner.collector.platform.value}:wifi-fixture"
    old_id = uuid4()
    now = datetime.now(timezone.utc)
    with client.app.state.storage.session() as db:
        repo = ReferenceRepository(db)
        for ref_id, when in [(old_id, now-timedelta(days=1)), (uuid4(), now)]:
            repo.approve_local(TrustedReference(reference_id=ref_id,version=str(ref_id),
                context_id=context,ssid=BODY['ssid'],allowed_bssids=BODY['allowed_bssids'],
                expected_security=BODY['expected_security'],approved_by=ACTOR,
                approved_at_utc=when,frozen=True), ACTOR)
        current_id = repo.active_for(context, BODY['ssid']).reference_id
    assert client.post(f'{BASE}/{current_id}/revoke',headers=HEADERS,json=REVOKE).status_code == 200
    page = client.get(BASE+'/manage',headers=HEADERS).json()
    assert {x['status'] for x in page['items']} == {'REVOKED','SUPERSEDED'}
    with client.app.state.storage.session() as db:
        assert ReferenceRepository(db).active_for(context, BODY['ssid']) is None
