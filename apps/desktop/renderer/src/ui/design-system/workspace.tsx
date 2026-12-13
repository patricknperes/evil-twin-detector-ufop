import { ProdFeaturedCard, type FeaturedCardProps } from './ProdFeaturedCard';
import { createContext, useContext, useId, useMemo, useLayoutEffect, useEffect, useRef, useState, type ReactNode, type Dispatch, type SetStateAction } from 'react';
import { BackIconButton, Button } from './actions';
import { AnchoredDisclosure } from './overlays';
import { ChevronDown, ChevronUp, Check, Cpu, ShieldCheck, FlaskConical, Microscope } from 'lucide-react';
import { MonitoringHeader } from './monitoring';

export type WorkspaceDetail = { route: string; token: string; label: string; back: () => void; blocked: boolean; parent?: WorkspaceDetail|null };
export const WorkspaceContext = createContext<{route:string;setDetail:Dispatch<SetStateAction<WorkspaceDetail|null>>;memory?:Map<string,unknown>;frameKey?:number;currentDetail?:WorkspaceDetail|null}|null>(null);
export const useCurrentWorkspaceDetail=()=>useContext(WorkspaceContext)?.currentDetail??null;
const MemoryScope=createContext('list');
const ParentDetailContext=createContext<WorkspaceDetail|null>(null);
export function workspaceDetailPath(detail:WorkspaceDetail|null):WorkspaceDetail[]{return detail?[...workspaceDetailPath(detail.parent??null),detail]:[];}
function updateAncestor(current:WorkspaceDetail|null,entry:WorkspaceDetail):WorkspaceDetail{if(!current||current.token===entry.token)return entry;const chain=workspaceDetailPath(current);if(chain.some(item=>item.token===entry.token))return {...current,parent:updateAncestor(current.parent??null,entry)};return entry;}
export const useWorkspaceEnabled = () => useContext(WorkspaceContext)!==null;
const WorkspaceVisibilityContext=createContext(true);
export const useWorkspaceVisible=()=>useContext(WorkspaceVisibilityContext);
/** Applied list preferences, scoped to this authenticated shell; never persisted to disk. */
export function useRememberedState<T>(key:string|undefined,initial:T,scopeMode:"route"|"entry"|"session"="entry"):[T,Dispatch<SetStateAction<T>>]{
  const context=useContext(WorkspaceContext);
  const scope=useContext(MemoryScope);
  const memory=context?.memory;const fullKey=key&&context?scopeMode==='session'?`session:${key}`:scopeMode==='entry'?`entry:${context.frameKey??0}:${context.route}:${scope}:${key}`:`${context.route}:${scope}:${key}`:undefined;
  const [value,setValue]=useState<T>(()=>fullKey&&memory?.has(fullKey)?memory.get(fullKey) as T:initial);
  useLayoutEffect(()=>{if(fullKey&&memory)memory.set(fullKey,value);},[fullKey,memory,value]);
  return [value,setValue];
}

/** Dedicated detail within the current authorized route. The parent owns list state and requests.
 * The list stays mounted to retain filters, table preferences and operational controls. Embedded
 * callers without an application shell keep their original presentation.
 */
export function DetailWorkspace({list,detail,legacyDetail,label,onBack,busy=false,ownHeader=false,detailKey}:{list:ReactNode;detail:ReactNode;legacyDetail?:ReactNode;label:string;onBack:()=>void;busy?:boolean;ownHeader?:boolean;detailKey?:string}) {
  const context=useContext(WorkspaceContext);
  const visible=useWorkspaceVisible();
  const open=detail!==null && detail!==false && detail!==undefined;
  const enabled=!!context;
  const token=useId();
  const detailRef=useRef<HTMLDivElement>(null);
  const listRef=useRef<HTMLDivElement>(null);
  const lastFocus=useRef<HTMLElement|null>(null);
  const lastScroll=useRef(0);
  const wasOpen=useRef(false);
  const backRef=useRef(onBack);backRef.current=onBack;
  const blockedRef=useRef(busy);blockedRef.current=busy;
  const setDetail=context?.setDetail; const route=context?.route;
  const parent=useContext(ParentDetailContext);
  const registration=useMemo<WorkspaceDetail|null>(()=>route?{route,token,label,back:()=>{if(!blockedRef.current)backRef.current();},blocked:busy,parent}:null,[route,token,label,busy,parent]);
  useLayoutEffect(()=>{
    if(!setDetail||!registration||!open||!visible)return;
    setDetail(current=>updateAncestor(current,registration));
    return ()=>setDetail(current=>workspaceDetailPath(current).some(item=>item.token===token)?registration.parent??null:current);
  },[setDetail,registration,token,open,visible]);
  useEffect(()=>{
    if(!enabled||open)return;
    const remember=()=>{lastScroll.current=document.scrollingElement?.scrollTop??0;};
    remember();window.addEventListener('scroll',remember,{passive:true});
    return ()=>window.removeEventListener('scroll',remember);
  },[enabled,open]);
  useLayoutEffect(()=>{
    if(!enabled)return;
    if(open&&!wasOpen.current){detailRef.current?.focus({preventScroll:true});document.scrollingElement?.scrollTo?.({top:0,left:0});}
    if(!open&&wasOpen.current){
      if(lastFocus.current?.isConnected&&listRef.current?.contains(lastFocus.current))lastFocus.current.focus({preventScroll:true});
      else listRef.current?.focus({preventScroll:true});
      document.scrollingElement?.scrollTo?.({top:lastScroll.current,left:0});
    }
    wasOpen.current=open;
  },[enabled,open]);
  if(!enabled)return <>{list}{legacyDetail===undefined?detail:legacyDetail}</>;
  return <div className="etd-workspace">
    <div ref={listRef} tabIndex={-1} className="etd-workspace-list" hidden={open} onFocusCapture={e=>{if(!open&&e.target instanceof HTMLElement&&listRef.current?.contains(e.target))lastFocus.current=e.target;}} onClickCapture={()=>{if(!open)lastScroll.current=document.scrollingElement?.scrollTop??0;}}><WorkspaceVisibilityContext.Provider value={visible&&!open}>{list}</WorkspaceVisibilityContext.Provider></div>
    {open&&<div ref={detailRef} tabIndex={-1} className="etd-workspace-detail" aria-label={label}>
      {!ownHeader&&<MonitoringHeader title={label} actions={<BackIconButton disabled={busy} onClick={onBack}/>}/>}
      <WorkspaceVisibilityContext.Provider value={visible}><ParentDetailContext.Provider value={registration}><MemoryScope.Provider value={`detail:${detailKey??label}`}>{detail}</MemoryScope.Provider></ParentDetailContext.Provider></WorkspaceVisibilityContext.Provider>
    </div>}
  </div>;
}

export type WorkspaceTab={id:string;label:string;content:ReactNode};
/** Lazy first visit, then retain mounted content so an in-flight operation is not lost by changing tabs. */
export function WorkspaceTabs({tabs,label='Seções da página',initial,disabled=false,legacy,featured,beforeContent,onTabChange,hideNavigation=false,controlled,group}:{tabs:readonly WorkspaceTab[];label?:string;initial?:string;disabled?:boolean;legacy?:ReactNode;featured?:FeaturedCardProps;beforeContent?:ReactNode;onTabChange?:(id:string)=>void;hideNavigation?:boolean;controlled?:string;group?:{id:string;label:string;options:readonly {id:string;label:string}[];value:string;onChange:(id:string)=>void}}) {
  const enabled=useWorkspaceEnabled();
  const visible=useWorkspaceVisible();
  const prefix=useId();
  const [selected,setSelected]=useRememberedState(`tabs:${label}`,initial??tabs[0]?.id??'','entry');
  const requested=controlled??selected;const active=tabs.some(t=>t.id===requested)?requested:tabs[0]?.id;
  const [visited,setVisited]=useState<string[]>(()=>active?[active]:[]);
  const refs=useRef<Record<string,HTMLButtonElement|null>>({});
  function choose(id:string){if(disabled)return;setSelected(id);setVisited(old=>old.includes(id)?old:[...old,id]);}
  useLayoutEffect(()=>{if(active){setVisited(old=>old.includes(active)?old:[...old,active]);onTabChange?.(active);}},[active]);
  if(!enabled)return <>{featured&&<MonitoringHeader {...featured}/>} {beforeContent}{legacy===undefined?tabs.map(t=><div className="etd-workspace-stack" key={t.id}>{t.content}</div>):legacy}</>;
  if(tabs.length<2)return <>{featured&&(featured.metrics?.length?<ProdFeaturedCard {...featured} sticky={false}/>:<MonitoringHeader {...featured}/>)} {beforeContent}{tabs[0]?.content}</>;
  const tablist=<div role="tablist" aria-label={label} aria-orientation="horizontal" className="etd-tabs etd-workspace-tablist">
    {tabs.map((tab,i)=>group&&tab.id===group.id?<AnchoredDisclosure key={tab.id} label={group.label} icon={<ChevronDown size={16} aria-hidden="true"/>} expandedIcon={<ChevronUp size={16} aria-hidden="true"/>} triggerChildren={<span>{group.label}</span>} triggerClass={`etd-tab etd-r2302-tools-trigger${active===tab.id?' etd-r2302-tools-active':''}`} panelClass="etd-menu-items etd-r2303-tools-menu">{close=>group.options.map(o=><Button variant="ghost" key={o.id} className="etd-r2304-tool-option" aria-current={o.id===group.value?'page':undefined} disabled={disabled} icon={o.id==='model'?<Cpu size={16} aria-hidden="true"/>:o.id==='references'?<ShieldCheck size={16} aria-hidden="true"/>:o.id==='experimental'?<FlaskConical size={16} aria-hidden="true"/>:<Microscope size={16} aria-hidden="true"/>} onClick={()=>{group.onChange(o.id);choose(tab.id);close();}}><span>{o.label}</span>{o.id===group.value&&<Check className="etd-r2304-tool-check" size={16} aria-hidden="true"/>}</Button>)}</AnchoredDisclosure>:<button key={tab.id} type="button" role="tab" id={`${prefix}-tab-${tab.id}`} aria-controls={`${prefix}-panel-${tab.id}`} aria-selected={active===tab.id} tabIndex={active===tab.id?0:-1} disabled={disabled&&active!==tab.id} className="etd-tab" ref={el=>{refs.current[tab.id]=el;}} onClick={()=>choose(tab.id)} onKeyDown={e=>{if(disabled)return;let next:number;if(e.key==='ArrowRight')next=(i+1)%tabs.length;else if(e.key==='ArrowLeft')next=(i+tabs.length-1)%tabs.length;else if(e.key==='Home')next=0;else if(e.key==='End')next=tabs.length-1;else return;e.preventDefault();choose(tabs[next].id);if(group?.id===tabs[next].id){e.currentTarget.parentElement?.querySelector<HTMLButtonElement>(".etd-r2302-tools-trigger")?.focus();}else refs.current[tabs[next].id]?.focus();}}>{tab.label}</button>)}
  </div>;
  return <div className="etd-workspace-tabs">{!hideNavigation&&(featured?<ProdFeaturedCard {...featured}>{tablist}</ProdFeaturedCard>:tablist)}{beforeContent}{tabs.map(tab=><div key={tab.id} role="tabpanel" className="etd-workspace-stack" tabIndex={active===tab.id?0:undefined} id={`${prefix}-panel-${tab.id}`} aria-labelledby={hideNavigation||group?.id===tab.id?undefined:`${prefix}-tab-${tab.id}`} aria-label={hideNavigation||group?.id===tab.id?tab.label:undefined} hidden={active!==tab.id}><WorkspaceVisibilityContext.Provider value={visible&&active===tab.id}>{(active===tab.id||visited.includes(tab.id))&&tab.content}</WorkspaceVisibilityContext.Provider></div>)}</div>;
}
