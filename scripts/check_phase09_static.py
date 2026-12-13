#!/usr/bin/env python3
"""Static phase 09 cross-check only. Does NOT execute database, auth, tests or services."""
from __future__ import annotations
import ast,json,subprocess,sys,re
from pathlib import Path
from readme_policy import documentation_layout_valid

ROOT=Path(__file__).resolve().parents[1]
required=[
 'infra/supabase/migrations/20261122090000_etd_admin.sql',
 'infra/supabase/bootstrap_master.sql', 'infra/supabase/functions/etd-admin/index.ts',
 'infra/supabase/config.toml', 'packages/contracts/src/admin.ts',
 'packages/contracts/src/admin-qr.ts','packages/ui-minimal/src/AdminPanel.tsx',
 'apps/android/web/src/admin.ts','tests/unit/admin-qr.test.ts',
 'tests/integration/test_supabase_admin_phase09.py',
 'tests/integration/test_admin_ui_phase09.tsx',
 'config/admin-policy.json','config/phase09-state.json']
for relative in required:
 assert (ROOT/relative).is_file(),relative
assert documentation_layout_valid(ROOT)
for file in ROOT.rglob('*.py'):
 if 'node_modules' not in file.parts:ast.parse(file.read_text(encoding='utf8'),filename=str(file))
for file in ROOT.rglob('*.json'):json.loads(file.read_text(encoding='utf8'))
policy=json.loads((ROOT/'config/phase09-state.json').read_text())
assert policy['phase']=='09' and policy['deliverable_status']=='IMPLEMENTADO_NAO_VALIDADO'
assert not policy['rls_deployed'] and not policy['admin_provisioned'] and not policy['tests_executed']
sql=(ROOT/required[0]).read_text()
for name in ('etd_roles','etd_admin_audit','etd_global_settings','etd_model_catalog'):
 assert f'alter table public.{name} enable row level security' in sql
 assert f'public.{name}' in sql
assert 'from anon, authenticated, public' in sql
for fn in ('etd_change_role','etd_set_global_setting','etd_register_model','etd_change_model_status'):
 assert f'create function public.{fn}' in sql
 assert f'revoke all on function public.{fn}' in sql
assert 'ETD_LAST_MASTER_DENIED' in sql and 'ETD_SELF_ROLE_CHANGE_DENIED' in sql
assert 'etd_audit_no_mutation' in sql
bootstrap=(ROOT/'infra/supabase/bootstrap_master.sql').read_text()
assert "factor_type='totp'" in bootstrap and "status='verified'" in bootstrap
assert 'ETD_MASTER_ALREADY_PROVISIONED' in bootstrap
edge=(ROOT/'infra/supabase/functions/etd-admin/index.ts').read_text()
for term in ("server.auth.getUser(jwt)","server.auth.getClaims(jwt)","aal!=='aal2'", "role!=='MASTER_ADMIN'", "ETD_ALLOWED_ORIGINS",'ADMIN_FORBIDDEN', 'MFA_REQUIRED'):
 assert term in edge,term
assert 'SUPABASE_SERVICE_ROLE_KEY' in edge
assert 'user_metadata' not in edge and 'Deno.serve' in edge
for fn in ('apps/desktop/electron/auth.ts','apps/android/web/src/auth.ts'):
 text=(ROOT/fn).read_text()
 for term in ('mfa.enroll','mfa.challenge','mfa.verify','adminRequest','getUser','normalizeMfaQr'):
  assert term in text,(fn,term)
 assert 'service_role' not in text
desktop=(ROOT/'apps/desktop/renderer/src/App.tsx').read_text()
security=(ROOT/'apps/desktop/renderer/src/modules/security/SecurityPage.tsx').read_text()
# The redesign isolates the authenticated shell by account and authorization mode.
assert "auth.mode === 'AUTHENTICATED' && adminMe?.role === 'MASTER_ADMIN'" in desktop
assert "activeRoute === 'imports' && adminRole && adminMe?.aal==='aal2'" in desktop
assert "activeRoute === 'admin' && adminRole" in desktop
assert 'AdministrationPage' in desktop and 'SecurityPage' in desktop
assert 'AdminPanel' in security and 'view="admin"' in security and 'view="security"' in security
android=(ROOT/'apps/android/web/src/App.tsx').read_text()
assert 'AdminPanel' in android and 'adminMe' in android
assert "'etd:admin-users'" in (ROOT/'apps/desktop/electron/main.ts').read_text()
assert "ipcRenderer.invoke('etd:admin-users'" in (ROOT/'apps/desktop/electron/preload.ts').read_text()
existing=subprocess.run([sys.executable,str(ROOT/'scripts/check_phase08_static.py')],capture_output=True,text=True)
if existing.returncode:raise SystemExit(existing.stdout+existing.stderr)
print('Phase 09 static checks OK (contracts/TS parser/SQL invariant scan/security gates/Python/JSON/archive policy).')
print('PostgreSQL RLS, Edge function, Supabase auth, MFA, npm typecheck, builds and E2E NOT executed.')
