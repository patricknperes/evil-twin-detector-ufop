import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { DetectionResult, WifiObservation, AuthStatus } from '@etd/contracts';
import { AuthPanel } from '../../../../packages/ui-minimal/src/AuthPanel';
import { AdminPanel } from '../../../../packages/ui-minimal/src/AdminPanel';
import type {AdminMe} from '@etd/contracts';
import {androidAdmin} from './admin';
import { androidIdentity } from './auth';
import { isAndroidNative, mobile, readableError } from './native';
import type { MobileDashboard, MobileSettings, ModelState, NativeDiagnostic, ScanRecord, MobilePerformance } from './native';

type View = 'dashboard' | 'scan' | 'networks' | 'history' | 'performance' | 'model' | 'diagnostics' | 'settings' | 'security' | 'admin';
const VIEWS: { id: View; label: string }[] = [
  {id:'dashboard',label:'Resumo'}, {id:'scan',label:'Varredura'}, {id:'networks',label:'Redes'},
  {id:'history',label:'Histórico'}, {id:'performance',label:'Métricas'}, {id:'model',label:'Modelo'},
  {id:'diagnostics',label:'Diagnósticos'}, {id:'settings',label:'Ajustes'},
  {id:'security',label:'Conta e segurança'},
];
const initial: MobileSettings = { periodic_enabled:false, interval_seconds:300, mask_bssid:true, manual_retention_days:90 };
const fmtDate=(v:string|null|undefined) => v ? new Date(v).toLocaleString('pt-BR'):'—';
function Mask({value, hidden}:{value:string|null;hidden:boolean}) {
  if(!value) return <>indisponível</>;
  return <>{hidden ? `**:**:**:${value.split(':').slice(-3).join(':')}` : value}</>;
}
function StateText({state}:{state:string}){
  const status:Record<string,string>={SEM_ANOMALIA:'Sem anomalia', SUSPEITA:'Suspeita',
    CONTEXTO_INSUFICIENTE:'Contexto insuficiente', ERRO:'Erro'};
  return <>{status[state] || state}</>;
}
function NetworkRow({item, mask}:{item:WifiObservation;mask:boolean}) {
 return <details><summary><strong>{item.ssid || 'SSID oculto'}</strong><small>{item.signal_dbm === null ? 'RSSI indisponível' : `${item.signal_dbm} dBm`}</small></summary>
  <dl><dt>BSSID</dt><dd><Mask value={item.bssid} hidden={mask}/></dd>
  <dt>Frequência</dt><dd>{item.frequency_mhz === null ? 'indisponível' : `${item.frequency_mhz} MHz`}</dd>
  <dt>Canal</dt><dd>{item.channel ?? 'indisponível'}</dd>
  <dt>Segurança</dt><dd>{item.security_protocol || 'não identificada'}</dd>
  <dt>Leitura</dt><dd>{fmtDate(item.captured_at_utc)}{item.is_cached ? ' · possível cache' : ''}</dd>
  <dt>Qualidade</dt><dd>{item.quality_flags.join(', ') || 'sem sinalização adicional'}</dd>
  </dl></details>;
}
function AnalysisRow({item}:{item:DetectionResult}){
 return <article className="list-item"><strong><StateText state={item.status}/></strong>
  <p>{item.explanation}</p><small>{fmtDate(item.analyzed_at_utc)} · {item.model_version || 'sem modelo'}</small>
  {item.anomaly_score !== null && <p>Escore: {item.anomaly_score} · Limiar: {item.threshold}</p>}</article>;
}
export default function App(){
 const [auth,setAuth]=useState<AuthStatus|null>(null);
 const [authError,setAuthError]=useState('');
 const [adminMe,setAdminMe]=useState<AdminMe|null>(null);
 useEffect(()=>{if(auth?.mode!=='AUTHENTICATED'){setAdminMe(null);return;}
   let live=true;void androidAdmin.me().then(v=>{if(live)setAdminMe(v);}).catch(()=>{if(live)setAdminMe(null);});
   return ()=>{live=false;};},[auth?.mode,auth?.account?.id]);
 const authorized=auth?.mode==='AUTHENTICATED'||auth?.mode==='OFFLINE_LIMITED';
 useEffect(()=>{
  if(!isAndroidNative())return;
  let alive=true;
  void androidIdentity.initialize(value=>{if(alive)setAuth(value);})
    .then(value=>{if(alive)setAuth(value);})
    .catch(()=>{if(alive)setAuthError('Não foi possível acessar o armazenamento seguro.');});
  const refresh=()=>{void androidIdentity.status().then(value=>{if(alive){setAuth(value);setAuthError('');}})
    .catch(()=>{if(alive)setAuthError('Não foi possível verificar a sessão segura.');});};
  const interval=window.setInterval(refresh,15000);
  window.addEventListener('online',refresh);window.addEventListener('offline',refresh);
  const onVisible=()=>{if(document.visibilityState==='visible')refresh();};
  document.addEventListener('visibilitychange',onVisible);
  return ()=>{alive=false;window.clearInterval(interval);window.removeEventListener('online',refresh);
    window.removeEventListener('offline',refresh);document.removeEventListener('visibilitychange',onVisible);};
 },[]);
 const [view,setView]=useState<View>('dashboard');
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [dash,setDash]=useState<MobileDashboard|null>(null);
 const [scans,setScans]=useState<ScanRecord[]>([]);
 const [obs,setObs]=useState<WifiObservation[]>([]);
 const [analyses,setAnalyses]=useState<DetectionResult[]>([]);
 const [performance,setPerformance]=useState<MobilePerformance[]>([]);
 const [performanceOffset,setPerformanceOffset]=useState(0);
 const [performanceTotal,setPerformanceTotal]=useState(0);
 const [model,setModel]=useState<ModelState|null>(null);
 const [diagnostics,setDiagnostics]=useState<NativeDiagnostic|null>(null);
 const [settings,setSettings]=useState<MobileSettings>(initial);
 const [scanOffset,setScanOffset]=useState(0), [obsOffset,setObsOffset]=useState(0);
 const [analysisOffset,setAnalysisOffset]=useState(0);
 const [scanTotal,setScanTotal]=useState(0), [obsTotal,setObsTotal]=useState(0);
 const [analysisTotal,setAnalysisTotal]=useState(0);
 const [search,setSearch]=useState('');
 const periodicBusy=useRef(false);
 const foreground=useRef(true);
 const load = useCallback(async () => {
  if(!isAndroidNative() || !authorized) return;
  setLoading(true);setError('');
  try {
   if(view==='dashboard') setDash(await mobile.dashboard());
   if(view==='scan') {const page=await mobile.listScans({offset:scanOffset,limit:15});setScans(page.items);setScanTotal(page.total);}
   if(view==='networks') {const page=await mobile.listObservations({offset:obsOffset,limit:20,query:search.trim()});setObs(page.items);setObsTotal(page.total);}
   if(view==='history'){const page=await mobile.listAnalyses({offset:analysisOffset,limit:20});setAnalyses(page.items);setAnalysisTotal(page.total);}
   if(view==='performance'){const page=await mobile.performance({limit:20,offset:performanceOffset});setPerformance(page.items);setPerformanceTotal(page.total);}
   if(view==='model') setModel(await mobile.modelState());
   if(view==='diagnostics') setDiagnostics(await mobile.diagnostics());
   if(view==='settings') setSettings(await mobile.getSettings());
  } catch(e) {setError(readableError(e));} finally {setLoading(false);}
 },[view,scanOffset,obsOffset,analysisOffset,performanceOffset,search,authorized]);
 useEffect(()=>{void load();},[load]);
 useEffect(()=>{
  if(!isAndroidNative() || !authorized) return;
  mobile.getSettings().then(setSettings).catch(()=>{});
 },[authorized]);
 const doScan=useCallback(async(source:'MANUAL'|'PERIODIC')=>{
  if(busy || periodicBusy.current || !isAndroidNative() || !authorized) return;
  periodicBusy.current=true;setBusy(true);setNotice('');setError('');
  try {
   const result=await mobile.scan({source});
   setNotice(`${result.scan.total_observations} observação(ões) registrada(s). ${result.scan.cached_results?'Dados possivelmente em cache.':''}`);
   if(view==='scan') await load();
  }catch(e){setError(readableError(e));} finally {periodicBusy.current=false;setBusy(false);}
 },[busy,load,view,authorized]);
 useEffect(()=>{
  const handler=()=>{foreground.current=document.visibilityState==='visible';};
  document.addEventListener('visibilitychange',handler);
  return()=>document.removeEventListener('visibilitychange',handler);
 },[]);
 useEffect(()=>{
  if(!settings.periodic_enabled || !isAndroidNative() || !authorized) return;
  const timer=window.setInterval(()=>{if(foreground.current && !periodicBusy.current) void doScan('PERIODIC');},
    Math.max(300,settings.interval_seconds)*1000);
  return()=>window.clearInterval(timer);
 },[settings.periodic_enabled,settings.interval_seconds,doScan,authorized]);
 const saveSettings=async()=>{
  setError('');setNotice('');
  try{setSettings(await mobile.setSettings(settings));setNotice('Preferências salvas no dispositivo.');}
  catch(e){setError(readableError(e));}
 };
 const purgeOld=async()=>{
  const days=settings.manual_retention_days;
  if(!Number.isInteger(days)||days<1||days>3650){setError('Período de retenção inválido.');return;}
  if(!window.confirm(`Excluir as varreduras finalizadas com mais de ${days} dia(s) deste aparelho?`))return;
  setError('');try {const out=await mobile.purgeHistory({confirmed:true,days});
    setNotice(`${out.deleted_scans} varredura(s) antiga(s) excluída(s).`);await load();}
  catch(e){setError(readableError(e));}
 };
 const clear=async()=>{
  if(!window.confirm('Excluir permanentemente todo o histórico de varreduras e análises deste celular?'))return;
  setError('');try {const out=await mobile.clearHistory({confirmed:true});setNotice(`${out.deleted_scans} varredura(s) excluída(s).`);await load();}
  catch(e){setError(readableError(e));}
 };
 if(!isAndroidNative()) return <main><h1>Evil Twin Detector</h1><p>Esta edição depende das APIs nativas do Android. Abra o aplicativo instalado no dispositivo; não há dados demonstrativos na versão web.</p></main>;
 if(!authorized) return <main className="auth-shell"><header><h1>Evil Twin Detector</h1><small>Autenticação · Android</small></header>
  {authError&&<p role="alert">{authError}</p>}
  {!auth?<p>Consultando sessão…</p>:<AuthPanel actions={androidIdentity} state={auth} onStatus={setAuth}/>}</main>;
 return <main>
  <header><h1>Evil Twin Detector</h1><small>Monitoramento local · Android · {auth?.account?.email||'conta verificada'}</small>
    <button type="button" onClick={()=>void androidIdentity.signOut().then(value=>{setAuth(value);setScans([]);setObs([]);setAnalyses([]);setDash(null);setView('dashboard');}).catch(()=>setAuthError('Falha no logout local.'))}>Sair</button>
    {auth?.mode==='OFFLINE_LIMITED'&&<p role="status">Modo offline limitado. Sem acesso a serviços administrativos.</p>}</header>
  <nav aria-label="Telas" className="tabs">{[...VIEWS,...(adminMe?.role==='MASTER_ADMIN'?[{id:'admin' as View,label:'Administração'}]:[])].map(v=><button key={v.id} type="button" aria-current={view===v.id?'page':undefined} onClick={()=>{setError('');setNotice('');setView(v.id);}}>{v.label}</button>)}</nav>
  <div role="status" aria-live="polite">{notice && <p className="status">{notice}</p>}{error && <p className="error">{error}</p>}</div>
  <section aria-busy={loading}>{loading && <p>Consultando dados locais…</p>}
  {view==='dashboard'&&<><h2>Resumo</h2>{dash&&<div className="metrics"><div>Varreduras<strong>{dash.scan_count}</strong></div><div>Redes observadas<strong>{dash.observation_count}</strong></div><div>Suspeitas<strong>{dash.suspicion_count}</strong></div><div>Inconclusivas<strong>{dash.inconclusive_count}</strong></div></div>}
    <p>Última varredura: {fmtDate(dash?.last_scan_at_utc)}</p><button onClick={()=>setView('scan')}>Abrir varredura</button></>}
  {view==='scan'&&<><h2>Varredura</h2><p>O Android pode limitar ou retornar resultados recentes de varreduras; não há garantia de coleta contínua.</p>
    <button disabled={busy} onClick={()=>void doScan('MANUAL')}>{busy?'Coletando…':'Iniciar varredura'}</button>
    <button disabled={busy} onClick={()=>void mobile.requestWifiPermissions().then(()=>{setNotice('Permissões verificadas.');}).catch(e=>setError(readableError(e)))}>Verificar permissões</button>
    <h3>Varreduras anteriores</h3>{scans.length===0?<p>Sem varreduras registradas.</p>:scans.map(s=><article key={s.scan_id} className="list-item"><strong>{fmtDate(s.requested_at_utc)}</strong><p>{s.total_observations} observações · {s.source} · {s.status}</p>{s.cached_results&&<p>Resultados possivelmente em cache</p>}{s.error_code&&<p>{s.error_code}</p>}</article>)}
    <Pagination offset={scanOffset} total={scanTotal} step={15} setOffset={setScanOffset}/></>}
  {view==='networks'&&<><h2>Redes observadas</h2><label>Filtrar por SSID ou BSSID<input value={search} onChange={e=>{setSearch(e.target.value);setObsOffset(0)}}/></label>
    {obs.length===0?<p>Nenhuma observação encontrada.</p>:obs.map(o=><NetworkRow key={o.observation_id} item={o} mask={settings.mask_bssid}/>)}<Pagination offset={obsOffset} total={obsTotal} step={20} setOffset={setObsOffset}/></>}
  {view==='history'&&<><h2>Histórico das análises</h2>{analyses.length===0?<p>Sem análises registradas.</p>:analyses.map(a=><AnalysisRow key={a.analysis_id} item={a}/>)}<Pagination offset={analysisOffset} total={analysisTotal} step={20} setOffset={setAnalysisOffset}/></>}
  {view==='performance'&&<><h2>Métricas locais</h2><p>Medidas do processo Android, sem depender do computador. CPU representa o consumo do processo durante o intervalo; PSS não é RSS.</p>
    {performance.length===0?<p>Sem varreduras com medições persistidas.</p>:performance.map(m=><article key={m.scan_id} className="list-item">
      <strong>{fmtDate(m.requested_at_utc)}</strong><p>{m.observation_count} APs</p>
      <p>Varredura: {m.scan_duration_ms?.toFixed(1)??'não medido'} ms · Normalização: {m.normalization_ms?.toFixed(1)??'não medido'} ms</p>
      <p>Pipeline de análise: {m.analysis_pipeline_ms?.toFixed(1)??'não medido'} ms · Banco: {m.persistence_ms?.toFixed(1)??'não medido'} ms</p>
      <p>Total: {m.end_to_end_ms?.toFixed(1)??'não medido'} ms · CPU: {m.process_cpu_delta_ms?.toFixed(1)??'não medido'} ms · PSS: {m.memory_pss_bytes===null?'não medido':(m.memory_pss_bytes/1048576).toFixed(1)+' MB'}</p>
    </article>)}
    <Pagination offset={performanceOffset} total={performanceTotal} step={20} setOffset={setPerformanceOffset}/>
    <p>Não há notificações de ataque no Android: um escore somente poderá gerar alerta quando houver referência aprovada e validação científica.</p>
  </>}
  {view==='model'&&<><h2>Modelo local</h2>{model&&<dl><dt>Estado</dt><dd>{model.status}</dd><dt>Motivo</dt><dd>{model.reason}</dd><dt>Identificador</dt><dd>{model.model_id||'indisponível'}</dd><dt>Versão</dt><dd>{model.model_version||'indisponível'}</dd><dt>Schema</dt><dd>{model.feature_schema_version||'indisponível'}</dd></dl>}
    <p>Sem artefatos aprovados e teste de paridade com o desktop, o aplicativo não produz scores de ML.</p></>}
  {view==='diagnostics'&&<><h2>Diagnósticos</h2>{diagnostics&&<dl><dt>Android API</dt><dd>{diagnostics.sdk}</dd><dt>Wi-Fi ativado</dt><dd>{diagnostics.wifi_enabled?'Sim':'Não'}</dd><dt>Localização ativada</dt><dd>{diagnostics.location_enabled?'Sim':'Não'}</dd><dt>Localização precisa autorizada</dt><dd>{diagnostics.fine_location_granted?'Sim':'Não'}</dd><dt>Wi-Fi próximo autorizado</dt><dd>{diagnostics.nearby_wifi_granted?'Sim':'Não'}</dd><dt>Banco local</dt><dd>{diagnostics.native_database}</dd><dt>Inferência</dt><dd>{diagnostics.inference_status} — {diagnostics.model_reason}</dd><dt>Última varredura</dt><dd>{fmtDate(diagnostics.last_scan_at_utc)}</dd></dl>}
    <button onClick={()=>void load()}>Atualizar diagnósticos</button></>}
  {view==='security'&&<AdminPanel actions={androidAdmin} view='security' onMe={setAdminMe}/>}
  {view==='admin'&&adminMe?.role==='MASTER_ADMIN'&&<AdminPanel actions={androidAdmin} view='admin' onMe={setAdminMe}/>}
  {view==='settings'&&<><h2>Configurações locais</h2><label><input type="checkbox" checked={settings.periodic_enabled} onChange={e=>setSettings(s=>({...s,periodic_enabled:e.target.checked}))}/> Varredura periódica enquanto o aplicativo estiver visível</label>
    <label>Intervalo mínimo (segundos)<input type="number" min={300} max={3600} step={60} value={settings.interval_seconds} onChange={e=>setSettings(s=>({...s,interval_seconds:Number(e.target.value)}))}/></label>
    <label><input type="checkbox" checked={settings.mask_bssid} onChange={e=>setSettings(s=>({...s,mask_bssid:e.target.checked}))}/> Ocultar parte do BSSID na tela</label>
    <p>A varredura periódica não funciona com a aplicação fechada nem ignora as restrições do Android.</p>
    <label>Retenção manual (dias)<input type="number" min={1} max={3650} step={1}
      value={settings.manual_retention_days} onChange={e=>setSettings(s=>({...s,manual_retention_days:Number(e.target.value)}))}/></label>
    <button onClick={()=>void saveSettings()}>Salvar preferências</button><h3>Privacidade</h3>
    <p>As observações ficam apenas no SQLite deste aparelho. Exclusões exigem confirmação e não são reversíveis.</p>
    <button className="danger" disabled={busy} onClick={()=>void purgeOld()}>Excluir varreduras antigas</button>
    <button className="danger" disabled={busy} onClick={()=>void clear()}>Excluir todo o histórico local</button></>}
  </section><footer><button onClick={()=>void load()} disabled={loading||busy}>Atualizar tela</button></footer>
 </main>;
}
function Pagination({offset,total,step,setOffset}:{offset:number;total:number;step:number;setOffset:(v:number)=>void}){
 if(total<=step) return null;
 return <div className="pagination"><button disabled={offset===0} onClick={()=>setOffset(Math.max(0,offset-step))}>Anterior</button><span>{offset+1}–{Math.min(offset+step,total)} de {total}</span><button disabled={offset+step>=total} onClick={()=>setOffset(offset+step)}>Próxima</button></div>;
}
