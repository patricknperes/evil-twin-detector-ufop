import { WorkspaceContext, workspaceDetailPath, type WorkspaceDetail } from '../../design-system/workspace';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { X, LayoutDashboard, Radar, Wifi, MoreHorizontal } from 'lucide-react';
import { Sidebar, type SidebarProps } from '../../layoutComponents/Sidebar/Sidebar';
import { Topbar, type ServiceState } from '../../layoutComponents/Topbar/Topbar';
import { Breadcrumb, AppFooter, BottomNavigation } from '../../design-system/navigation';
import { Button } from '../../design-system/actions';
import { Alert, ToastProvider, useToast } from '../../design-system/feedback';
import { AlertCoordinator } from '../../../modules/observability/alerts/AlertCoordinator';
const STORAGE_KEY = 'etd.appearance.sidebarCollapsed';
const NARROW_QUERY = '(max-width: 800px)';
function initialCollapsed() { try { return localStorage.getItem(STORAGE_KEY) === 'true'; } catch { return false; } }
function narrowWindow() { return typeof window.matchMedia==='function' && window.matchMedia(NARROW_QUERY).matches; }
function useNarrowWindow(){
  const [narrow,setNarrow]=useState(narrowWindow);
  useEffect(()=>{if(typeof window.matchMedia!=='function')return;const media=window.matchMedia(NARROW_QUERY);const update=()=>setNarrow(media.matches);update();media.addEventListener('change',update);return()=>media.removeEventListener('change',update);},[]);
  return narrow;
}
function ServiceFailureNotice({offline}:{offline:boolean}) {
  const {notify,clearScope}=useToast();
  useEffect(()=>{
    if(!offline)return;
    notify({title:'Serviço local indisponível',description:'Consulte o aviso na página para mais informações.',tone:'danger',scope:'local-service'});
    return ()=>clearScope('local-service');
  },[offline,notify,clearScope]);
  return null;
}
export type DefaultTemplateProps = Omit<SidebarProps, 'collapsed' | 'onToggle'> & {
  children: ReactNode; administrative?: boolean; accountIsAdmin?:boolean; serviceState: ServiceState; serviceError: string | null; authError?: string; refreshSeconds?: number; onOpenNetwork?: (id:string)=>void; frameKey?:number;restoreScroll?:number;breadcrumbPrefix?:readonly {label:string;onSelect?:()=>void}[];onDetailChange?:(detail:WorkspaceDetail|null)=>void;sidebarRoute?:SidebarProps["route"];
};
export function DefaultTemplate({ children, administrative = false, accountIsAdmin = administrative, serviceState, serviceError, authError, refreshSeconds = 10, onOpenNetwork, frameKey=0,restoreScroll,breadcrumbPrefix=[],onDetailChange,sidebarRoute,...navigation }: DefaultTemplateProps) {
  const [collapsed,setCollapsed]=useState(initialCollapsed);
  const [detail,setDetail]=useState<WorkspaceDetail|null>(null);
  const memory=useRef(new Map<string,unknown>());
  const currentDetail=detail?.route===navigation.route?detail:null;
  const detailPath=workspaceDetailPath(currentDetail);
  const detailBlocked=detailPath.some(item=>item.blocked);
  useLayoutEffect(()=>{onDetailChange?.(currentDetail);},[currentDetail,onDetailChange]);
  const narrow=useNarrowWindow();const [menuOpen,setMenuOpen]=useState(false);
  const main=useRef<HTMLElement>(null);const drawer=useRef<HTMLDialogElement>(null);const closeButton=useRef<HTMLButtonElement>(null);
  const opener=useRef<HTMLElement|null>(null);const focusContent=useRef(false);const previousRoute=useRef(`${navigation.route}:${frameKey}`);
  function focusMain(){main.current?.focus({preventScroll:true});document.scrollingElement?.scrollTo?.({top:0,left:0});}
  // Keep the wide preference independent of temporary narrow-window drawer state.
  useEffect(()=>{if(!narrow)setMenuOpen(false);},[narrow]);
  useLayoutEffect(()=>{
    const el=drawer.current;if(!el)return;
    if(narrow&&menuOpen){if(!el.open){el.showModal();closeButton.current?.focus();}}
    else if(el.open){el.close();if(focusContent.current)focusMain();else if(opener.current?.isConnected)opener.current.focus();else focusMain();focusContent.current=false;opener.current=null;}
  },[narrow,menuOpen]);
  useLayoutEffect(()=>{const key=`${navigation.route}:${frameKey}`;if(previousRoute.current===key)return;previousRoute.current=key;focusMain();
    if(!restoreScroll)return;
    let timer:number|undefined,stopped=false;const start=Date.now();
    const cancel=()=>{stopped=true;if(timer!==undefined)window.clearTimeout(timer);};
    const restore=()=>{if(stopped)return;const el=document.scrollingElement;if(!el)return;el.scrollTo?.({top:restoreScroll,left:0});if(el.scrollTop+2<restoreScroll&&Date.now()-start<2500)timer=window.setTimeout(restore,80);};
    timer=window.setTimeout(restore,0);window.addEventListener('wheel',cancel,{once:true});window.addEventListener('pointerdown',cancel,{once:true});window.addEventListener('keydown',cancel,{once:true});
    return()=>{cancel();window.removeEventListener('wheel',cancel);window.removeEventListener('pointerdown',cancel);window.removeEventListener('keydown',cancel);};
  },[navigation.route,frameKey,restoreScroll]);
  // Keep the floating action inside the 64px bottom band when the footer is visible.
  useEffect(()=>{
    const el=main.current;if(!el)return;const footer=el.closest('.etd-shell-main')?.querySelector<HTMLElement>('.etd-app-footer');
    if(!footer)return;
    const position=()=>{const floor=narrow?109:50;const bottom=Math.max(floor,window.innerHeight-footer.getBoundingClientRect().top+10);el.style.setProperty('--etd-fab-bottom',`${bottom}px`);};
    position();const observer=typeof ResizeObserver==='undefined'?undefined:new ResizeObserver(position);observer?.observe(el);observer?.observe(footer);if(el.parentElement)observer?.observe(el.parentElement);window.addEventListener('scroll',position,{passive:true});window.addEventListener('resize',position);return()=>{observer?.disconnect();window.removeEventListener('scroll',position);window.removeEventListener('resize',position);};
  },[narrow,navigation.route,frameKey]);
  function toggle(){const next=!collapsed;setCollapsed(next);try{localStorage.setItem(STORAGE_KEY,String(next));}catch{/* Appearance is nonessential. */}}
  function openMenu(){opener.current=document.activeElement instanceof HTMLElement?document.activeElement:null;focusContent.current=false;setMenuOpen(true);}
  function closeMenu(){setMenuOpen(false);}
  function selectRoute(route:SidebarProps['route']){if(narrow){focusContent.current=true;closeMenu();}if(route===navigation.route&&currentDetail&&!breadcrumbPrefix.length){currentDetail.back();return;}navigation.onNavigate(route);}
  const page=navigation.route==='dashboard'?'Visão geral':navigation.route==='networks'?'Redes Wi-Fi':navigation.items.find(item=>item.id===navigation.route)?.label??'Aplicação desktop';
  const sidebar=<Sidebar {...navigation} route={sidebarRoute??navigation.route} collapsed={collapsed} onToggle={toggle} onNavigate={selectRoute}/>;
  return <ToastProvider><AlertCoordinator key={navigation.auth.account?.id ?? navigation.auth.mode}>
    <ServiceFailureNotice offline={serviceState==='offline'}/>
    <a className="etd-app-skip" href="#main-content" onClick={event=>{event.preventDefault();focusMain();}}>Ir para o conteúdo principal</a>
    <div className={`etd-app-shell etd-shell ${narrow?'etd-app-shell-narrow':''}`}>
      <Topbar administrative={administrative} accountIsAdmin={accountIsAdmin} page={page} serviceState={serviceState} offlineLimited={navigation.auth.mode==='OFFLINE_LIMITED'} onOpenMenu={narrow?openMenu:undefined} menuOpen={menuOpen&&narrow} onToggleSidebar={narrow?undefined:toggle} sidebarCollapsed={collapsed} refreshSeconds={refreshSeconds} onOpenNetwork={navigation.items.some(item=>item.id==='networks')?onOpenNetwork:undefined} onOpenReports={navigation.items.some(item=>item.id==='observability')?()=>selectRoute('observability'):undefined} auth={navigation.auth} onSignOut={navigation.onSignOut} onAccount={navigation.items.some(item=>item.id==='security')?()=>selectRoute('security'):undefined}/>
      {!narrow&&<div className="etd-app-sidebar-slot">{sidebar}</div>}
      <div className="etd-shell-main"><Breadcrumb items={[...breadcrumbPrefix.map(item=>currentDetail?.blocked?{label:item.label}:item),...(["science","datasets","training","evaluation","model"].includes(navigation.route)&&navigation.items.some(item=>item.id==="datasets")?[{label:"Laboratório científico",onSelect:currentDetail?.blocked?undefined:()=>selectRoute("science")}]:[]),...(currentDetail?[...(!breadcrumbPrefix.length?[{label:page,onSelect:detailBlocked?undefined:detailPath[0].back}]:[]),...detailPath.map((item,i)=>({label:item.label,onSelect:!detailBlocked&&i<detailPath.length-1?detailPath[i+1].back:undefined}))]:[{label:page}])]} onHome={navigation.items.some(item=>item.id==='dashboard')?()=>selectRoute('dashboard'):undefined}/><div className="etd-shell-body">
      <main className="etd-app-main" ref={main} id="main-content" tabIndex={-1} aria-label={page}>
        {authError&&<Alert tone="danger">{authError}</Alert>}
        {(serviceError||serviceState==='offline')&&<Alert tone="danger">{serviceError||'Serviço local indisponível. Tente novamente.'}</Alert>}
        <WorkspaceContext.Provider value={{route:navigation.route,setDetail,memory:memory.current,frameKey,currentDetail}}>{children}</WorkspaceContext.Provider>
      </main>
      </div><AppFooter/></div>
      {narrow&&!menuOpen&&<BottomNavigation active={sidebarRoute??navigation.route} items={[...([{id:'dashboard',label:'Início',icon:LayoutDashboard},{id:'scan',label:'Varreduras',icon:Radar},{id:'networks',label:'Redes',icon:Wifi}] as const).filter(item=>navigation.items.some(route=>route.id===item.id)),{id:'more',label:'Mais',icon:MoreHorizontal}]} onSelect={id=>{if(id==='more')openMenu();else {const target=navigation.items.find(item=>item.id===id);if(target)selectRoute(target.id);}}}/>}
    </div>
    <dialog className="etd-app-drawer" id="mobile-navigation" aria-labelledby="mobile-navigation-title" ref={drawer}
      onCancel={event=>{event.preventDefault();closeMenu();}} onClose={()=>{if(!drawer.current?.open)setMenuOpen(false);}} onClick={event=>{if(event.target===event.currentTarget)closeMenu();}}>
      {narrow&&<div className="etd-app-drawer-inner"><header><h2 id="mobile-navigation-title">Menu principal</h2><Button ref={closeButton} variant="icon" aria-label="Fechar menu principal" onClick={closeMenu}><X size={20} aria-hidden="true"/></Button></header>
        <Sidebar {...navigation} route={sidebarRoute??navigation.route} drawer collapsed={false} onToggle={closeMenu} onNavigate={selectRoute} onSignOut={()=>{closeMenu();navigation.onSignOut();}}/>
      </div>}
    </dialog>
  </AlertCoordinator></ToastProvider>;
}
