import { CandidatePageSession } from './modules/model/CandidatePageSession';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DesktopPreferences } from '../../electron/preload';
import type { AuthStatus, AdminMe, AuthActions } from '@etd/contracts';
import { AuthenticationPage } from './modules/authentication/AuthenticationPage';
import { SecurityPage, AdministrationPage } from './modules/security/SecurityPage';
import { AuthTemplate } from './ui/templates/AuthTemplate/AuthTemplate';
import { AuthSplash } from './ui/templates/AuthTemplate/AuthSplash';
import { Alert, OperationNotice } from './ui/design-system/feedback';
import { DashboardPage } from './modules/dashboard/DashboardPage';
import { DiagnosticsPage } from './modules/diagnostics/DiagnosticsPage';
import { HistoryPage } from './modules/history/HistoryPage';
import { HistoricalImportsPage } from './modules/historicalImports/HistoricalImportsPage';
import { ModelPage } from './modules/model/ModelPage';
import { NetworkPage } from './modules/networks/NetworkPage';
import { ScanPage } from './modules/scans/ScanPage';
import { SettingsPage } from './modules/settings/SettingsPage';
import { ObservabilityPage } from './modules/observability/ObservabilityPage';
import { ScientificCollectionPage } from './modules/scientificCollection/ScientificCollectionPage';
import { LaboratoryShell } from './modules/laboratory/LaboratoryShell';
import { isLabStage } from './modules/laboratory/flow';
import { errorMessage } from './ui/common';

import { initialNavigation, visit, openContext, returnContext, validContext } from './app/contextNavigation';
import type { WorkspaceDetail } from './ui/design-system/workspace';
import { accessFor, visibleRoutes, type Route } from './app/routes';
import { DefaultTemplate } from './ui/templates/DefaultTemplate/DefaultTemplate';

export function App() {
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [authError, setAuthError] = useState('');
  const authGeneration = useRef(0);
  const statusPending = useRef<Promise<void> | null>(null);
  const actionPending = useRef(false);
  const [signingOut, setSigningOut] = useState(false);
  const acceptStatus = useCallback((value: AuthStatus) => {
    authGeneration.current++;
    setAuth(value); setAuthError('');
  }, []);
  const runAuthAction = useCallback(async <T,>(operation: () => Promise<T>): Promise<T> => {
    if (actionPending.current) throw new Error('AUTH_OPERATION_PENDING');
    actionPending.current = true;
    authGeneration.current++; // Ignore a status result started before this action.
    try {
      await statusPending.current;
      return await operation();
    } finally { actionPending.current = false; }
  }, []);
  const actions = useMemo<AuthActions>(() => ({
    status: () => runAuthAction(() => window.etd.auth.status()),
    signIn: input => runAuthAction(() => window.etd.auth.signIn(input)),
    signUp: input => runAuthAction(() => window.etd.auth.signUp(input)),
    resetPassword: input => runAuthAction(() => window.etd.auth.resetPassword(input)),
    changePassword: input => runAuthAction(() => window.etd.auth.changePassword(input)),
    google: () => runAuthAction(() => window.etd.auth.google()),
    signOut: () => runAuthAction(() => window.etd.auth.signOut()),
  }), [runAuthAction]);
  useEffect(() => {
    let live = true;
    const refresh = () => {
      if (!live || actionPending.current || statusPending.current) return;
      if (!window.etd?.auth) { if (live) setAuthError('A ponte segura do desktop não está disponível.'); return; }
      const generation = authGeneration.current;
      // Invoke immediately (including on first mount), but handle synchronous bridge failures.
      const load = async () => {
        try {
          const value = await window.etd.auth.status();
          if (live && generation === authGeneration.current) { setAuth(value); setAuthError(''); }
        } catch {
          if (live && generation === authGeneration.current) setAuthError('Falha ao consultar sessão.');
        }
      };
      const pending = load(); statusPending.current = pending;
      void pending.finally(() => { if (statusPending.current === pending) statusPending.current = null; });
    };
    if (statusPending.current) void statusPending.current.then(refresh); else refresh();
    const timer=window.setInterval(refresh,15000);
    const onFocus=()=>refresh();window.addEventListener('focus',onFocus);
    window.addEventListener('online',onFocus);window.addEventListener('offline',onFocus);
    const onVisibility=()=>{if(document.visibilityState==='visible')refresh();};
    document.addEventListener('visibilitychange',onVisibility);
    return ()=>{live=false;window.clearInterval(timer);window.removeEventListener('focus',onFocus);
      window.removeEventListener('online',onFocus);window.removeEventListener('offline',onFocus);
      document.removeEventListener('visibilitychange',onVisibility);};
  },[]);
  async function signOut() {
    if (actionPending.current) return;
    setSigningOut(true);
    try { acceptStatus(await actions.signOut()); }
    catch { setAuthError('Falha ao encerrar sessão.'); }
    finally { setSigningOut(false); }
  }
  if (!auth) return <AuthSplash error={authError}/>;
  if (signingOut) return <AuthSplash message="Encerrando sessão…"/>;
  if (!['AUTHENTICATED','OFFLINE_LIMITED'].includes(auth.mode)) return <AuthTemplate>
    <OperationNotice message={authError} tone="danger"/>
    <AuthenticationPage actions={actions} state={auth} onStatus={acceptStatus}/>
  </AuthTemplate>;
  // Remount account-scoped state on identity or online/offline authorization changes.
  return <AuthenticatedApp key={`${auth.account?.id ?? 'unknown'}:${auth.mode}`} auth={auth} authError={authError} onSignOut={()=>void signOut()}/>;
}

function AuthenticatedApp({auth,authError,onSignOut}: {auth:AuthStatus;authError:string;onSignOut:()=>void}) {
  const [adminMe,setAdminMe]=useState<AdminMe|null>(null);
  useEffect(()=>{
    if(auth.mode!=='AUTHENTICATED'){setAdminMe(null);return;}
    let active=true;
    let pending=false;
    const refresh=async()=>{if(pending)return;pending=true;try{const state=await window.etd.admin.me();if(active)setAdminMe(state);}catch{if(active)setAdminMe(null);}finally{pending=false;}};
    void refresh();
    const timer=window.setInterval(refresh,15000);
    window.addEventListener('focus',refresh);
    return ()=>{active=false;window.clearInterval(timer);window.removeEventListener('focus',refresh);};
  },[auth.mode,auth.account?.id]);
  const [navigation,setNavigation]=useState(initialNavigation);
  const {frame,trail}=navigation;const route=frame.route;
  const detailRef=useRef<WorkspaceDetail|null>(null);
  const recordDetail=useCallback((detail:WorkspaceDetail|null)=>{detailRef.current=detail;},[]);
  const [preferences, setPreferences] = useState<DesktopPreferences>({
    refresh_seconds: 10, mask_bssid: true, manual_retention_days: 90,
  });
  const [serviceState, setServiceState] = useState<'checking' | 'online' | 'offline'>('checking');
  const [serviceError, setServiceError] = useState<string | null>(null);
  // The privileged local backend only exists after identity verification.
  // Never invoke its IPC channels from the login/configuration screen.
  const localSessionAllowed = auth?.mode === 'AUTHENTICATED' || auth?.mode === 'OFFLINE_LIMITED';

  useEffect(() => {
    if (!localSessionAllowed || !window.etd) return;
    let live = true;
    void window.etd.getPreferences().then(value => { if (live) setPreferences(value); }).catch(() => undefined);
    return () => { live = false; };
  }, [localSessionAllowed, auth?.account?.id]);
  useEffect(() => {
    if (!localSessionAllowed) {
      setServiceState('checking');
      setServiceError(null);
      return;
    }
    if (!window.etd) { setServiceState('offline'); setServiceError('A ponte segura do desktop não está disponível.'); return; }
    let live = true;
    const load = () => {
      void window.etd.runtimeStatus().then(() => {
        if (live) { setServiceState('online'); setServiceError(null); }
      }).catch(error => {
        if (live) { setServiceState('offline'); setServiceError(errorMessage(error)); }
      });
    };
    load();
    const timer = window.setInterval(load, Math.max(5, preferences.refresh_seconds) * 1000);
    return () => { live = false; window.clearInterval(timer); };
  }, [localSessionAllowed, auth?.account?.id, preferences.refresh_seconds]);
  function navigate(target: Route) {
    if (!items.some(item=>item.id===target)||detailRef.current?.blocked) return;
    setNavigation(old=>visit(old,target));
  }
  function openDetail(target:'networks'|'scan',id:string){
    if(!items.some(item=>item.id===target)||detailRef.current?.blocked)return;
    const detail=detailRef.current?.route===route?detailRef.current:undefined;
    const origin={detailLabel:detail?.label,scroll:document.scrollingElement?.scrollTop??0};
    setNavigation(old=>openContext(old,target,id,origin));
  }
  function openNetwork(id:string){openDetail('networks',id);}
  function openScan(id:string){openDetail('scan',id);}
  function backTo(index:number){if(detailRef.current?.blocked)return;setNavigation(old=>validContext(returnContext(old,index),items.map(item=>item.id)));}
  function closeExternal(){
    if((frame.networkId||frame.scanId)&&trail.length)backTo(trail.length-1);
    else if(frame.networkId||frame.scanId)setNavigation(old=>({...old,frame:{...old.frame,networkId:null,scanId:null,detailLabel:undefined}}));
  }
  const refresh = preferences.refresh_seconds;
  const {admin:adminRole,privileged}=accessFor(auth.mode,adminMe);
  const academic = window.etd.academicEvaluation === true;
  const items=visibleRoutes(auth.mode,adminMe).filter(item => !academic || !['datasets','training','evaluation','imports'].includes(item.id))
    .map(item => academic && item.id === 'science' ? {...item,label:'APs autorizados'} : item);
  useEffect(()=>{setNavigation(old=>validContext(old,items.map(item=>item.id)));},[route,auth.mode,adminMe]);
  const activeRoute = items.some(item => item.id === route) ? route : 'dashboard';
  const routeLabel=(target:Route)=>target==='dashboard'?'Visão geral':target==='networks'?'Redes Wi-Fi':items.find(item=>item.id===target)?.label??'Aplicação desktop';
  const breadcrumbs=trail.flatMap((entry,index)=>items.some(item=>item.id===entry.route)?[...(!entry.scanId&&!entry.networkId?[{label:routeLabel(entry.route),onSelect:entry.detailLabel?()=>navigate(entry.route):()=>backTo(index)}]:[]),...(entry.detailLabel||entry.scanId||entry.networkId?[{label:entry.detailLabel??(entry.scanId?'Detalhes da varredura':'Detalhes da rede'),onSelect:()=>backTo(index)}]:[])]:[]);
  return <CandidatePageSession key={String(privileged)}><DefaultTemplate administrative={privileged} accountIsAdmin={adminRole} items={items} route={activeRoute} onNavigate={navigate} auth={auth}
    serviceState={serviceState} serviceError={serviceError} authError={authError} refreshSeconds={refresh} onOpenNetwork={openNetwork}
    onSignOut={onSignOut} frameKey={frame.key} restoreScroll={frame.scroll} breadcrumbPrefix={breadcrumbs} onDetailChange={recordDetail} sidebarRoute={items.some(item=>item.id===trail[0]?.route)?trail[0].route:activeRoute}>
      {academic && <Alert tone="warning">Inferência experimental: modelo sem aprovação científica. Os resultados não confirmam ataques. Treinamento e publicação indisponíveis nesta instalação.</Alert>}
      {activeRoute === 'dashboard' && <DashboardPage key={`${auth.account?.id}:${privileged}:${frame.key}`} refreshSeconds={refresh} openScanDetails={openScan} openScan={() => navigate('scan')} openHistory={() => navigate('history')} openModel={privileged ? () => navigate('model') : undefined} administrative={privileged}/>}
      {activeRoute === 'scan' && <ScanPage key={`${auth.account?.id}:${privileged}:${frame.key}`} administrative={privileged} refreshSeconds={refresh} initialScanId={frame.scanId} onClearSelection={closeExternal} onOpenNetwork={openNetwork}/>}
      {activeRoute === 'networks' && <NetworkPage key={`${auth.account?.id}:${privileged}:${frame.key}`} administrative={privileged} refreshSeconds={refresh} maskBssid={preferences.mask_bssid} selectedId={frame.networkId} onClearSelection={closeExternal} onOpenObservation={openNetwork}/>}
      {activeRoute === 'history' && <HistoryPage key={`${privileged}:${frame.key}`} administrative={privileged} refreshSeconds={refresh} openNetwork={openNetwork} openScan={openScan}/>}
      {activeRoute === 'observability' && <ObservabilityPage key={`${privileged}:${frame.key}`} administrative={privileged} refreshSeconds={refresh} onOpenNetwork={openNetwork} view="alerts"/>}
      {activeRoute === 'metrics' && privileged && <ObservabilityPage key="metrics" administrative refreshSeconds={refresh} view="metrics"/>}
      {!academic && privileged && isLabStage(activeRoute) && <LaboratoryShell route={activeRoute} onNavigate={navigate} refreshSeconds={refresh} maskBssid={preferences.mask_bssid}/>}
      {academic && privileged && activeRoute === 'science' && <ScientificCollectionPage key={auth.account?.id} refreshSeconds={refresh} authorizationOnly/>}
      {academic && privileged && activeRoute === 'model' && <ModelPage key={`${auth.account?.id}:${privileged}`} administrative={privileged} refreshSeconds={refresh} maskBssid={preferences.mask_bssid}/>}
      {activeRoute === 'diagnostics' && <DiagnosticsPage refreshSeconds={refresh}/>}
      {activeRoute === 'settings' && <SettingsPage key={String(privileged)} administrative={privileged} refreshSeconds={refresh} onPreferencesSaved={setPreferences}/>}
      {activeRoute === 'security' && <SecurityPage actions={window.etd.admin} onMe={setAdminMe} accountName={auth.account?.display_name??auth.account?.email}/>}
      {activeRoute === 'imports' && adminRole && adminMe?.aal==='aal2' && <HistoricalImportsPage key={frame.key}/>}
      {activeRoute === 'admin' && adminRole && <AdministrationPage actions={window.etd.admin} onMe={setAdminMe} onOpenSecurity={()=>navigate("security")}/>}
  </DefaultTemplate></CandidatePageSession>;
}
