"""Packaging checks using only fabricated public identity fixtures."""
import base64
import importlib.util
import json
from pathlib import Path
import pytest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('etd_public_config_build',ROOT/'scripts/build_release.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
URL='https://example.supabase.co'
KEY='sb_publishable_test_fixture_123'

def jwt(role):
    return 'e30.'+base64.urlsafe_b64encode(json.dumps({'role':role}).encode()).decode().rstrip('=')+'.abc'

def make(tmp_path, **changes):
    value={'version':1,'supabase_url':URL,'supabase_publishable_key':KEY,**changes}
    f=tmp_path/'public-config.v1.json';f.write_text(json.dumps(value),encoding='utf-8');return f

def test_public_config_staged_and_preserves_source(tmp_path):
    f=make(tmp_path);before=f.read_bytes();staged=tmp_path/'stage';staged.mkdir()
    m.stage_public_config(staged,m.read_public_config(f))
    assert json.loads((staged/f.name).read_text())==json.loads(before)
    assert f.read_bytes()==before
    assert f.name in (ROOT/'release/electron-builder.yml').read_text()

def test_no_config_means_no_file(tmp_path):
    m.stage_public_config(tmp_path,None)
    assert not (tmp_path/'public-config.v1.json').exists()

def test_legacy_anon_key(tmp_path):
    assert m.read_public_config(make(tmp_path,supabase_publishable_key=jwt('anon')))['supabase_publishable_key']==jwt('anon')

@pytest.mark.parametrize('changes',[{'supabase_publishable_key':'sb_secret_fixture_12345'}, {'supabase_publishable_key':jwt('service_role')},{'supabase_publishable_key':jwt('authenticated')},{'supabase_publishable_key':'random-string-long-enough'},{'supabase_url':'http://example.supabase.co'},{'supabase_url':URL+'/path'},{'supabase_url':URL+'?query=1'},{'service_role':'not-allowed'},{'version':True},{'supabase_publishable_key':None}])
def test_invalid_config_fails_closed(tmp_path,changes):
    with pytest.raises(SystemExit,match='invalid public Supabase configuration'):m.read_public_config(make(tmp_path,**changes))

def test_invalid_file(tmp_path):
    f=make(tmp_path);f.write_text(' '*8193)
    with pytest.raises(SystemExit):m.read_public_config(f)

def test_inside_source_refused(tmp_path,monkeypatch):
    f=make(tmp_path);monkeypatch.setattr(m,'ROOT',tmp_path)
    with pytest.raises(SystemExit):m.read_public_config(f)

def test_public_r19_guard(tmp_path,monkeypatch):
    monkeypatch.setattr(m,'ROOT',tmp_path)
    p=tmp_path/'apps/desktop/renderer/src/shared/utils/r19Data.ts';p.parent.mkdir(parents=True)
    p.write_text('// The academic research bundle is intentionally not distributed in this edition.\nexport const r19Bundle: unknown = null;\n')
    m.verify_public_bundle_absent()
    p.write_text('export const r19Bundle: unknown = {};')
    with pytest.raises(SystemExit,match='private or unexpected R19'):m.verify_public_bundle_absent()
