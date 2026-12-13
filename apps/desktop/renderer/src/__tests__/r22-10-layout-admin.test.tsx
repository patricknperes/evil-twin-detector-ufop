import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminActions, AdminUser, GlobalSetting, ModelCatalogItem, AdminAuditItem } from '@etd/contracts';
import { AdministrationPage, SecurityPage } from '../modules/security/SecurityPage';
import { DiagnosticsPage } from '../modules/diagnostics/DiagnosticsPage';
import { SettingsPage } from '../modules/settings/SettingsPage';
import { installDialogTestShim } from './r21-dialog-setup';
installDialogTestShim();
afterEach(()=>{cleanup();vi.restoreAllMocks();});
const created_at='2026-11-24T01:00:00Z';
const user:AdminUser={id:'uuid-user-fixture-1',email:'user@example.test',role:'USER',email_confirmed:true,created_at};
const admin:AdminUser={id:'uuid-admin-fixture-2',email:'admin@example.test',role:'MASTER_ADMIN',email_confirmed:true,created_at};
const policy:GlobalSetting={setting_key:'min_scan_interval_seconds',setting_value:120,revision:4,modified_at:created_at};
const model:ModelCatalogItem={model_version:'fixture-model',manifest_sha256:'a'.repeat(64),status:'DRAFT',created_at,updated_at:created_at};
const event:AdminAuditItem={event_id:'audit-1',occurred_at:created_at,actor_user_id:admin.id,action:'imports.authorize',target_id:'fixture-target',permitted:false,reason_code:'IMPORT_DISABLED_BY_POLICY'};
function actionsFixture(){return {
 me:vi.fn().mockResolvedValue({role:'MASTER_ADMIN',aal:'aal2',mfa_required:true}),mfaFactors:vi.fn().mockResolvedValue({factor_ids:['fixture-factor']}),
 mfaEnroll:vi.fn(),mfaVerify:vi.fn(),users:vi.fn().mockResolvedValue({users:[user,admin],page:1,limit:10,has_more:false}),changeRole:vi.fn().mockResolvedValue({updated:true}),
 settings:vi.fn().mockResolvedValue({items:[policy]}),saveSetting:vi.fn().mockResolvedValue({revision:5}),models:vi.fn().mockResolvedValue({items:[model]}),registerModel:vi.fn().mockResolvedValue({registered:true}),changeModel:vi.fn().mockResolvedValue({updated:true}),audit:vi.fn().mockResolvedValue({items:[event],page:1,limit:10}),
 } satisfies AdminActions;}
async function mountAdmin(a=actionsFixture()){render(<AdministrationPage actions={a} onMe={vi.fn()}/>);await screen.findByRole('tablist',{name:'Áreas administrativas'});return a;}
describe('R22.10 responsive layout and administration',()=>{
 it('renders all diagnostics together and preserves the unknown permission and inactive model',async()=>{
  Object.defineProperty(window,'etd',{configurable:true,value:{runtimeStatus:vi.fn().mockResolvedValue({service_version:'0.1.0',api_version:1,database:'ready',schema_revision:'0008',scans_total:836,observations_total:18524}),diagnostics:vi.fn().mockResolvedValue({collector:{platform:'WINDOWS',collector_status:'READY',permissions_status:'UNKNOWN',active_scan_id:null},model:{available:false,reason_code:'MODEL_NOT_ACTIVATED'},inference:'LOCAL_ONLY: does not update trained model or reference'}),wifiInterfaces:vi.fn().mockResolvedValue([{interface_id:'fixture',description:'Intel Wi-Fi',state:'1',radio_enabled:true}])}});
  render(<DiagnosticsPage refreshSeconds={120}/>);
  for(const name of ['Serviço e banco','Coletor e permissões','Interfaces detectadas','Inferência'])expect(screen.getByRole('heading',{name})).toBeTruthy();
  expect(screen.queryByRole('tablist')).toBeNull();expect(await screen.findByText('Não confirmado',{exact:true})).toBeTruthy();
  expect(await screen.findByText('Indisponível',{exact:true})).toBeTruthy();expect(await screen.findByText('Intel Wi-Fi')).toBeTruthy();
  expect(screen.queryByText('Permitido',{exact:true})).toBeNull();
 });
 it('keeps the appearance, preferences and manual purge in one responsive grid',async()=>{
  Object.defineProperty(window,'etd',{configurable:true,value:{getPreferences:vi.fn().mockResolvedValue({refresh_seconds:10,mask_bssid:true,manual_retention_days:90})}});
  const {container}=render(<SettingsPage refreshSeconds={120} onPreferencesSaved={vi.fn()}/>);
  expect(container.querySelector('.etd-r2210-grid')?.children.length).toBe(3);
  expect(await screen.findByRole('heading',{name:'Aparência'})).toBeTruthy();expect(screen.getByRole('heading',{name:'Preferências locais'})).toBeTruthy();expect(screen.getByRole('heading',{name:'Limpeza manual de histórico'})).toBeTruthy();
 });
 it('uses a real ComplexTable for users, distinguishes role tags and hides redundant pagination',async()=>{
  const a=await mountAdmin();const table=await screen.findByRole('table',{name:'Usuários'});expect(table.closest('.etd-complex-table')).toBeTruthy();
  expect(within(table).getByText('Administrador').getAttribute('data-admin')).toBe('true');expect(within(table).getByText('Usuário comum').getAttribute('data-admin')).toBe('false');
  expect(screen.queryByRole('navigation',{name:'Paginação'})).toBeNull();expect(screen.getByText('2 registros')).toBeTruthy();
  expect(screen.getByRole('button',{name:'Atualizar dados administrativos'}).closest('.etd-featured-card')).toBeTruthy();expect(screen.queryByText(user.id)).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:`Mais ações: ${user.email}`}));fireEvent.click(screen.getByRole('button',{name:'Visualizar'}));expect(within(screen.getByRole('dialog')).getByText(user.id)).toBeTruthy();expect(a.changeRole).not.toHaveBeenCalled();
 });
 it('requires explicit role change confirmation and preserves the server user id',async()=>{
  const a=await mountAdmin();await screen.findByRole('table',{name:'Usuários'});fireEvent.click(screen.getByRole('button',{name:`Mais ações: ${user.email}`}));fireEvent.click(screen.getByRole('button',{name:'Alterar perfil'}));
  const editor=screen.getByRole('dialog',{name:'Alterar perfil'});expect(within(editor).queryByText('Nome não informado')).toBeNull();expect(within(editor).getByText(user.email!)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Novo perfil'),{target:{value:'MASTER_ADMIN'}});const save=screen.getByRole('button',{name:'Salvar alteração'}) as HTMLButtonElement;expect(save.disabled).toBe(true);expect(a.changeRole).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox',{name:'Confirmo a alteração das permissões.'}));fireEvent.click(save);await waitFor(()=>expect(a.changeRole).toHaveBeenCalledWith({user_id:user.id,role:'MASTER_ADMIN'}));
 });
 it('preserves page size and real next/previous semantics for user queries',async()=>{
  const a=actionsFixture();a.users.mockResolvedValueOnce({users:[user],page:1,limit:10,has_more:true}).mockResolvedValueOnce({users:[admin],page:2,limit:10,has_more:false});await mountAdmin(a);await screen.findByText(user.email!);
  fireEvent.click(screen.getByRole('button',{name:'Próxima'}));await screen.findByText(admin.email!);expect(a.users).toHaveBeenLastCalledWith({page:2,limit:10});expect((screen.getByRole('button',{name:'Anterior'}) as HTMLButtonElement).disabled).toBe(false);expect((screen.getByRole('button',{name:'Próxima'}) as HTMLButtonElement).disabled).toBe(true);
 });
 it('edits policies through a modal with the original revision and range checks',async()=>{
  const a=await mountAdmin();fireEvent.click(screen.getByRole('tab',{name:'Configurações globais'}));await screen.findByRole('heading',{name:'Intervalo mínimo de varredura'});fireEvent.click(screen.getByRole('button',{name:'Editar'}));
  const input=screen.getByLabelText('Intervalo mínimo de varredura (segundos)');fireEvent.change(input,{target:{value:'119'}});const save=screen.getByRole('button',{name:'Salvar'}) as HTMLButtonElement;expect(save.disabled).toBe(true);fireEvent.change(input,{target:{value:'180'}});fireEvent.click(save);await waitFor(()=>expect(a.saveSetting).toHaveBeenCalledWith({key:policy.setting_key,value:180,revision:4}));
 });
 it('uses the shared catalog table and only reviews after explicit confirmation',async()=>{
  const a=await mountAdmin();fireEvent.click(screen.getByRole('tab',{name:'Catálogo de modelos'}));const table=await screen.findByRole('table',{name:'Catálogo de modelos'});expect(table.closest('.etd-complex-table')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:`Mais ações: ${model.model_version}`}));fireEvent.click(screen.getByRole('button',{name:'Revisar metadados'}));expect(a.changeModel).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'Confirmar revisão'}));await waitFor(()=>expect(a.changeModel).toHaveBeenCalledWith({version:model.model_version,status:'METADATA_REVIEWED'}));
 });
 it('uses the shared audit table, retains reason and actor in details, and keeps errors distinct from empty data',async()=>{
  const a=await mountAdmin();fireEvent.click(screen.getByRole('tab',{name:'Auditoria'}));const table=await screen.findByRole('table',{name:'Auditoria'});expect(table.closest('.etd-complex-table')).toBeTruthy();expect(within(table).getByText('Negado',{exact:true})).toBeTruthy();expect(screen.queryByRole('navigation',{name:'Paginação'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:`Mais ações: evento ${event.event_id}`}));fireEvent.click(screen.getByRole('button',{name:'Visualizar'}));const dialog=screen.getByRole('dialog',{name:'Detalhes da auditoria'});expect(within(dialog).getByText(event.actor_user_id!)).toBeTruthy();expect(within(dialog).getAllByText(event.reason_code!).length).toBeGreaterThan(0);fireEvent.click(within(dialog).getByRole('button',{name:/^Fechar$/}));
  a.audit.mockRejectedValueOnce(new Error('AUDIT_UNAVAILABLE'));fireEvent.click(screen.getByRole('button',{name:'Atualizar dados administrativos'}));expect(await screen.findByText('AUDIT_UNAVAILABLE')).toBeTruthy();expect(screen.queryByText('Nenhum evento nesta consulta')).toBeNull();
 });
 it('does not mark an unverified authenticator as unconfigured or enable enrollment after a session failure',async()=>{
  const a=actionsFixture();a.mfaFactors.mockRejectedValue(new Error('MFA_UNAVAILABLE'));render(<SecurityPage actions={a} onMe={vi.fn()} accountName="Conta de teste"/>);expect(await screen.findByText('MFA_UNAVAILABLE')).toBeTruthy();expect(screen.queryByText('Não configurada')).toBeNull();expect((screen.getByRole('button',{name:'Cadastrar autenticador'}) as HTMLButtonElement).disabled).toBe(true);expect(a.mfaEnroll).not.toHaveBeenCalled();
 });
});
