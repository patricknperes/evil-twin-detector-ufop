import React, {useCallback, useEffect, useRef, useState} from 'react';
import type {AdminActions, AdminMe, AdminUser, GlobalSetting, ModelCatalogItem, AdminAuditItem} from '@etd/contracts';

type Section='users'|'settings'|'models'|'audit';
export type AdminRowAction={id:string;label:string;onSelect:()=>void;disabled?:boolean;danger?:boolean};
export type AdminPagerProps={page:number;limit:number;count:number;total?:number;hasNext:boolean;disabled:boolean;onPage:(page:number)=>void};
export type AdminRoleEditorProps={user:AdminUser;busy:boolean;error:string;onClose:()=>void;onSave:(role:'USER'|'MASTER_ADMIN')=>void};
export type AdminSecurityProps={me:AdminMe|null;busy:boolean;error:string;factorIds:string[];provisioning:{factor_id:string;qr_code:string}|null;otp:string;setOtp:(value:string)=>void;onEnroll:()=>void;onVerify:()=>Promise<boolean>;onCancel:()=>void};
export type AdminDesktopProps={
 view:'security'|'admin';me:AdminMe|null;adminEnabled:boolean;busy:boolean;sessionLoading:boolean;factorsKnown:boolean;error:string;notice:string;
 security:AdminSecurityProps;onRevalidate:()=>void;section:Section;onSection:(section:Section)=>void;
 loading:boolean;queryError:string;onRefresh:()=>void;
 users:AdminUser[];userPage:number;usersLimit:number;hasMore:boolean;onUserPage:(page:number)=>void;
 settings:GlobalSetting[];onSaveSetting:(item:GlobalSetting,value:number|boolean)=>Promise<boolean>;
 models:ModelCatalogItem[];newVersion:string;newHash:string;setNewVersion:(value:string)=>void;setNewHash:(value:string)=>void;
 onRegister:()=>Promise<boolean>;onReview:(item:ModelCatalogItem,status:'METADATA_REVIEWED'|'ARCHIVED')=>Promise<boolean>;
 audit:AdminAuditItem[];auditPage:number;auditLimit:number;onAuditPage:(page:number)=>void;
 roleEditor:AdminUser|null;onEditRole:(user:AdminUser)=>void;onCloseRole:()=>void;onSaveRole:(role:'USER'|'MASTER_ADMIN')=>void;
};
export type AdminPresentation={renderRoleEditor?:(props:AdminRoleEditorProps)=>React.ReactNode;renderSecurity?:(props:AdminSecurityProps)=>React.ReactNode;renderText?:(value:string)=>React.ReactNode;renderActions:(actions:AdminRowAction[],label:string)=>React.ReactNode;renderPager:(props:AdminPagerProps)=>React.ReactNode;renderStatus:(label:string,tone:'neutral'|'success'|'warning'|'danger'|'info')=>React.ReactNode};
const code=(error:unknown):string=>error instanceof Error ? error.message.replace(/^Error invoking remote method: /,'').slice(0,150):'ADMIN_UNAVAILABLE';
const format=(value:string)=>new Date(value).toLocaleString('pt-BR');
export function AdminPanel({actions,view,onMe,renderRefresh,recordsPerPage,presentation,renderDesktop}:{actions:AdminActions;presentation?:AdminPresentation;renderDesktop?:(props:AdminDesktopProps)=>React.ReactNode;renderRefresh?:(props:{onClick:()=>void;disabled:boolean})=>React.ReactNode;view:'security'|'admin';recordsPerPage?:number;onMe?:(me:AdminMe|null)=>void}){
 const [me,setMe]=useState<AdminMe|null>(null);
 const [error,setError]=useState('');const [notice,setNotice]=useState('');const [busy,setBusy]=useState(false);
 const [factorIds,setFactorIds]=useState<string[]>([]);const [provisioning,setProvisioning]=useState<{factor_id:string;qr_code:string}|null>(null);
 const [otp,setOtp]=useState('');const [section,setSection]=useState<Section>('users');
 const [users,setUsers]=useState<AdminUser[]>([]);const [userPage,setUserPage]=useState(1);const [hasMore,setHasMore]=useState(false);
 const [settings,setSettings]=useState<GlobalSetting[]>([]);
 const [models,setModels]=useState<ModelCatalogItem[]>([]);
 const [modelPage,setModelPage]=useState(1);
 const usersLimit=recordsPerPage??20,auditLimit=recordsPerPage??25;
 const modelPages=recordsPerPage?Math.max(1,Math.ceil(models.length/recordsPerPage)):1;
 const currentModelPage=Math.min(modelPage,modelPages);
 useEffect(()=>{if(modelPage!==currentModelPage)setModelPage(currentModelPage);},[modelPage,currentModelPage]);
 const [audit,setAudit]=useState<AdminAuditItem[]>([]);const [auditPage,setAuditPage]=useState(1);
 const [newVersion,setNewVersion]=useState('');const [newHash,setNewHash]=useState('');
 const [newRole,setNewRole]=useState<Record<string,'USER'|'MASTER_ADMIN'>>({});
 const [roleEditor,setRoleEditor]=useState<AdminUser|null>(null);
 const [sessionLoading,setSessionLoading]=useState(true);
 const [factorsKnown,setFactorsKnown]=useState(false);
 const sessionRequest=useRef(0);
 const refreshMe=useCallback(async()=>{
  const id=++sessionRequest.current;setSessionLoading(true);
  try{const result=await actions.me();const factors=await actions.mfaFactors();if(id!==sessionRequest.current)return;
   setMe(result);setFactorIds(factors.factor_ids);setFactorsKnown(true);onMe?.(result);setError('');
  }catch(e){if(id!==sessionRequest.current)return;setMe(null);setFactorIds([]);setFactorsKnown(false);onMe?.(null);setError(code(e));}
  finally{if(id===sessionRequest.current)setSessionLoading(false);}
 },[actions,onMe]);
 useEffect(()=>{void refreshMe();return ()=>{sessionRequest.current++;};},[refreshMe]);
 const adminEnabled=!sessionLoading&&me?.role==='MASTER_ADMIN'&&me.aal==='aal2';
 async function run(operation:()=>Promise<unknown>,message:string){
  setBusy(true);setError('');setNotice('');
  try{await operation();setNotice(message);return true;}catch(e){setError(code(e));return false;}finally{setBusy(false);}
 }
 const requestId=useRef(0);
 const queryKey=`${section}:${section==='users'?userPage:section==='audit'?auditPage:1}`;
 const [query,setQuery]=useState<{key:string;loading:boolean;error:string}>({key:'',loading:true,error:''});
 const load=useCallback(async()=>{
  if(!adminEnabled||view!=='admin')return;
  const id=++requestId.current;
  setQuery({key:queryKey,loading:true,error:''});
  try{
   if(section==='users'){const p=await actions.users({page:userPage,limit:usersLimit});if(id!==requestId.current)return;setUsers(p.users);setHasMore(p.has_more);}
   else if(section==='settings'){const p=await actions.settings();if(id!==requestId.current)return;setSettings(p.items);}
   else if(section==='models'){const p=await actions.models();if(id!==requestId.current)return;setModels(p.items);}
   else {const p=await actions.audit({page:auditPage,limit:auditLimit});if(id!==requestId.current)return;setAudit(p.items);}
   setQuery({key:queryKey,loading:false,error:''});setError('');
  }catch(e){if(id!==requestId.current)return;setQuery({key:queryKey,loading:false,error:code(e)});if(!renderDesktop)setError(code(e));}
 },[actions,adminEnabled,auditPage,section,userPage,view,usersLimit,auditLimit,queryKey,renderDesktop]);
 useEffect(()=>{void load();return ()=>{requestId.current++;};},[load]);
 async function enroll(){await run(async()=>setProvisioning(await actions.mfaEnroll()),'Confira o aplicativo autenticador e valide o código.');}
 async function verify(){let verified=false;await run(async()=>{
  const factor_id=provisioning?.factor_id || factorIds[0];
  if(!factor_id||!/^[0-9]{6}$/.test(otp))throw Error('MFA_INVALID_CODE');
  const result=await actions.mfaVerify({factor_id,code:otp});setMe(result);onMe?.(result);
  setProvisioning(null);setOtp('');verified=true;setFactorsKnown(false);setFactorIds((await actions.mfaFactors()).factor_ids);setFactorsKnown(true);
 },'Segundo fator verificado nesta sessão.');return verified;}
 async function changeRole(user:AdminUser,explicitRole?:'USER'|'MASTER_ADMIN'){
  const role=explicitRole||newRole[user.id]||user.role;
  if(role===user.role)return;
  if(!explicitRole&&!window.confirm(`Alterar papel da conta ${user.id} para ${role}?`))return;
  if(!adminEnabled||busy)return;
  await run(async()=>{await actions.changeRole({user_id:user.id,role});setRoleEditor(null);await load();},'Papel atualizado no servidor.');
 }
 async function updateSetting(item:GlobalSetting,value:number|boolean){
  if(!adminEnabled||busy)return false;
  return run(async()=>{await actions.saveSetting({key:item.setting_key,value,revision:item.revision});
   if(renderDesktop)await load();else setSettings((await actions.settings()).items);},'Configuração global atualizada.');
 }
 async function register(){if(!adminEnabled||busy)return false;return run(async()=>{
  if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(newVersion)||!/^[0-9a-f]{64}$/.test(newHash))throw Error('INVALID_MODEL_METADATA');
  await actions.registerModel({version:newVersion,manifest_sha256:newHash});
  if(renderDesktop){setNewVersion('');setNewHash('');await load();}else{setModels((await actions.models()).items);setNewVersion('');setNewHash('');}
 },'Metadados do modelo registrados como DRAFT. Nenhum modelo foi ativado.');}
 async function review(item:ModelCatalogItem,status:'METADATA_REVIEWED'|'ARCHIVED',confirmed=false){
  if(!adminEnabled||busy||item.status!=='DRAFT')return false;
  if(!confirmed&&!window.confirm(`${status} para ${item.model_version}? Isso NÃO ativa inferência.`))return false;
  return run(async()=>{await actions.changeModel({version:item.model_version,status});if(renderDesktop)await load();else setModels((await actions.models()).items);},'Estado do catálogo atualizado.');
 }
 if(renderDesktop)return <>{renderDesktop({view,me,adminEnabled,busy,sessionLoading,factorsKnown,error,notice,
  security:{me,busy,error,factorIds,provisioning,otp,setOtp,onEnroll:()=>void enroll(),onVerify:verify,onCancel:()=>{setProvisioning(null);setOtp('');}},
  onRevalidate:()=>void refreshMe(),section,onSection:s=>{if(!busy){setSection(s);setRoleEditor(null);}},
  loading:query.key!==queryKey||query.loading,queryError:query.key===queryKey?query.error:'',onRefresh:()=>void load(),
  users,userPage,usersLimit,hasMore,onUserPage:setUserPage,settings,onSaveSetting:updateSetting,
  models,newVersion,newHash,setNewVersion,setNewHash,onRegister:register,onReview:(item,status)=>review(item,status,true),
  audit,auditPage,auditLimit,onAuditPage:setAuditPage,roleEditor,onEditRole:setRoleEditor,onCloseRole:()=>setRoleEditor(null),onSaveRole:role=>{if(roleEditor)void changeRole(roleEditor,role);}
 })}</>;
 const text=(value:string)=>presentation?.renderText?presentation.renderText(value):value;
 return <section className="admin-panel">
  {!presentation&&<h2>{view==='security'?'Conta e autenticação multifator':'Administração'}</h2>}
  {error&&<p role="alert" className="notice notice-error">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  <div className={presentation?"etd-r2209-admin-session":undefined}><p>Papel verificado: {me?.role||'indisponível'} · MFA da sessão: {me?.aal||'não verificado'}</p><button type="button" disabled={busy} onClick={()=>void refreshMe()}>Revalidar acesso</button></div>
  {view==='security'&&(presentation?.renderSecurity?presentation.renderSecurity({me,busy,error,factorIds,provisioning,otp,setOtp,onEnroll:()=>void enroll(),onVerify:verify,onCancel:()=>{setProvisioning(null);setOtp('');}}):<fieldset><legend>Autenticador TOTP</legend>
   <p>A configuração e o segundo fator exigem internet. O código QR contém um segredo: não compartilhe nem salve capturas.</p>
   {factorIds.length===0&&!provisioning&&<button disabled={busy||!me} onClick={()=>void enroll()}>Cadastrar autenticador</button>}
   {provisioning&&<div><p>Leia o QR no aplicativo autenticador.</p>
     <img src={provisioning.qr_code} width={180} height={180} alt="Código QR temporário para configurar MFA"/></div>}
   {(provisioning||factorIds.length>0)&&<label>Código de 6 dígitos
     <input value={otp} inputMode="numeric" autoComplete="one-time-code" maxLength={6} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))}/>
     <button disabled={busy||otp.length!==6} onClick={()=>void verify()}>Verificar código</button>
   </label>}
   {factorIds.length>0&&<p>Autenticador verificado cadastrado na conta.</p>}
  </fieldset>)}
  {view==='admin'&&!adminEnabled&&<p>Operações administrativas exigem conta MASTER_ADMIN, conexão e MFA de nível aal2. Configure e confirme o autenticador em “Conta e segurança”.</p>}
  {view==='admin'&&adminEnabled&&<>
   <nav aria-label="Áreas administrativas">{(['users','settings','models','audit'] as Section[]).map(s=><button key={s} type="button" aria-current={section===s?'page':undefined} disabled={busy} onClick={()=>setSection(s)}>{({users:'Usuários',settings:'Configurações globais',models:'Catálogo de modelos',audit:'Auditoria'})[s]}</button>)}</nav>
   {renderRefresh?renderRefresh({onClick:()=>void load(),disabled:busy}):<button onClick={()=>void load()} disabled={busy}>Atualizar dados administrativos</button>}
   {section==='users'&&<><h3>Usuários</h3><table className={presentation?.renderText?'etd-admin-table':undefined}><thead><tr><th>{text('Identidade')}</th><th>{text('Confirmação')}</th><th>{text('Papel')}</th><th aria-label={presentation?'Ações do registro':undefined}>{presentation?null:'Ação'}</th></tr></thead><tbody>
    {users.map(user=><tr key={user.id}><td>{text(user.email||'Sem e-mail')}<small>{text(user.id)}</small></td><td>{presentation?presentation.renderStatus(user.email_confirmed?'Confirmado':'Não confirmado',user.email_confirmed?'success':'neutral'):user.email_confirmed?'Sim':'Não'}</td>
    <td>{presentation?.renderRoleEditor?presentation.renderStatus(user.role==='MASTER_ADMIN'?'Administrador':'Usuário comum','neutral'):<select disabled={busy} value={newRole[user.id]||user.role} onChange={e=>setNewRole(prev=>({...prev,[user.id]:e.target.value as 'USER'|'MASTER_ADMIN'}))}>
     <option value="USER">USER</option><option value="MASTER_ADMIN">MASTER_ADMIN</option></select>}</td>
    <td>{presentation?.renderRoleEditor?presentation.renderActions([{id:'role',label:'Alterar perfil',disabled:busy,onSelect:()=>setRoleEditor(user)}],'Alterar perfil'):presentation?presentation.renderActions([{id:'role',label:'Salvar papel',disabled:busy||user.role===(newRole[user.id]||user.role),onSelect:()=>void changeRole(user)}],'Salvar papel'):<button disabled={busy||user.role===(newRole[user.id]||user.role)} onClick={()=>void changeRole(user)}>Salvar papel</button>}</td></tr>)}</tbody></table>
    {users.length===0&&<p>Nenhuma conta encontrada nesta página.</p>}
    {presentation?presentation.renderPager({page:userPage,limit:usersLimit,count:users.length,hasNext:hasMore,disabled:busy,onPage:setUserPage}):<PaginationGroup compact={Boolean(recordsPerPage)}><button disabled={busy||userPage===1} onClick={()=>setUserPage(p=>p-1)}>Anterior</button>
    <span> Página {userPage} </span><button disabled={busy||!hasMore} onClick={()=>setUserPage(p=>p+1)}>Próxima</button></PaginationGroup>}
   </>}
   {roleEditor&&presentation?.renderRoleEditor?.({user:roleEditor,busy,error,onClose:()=>setRoleEditor(null),onSave:role=>void changeRole(roleEditor,role)})}
   {section==='settings'&&<><h3>Configurações globais</h3><p>Políticas registradas para integração nas próximas fases; não alteram retroativamente os scanners locais.</p>
    {settings.map(item=><GlobalSettingEditor key={item.setting_key} friendly={Boolean(presentation)} item={item} disabled={busy} onSave={v=>void updateSetting(item,v)}/>)}
   </>}
   {section==='models'&&<><h3>Catálogo de versões</h3><p>Revisão de metadados NÃO aprova um experimento nem ativa modelos em dispositivos.</p>
    <label>Versão<input value={newVersion} onChange={e=>setNewVersion(e.target.value)} maxLength={120}/></label>
    <label>SHA-256 do manifesto<input value={newHash} onChange={e=>setNewHash(e.target.value)} maxLength={64}/></label>
    <button disabled={busy} onClick={()=>void register()}>Registrar metadados</button>
    <table className={presentation?.renderText?'etd-admin-table':undefined}><thead><tr><th>{text('Versão')}</th><th>{text('SHA-256')}</th><th>{text('Estado')}</th><th aria-label={presentation?'Ações do registro':undefined}>{presentation?null:'Revisar'}</th></tr></thead><tbody>{(recordsPerPage?models.slice((currentModelPage-1)*recordsPerPage,currentModelPage*recordsPerPage):models).map(m=><tr key={m.model_version}>
     <td>{text(m.model_version)}</td><td><code>{presentation?.renderText?text(m.manifest_sha256):`${m.manifest_sha256.slice(0,16)}…`}</code></td><td>{presentation?presentation.renderStatus(m.status,m.status==='DRAFT'?'neutral':'info'):m.status}</td>
     <td>{m.status==='DRAFT'&&presentation?presentation.renderActions([{id:'review',label:'Revisar metadados',disabled:busy,onSelect:()=>void review(m,'METADATA_REVIEWED')},{id:'archive',label:'Arquivar',danger:true,disabled:busy,onSelect:()=>void review(m,'ARCHIVED')}],'Revisar modelo'):m.status==='DRAFT'?<><button disabled={busy} onClick={()=>void review(m,'METADATA_REVIEWED')}>Revisar metadados</button>
     <button disabled={busy} onClick={()=>void review(m,'ARCHIVED')}>Arquivar</button></>:'—'}</td></tr>)}</tbody></table>
    {models.length===0&&<p>Não há modelos registrados.</p>}
    {presentation?presentation.renderPager({page:currentModelPage,limit:recordsPerPage??Math.max(1,models.length),count:models.slice((currentModelPage-1)*(recordsPerPage??Math.max(1,models.length)),currentModelPage*(recordsPerPage??Math.max(1,models.length))).length,total:models.length,hasNext:currentModelPage<modelPages,disabled:busy,onPage:setModelPage}):recordsPerPage&&modelPages>1&&<div className="etd-admin-pagination"><button disabled={busy||currentModelPage===1} onClick={()=>setModelPage(currentModelPage-1)}>Anterior</button><span>Página {currentModelPage} de {modelPages} — {models.length} registro(s)</span><button disabled={busy||currentModelPage===modelPages} onClick={()=>setModelPage(currentModelPage+1)}>Próxima</button></div>}
   </>}
   {section==='audit'&&<><h3>Auditoria</h3><table className={presentation?.renderText?'etd-admin-table':undefined}><thead><tr><th>{text('Data')}</th><th>{text('Ator')}</th><th>{text('Operação')}</th><th>{text('Resultado')}</th></tr></thead><tbody>
    {audit.map(e=><tr key={e.event_id}><td>{text(format(e.occurred_at))}</td><td>{text(e.actor_user_id||'não identificado')}</td>
     <td>{presentation?<span title={`${e.action} ${e.target_id||''}`}>{({"imports.authorize":"Autorizar importação","settings.update":"Atualizar configuração"} as Record<string,string>)[e.action]??e.action}{e.target_id?` · ${e.target_id}`:''}</span>:text(`${e.action} ${e.target_id||''}`)}</td><td>{presentation?presentation.renderStatus(e.permitted?'Permitido':`Negado (${e.reason_code||'não informado'})`,e.permitted?'success':'warning'):e.permitted?'Permitido':`Negado (${e.reason_code||'não informado'})`}</td></tr>)}</tbody></table>
    {audit.length===0&&<p>Nenhum evento nesta página.</p>}
    {presentation?presentation.renderPager({page:auditPage,limit:auditLimit,count:audit.length,hasNext:audit.length===auditLimit,disabled:busy,onPage:setAuditPage}):<PaginationGroup compact={Boolean(recordsPerPage)}><button disabled={busy||auditPage===1} onClick={()=>setAuditPage(p=>p-1)}>Anterior</button>
    <span> Página {auditPage} </span><button disabled={busy||audit.length<auditLimit} onClick={()=>setAuditPage(p=>p+1)}>Próxima</button></PaginationGroup>}
   </>}
  </>}
 </section>;
}
function PaginationGroup({compact,children}:{compact:boolean;children:React.ReactNode}){return compact?<div className="etd-admin-pagination">{children}</div>:<>{children}</>;}
function GlobalSettingEditor({item,disabled,onSave,friendly=false}:{item:GlobalSetting;disabled:boolean;onSave:(value:number|boolean)=>void;friendly?:boolean}){
 const [value,setValue]=useState<number|boolean>(item.setting_value);
 useEffect(()=>setValue(item.setting_value),[item.setting_value,item.revision]);
 return <div className={friendly?"etd-r2209-global-setting":undefined}><label title={item.setting_key}>{friendly?({allow_historical_import:"Importações históricas",max_history_days:"Prazo máximo de histórico (dias)",min_scan_interval_seconds:"Intervalo mínimo de varredura (segundos)"}[item.setting_key]):item.setting_key} (revisão {item.revision})
  {typeof value==='boolean'?<input type="checkbox" checked={value} disabled={disabled} onChange={e=>setValue(e.target.checked)}/>:
  <input type="number" value={value} min={item.setting_key==='min_scan_interval_seconds'?120:1} max={item.setting_key==='min_scan_interval_seconds'?3600:3650}
    disabled={disabled} onChange={e=>setValue(Number(e.target.value))}/>}
 </label><button type="button" disabled={disabled||value===item.setting_value||(typeof value==='number'&&(!Number.isInteger(value)||value<(item.setting_key==='min_scan_interval_seconds'?120:1)||value>(item.setting_key==='min_scan_interval_seconds'?3600:3650)))} onClick={()=>onSave(value)}>Salvar</button></div>;
}
