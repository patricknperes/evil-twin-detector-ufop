import { createPortal } from 'react-dom';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useLayoutEffect, type ReactNode } from 'react';
import { Bell, CircleAlert, CircleCheck, CircleHelp, Info, TriangleAlert, X } from 'lucide-react';
import { IconButton, Button } from './actions';
import { EmptyState } from './surfaces';
import { AnchoredDisclosure, Tooltip, Dialog, NoticeGroup } from './overlays';
export type Tone='neutral'|'success'|'warning'|'danger'|'info';
const icons={neutral:CircleHelp,success:CircleCheck,warning:TriangleAlert,danger:CircleAlert,info:Info};
export function StatusBadge({tone='neutral',children,icon=false,description}: {tone?:Tone;children:ReactNode;icon?:boolean;description?:string}) {const Icon=icons[tone];const tag=<span className={`etd-badge etd-tone-${tone} inline-flex items-center gap-1`} title={description?undefined:(typeof children==='string'||typeof children==='number'?String(children):undefined)} tabIndex={description?0:undefined}>{icon&&<Icon size={16} aria-hidden="true"/>}{children}</span>;return description?<Tooltip text={description}>{tag}</Tooltip>:tag;}
export function InlineNotice({tone='info',title,children,action}: {tone?:Tone;title?:ReactNode;children?:ReactNode;action?:ReactNode}) {const Icon=icons[tone];return <div className={`etd-alert etd-inline-notice etd-tone-${tone}`} role={tone==='danger'?'alert':'status'}><Icon size={18} aria-hidden="true"/><div className="etd-alert-body">{title&&<strong>{title}</strong>}{children&&<div>{children}</div>}{action}</div></div>;}
export const Alert=InlineNotice;
export type ToastInput={title:string;description?:string;tone?:Tone;scope?:string;duration?:number|null;priority?:boolean;action?:{label:string;onClick:()=>void}};type ToastEntry=ToastInput&{id:number};
const ToastContext=createContext<{notify:(input:ToastInput)=>void;clearScope:(scope:string)=>void}|null>(null);
export function useOptionalToast(){return useContext(ToastContext);}
export function useToast(){const context=useContext(ToastContext);if(!context)throw new Error('useToast requer ToastProvider');return context;}
export function ToastProvider({children}:{children:ReactNode}) {
  const [items,setItems]=useState<ToastEntry[]>([]);const count=useRef(0);const dismiss=useCallback((id:number)=>setItems(old=>old.filter(t=>t.id!==id)),[]);
  const clearScope=useCallback((scope:string)=>setItems(old=>old.filter(t=>t.scope!==scope)),[]);
  const notify=useCallback((input:ToastInput)=>{const id=++count.current;setItems(old=>{const duplicate=old.find(t=>t.title===input.title&&t.description===input.description&&t.tone===input.tone&&t.scope===input.scope);if(duplicate)return input.priority?[duplicate,...old.filter(t=>t.id!==duplicate.id)]:old;const next=old.filter(t=>!input.scope||t.scope!==input.scope);return input.priority?[{...input,id},...next]:[...next,{...input,id}];});},[]);
  const value=useMemo(()=>({notify,clearScope}),[notify,clearScope]);
  return <ToastContext.Provider value={value}>{children}{items.length>0&&createPortal(<div className="etd-toast-area" aria-label="Mensagens recentes">{items.slice(0,1).map(item=><SysNotification key={item.id} item={item} dismiss={dismiss}/>)}</div>,document.body)}</ToastContext.Provider>;
}
export function SysNotification({item,dismiss}:{item:ToastEntry;dismiss:(id:number)=>void}) {
  const tone=item.tone??'info';const Icon=icons[tone];
  const duration=item.duration===undefined?(tone==='danger'||tone==='warning'?8000:4000):item.duration;
  const node=useRef<HTMLDivElement>(null);const [oversized,setOversized]=useState(false);const [full,setFull]=useState(false);
  useLayoutEffect(()=>{const measure=()=>{const el=node.current;if(!el)return;const available=Math.max(0,window.innerHeight-el.getBoundingClientRect().top-16);if(!oversized&&el.offsetHeight>available&&el.offsetHeight>0)setOversized(true);};measure();window.addEventListener('resize',measure);const observer=typeof ResizeObserver==='undefined'?undefined:new ResizeObserver(measure);if(node.current)observer?.observe(node.current);return()=>{observer?.disconnect();window.removeEventListener('resize',measure);};},[oversized]);
  const [hover,setHover]=useState(false);const [focused,setFocused]=useState(false);const [leaving,setLeaving]=useState(false);
  const remaining=useRef(duration);const paused=hover||focused||oversized||full;
  useEffect(()=>{remaining.current=duration;},[duration]);
  useEffect(()=>{if(paused||leaving||remaining.current===null)return;const started=Date.now();const timer=window.setTimeout(()=>setLeaving(true),Math.max(0,remaining.current));return()=>{window.clearTimeout(timer);if(remaining.current!==null)remaining.current=Math.max(0,remaining.current-(Date.now()-started));};},[paused,leaving,duration]);
  useEffect(()=>{if(!leaving)return;const timer=window.setTimeout(()=>dismiss(item.id),180);return()=>window.clearTimeout(timer);},[leaving,item.id,dismiss]);
  return <><div ref={node} className={`etd-toast etd-tone-${tone}`} data-leaving={leaving} onMouseEnter={()=>setHover(true)} onMouseLeave={()=>setHover(false)} onFocus={()=>setFocused(true)} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setFocused(false);}}>
    <div role={tone==='danger'?'alert':'status'} className="etd-toast-copy"><div className="etd-toast-title"><Icon size={18} aria-hidden="true"/><strong>{oversized?"Mensagem disponível":item.title}</strong></div>{!oversized&&item.description&&<p>{item.description}</p>}</div>
    <div className="etd-toast-actions">{oversized&&<Button variant="ghost" onClick={()=>setFull(true)}>Ler mensagem</Button>}{!oversized&&item.action&&<Button variant="ghost" onClick={()=>{item.action?.onClick();dismiss(item.id);}}>{item.action.label}</Button>}<IconButton label={`Dispensar: ${item.title}`} onClick={()=>dismiss(item.id)}><X size={18} aria-hidden="true"/></IconButton></div>
  </div>{oversized&&<Dialog open={full} onOpenChange={setFull} title={item.title} size="md" footer={item.action?<Button onClick={()=>{item.action?.onClick();dismiss(item.id);}}>{item.action.label}</Button>:undefined}>{item.description&&<p>{item.description}</p>}</Dialog>}</>;
}

export type ContextualAlert={id:string;title:string;message:string;tone:"warning"|"info"};
/** Informational notices are never inserted into the official alert counter. */
export function ContextualAlerts({items}:{items:readonly ContextualAlert[]}){
 const context=useOptionalToast();
 if(!items.length)return null;
 if(items.length>1)return <div className="etd-contextual-alerts" aria-label="Avisos da página"><NoticeGroup items={items.map(item=>({title:item.title,content:item.message,warning:item.tone==='warning'}))}/></div>;
 return context?<ContextualAlertButtons items={items}/>:<ToastProvider><ContextualAlertButtons items={items}/></ToastProvider>;
}
function ContextualAlertButtons({items}:{items:readonly ContextualAlert[]}){
 const {notify}=useToast();
 return <div className="etd-contextual-alerts" aria-label="Avisos da página">{items.map(item=>{const Icon=icons[item.tone];return <IconButton key={item.id} label={item.title} className={`etd-context-alert etd-tone-${item.tone}`} onClick={()=>notify({title:item.title,description:item.message,tone:item.tone,duration:6000,scope:`context:${item.id}`,priority:true})}><Icon size={18} aria-hidden="true"/></IconButton>;})}</div>;
}
export type NotificationItem={id:string;title:string;description?:string;time?:string;read:boolean;tone?:Tone};
export function NotificationCenter({items,onRead,onReadAll,onDismiss}: {items:readonly NotificationItem[];onRead?:(id:string)=>void;onReadAll?:()=>void;onDismiss?:(id:string)=>void}) {
  const unread=items.filter(n=>!n.read).length;const [page,setPage]=useState(0);const index=Math.min(page,Math.max(0,items.length-1));
  return <AnchoredDisclosure label={`Notificações, ${unread} não lidas`} icon={<Bell size={20} aria-hidden="true"/>} triggerChildren={unread>0?<span className="etd-notification-count" aria-hidden="true">{unread>99?'99+':unread}</span>:undefined} panelClass="etd-notification-panel">{close=><section aria-label="Central de notificações"><header className="flex flex-wrap items-center justify-between gap-2"><strong>Notificações</strong><IconButton label="Fechar notificações" onClick={close}><X size={20} aria-hidden="true"/></IconButton>{onReadAll&&<Button variant="ghost" disabled={!unread} onClick={onReadAll}>Marcar todas como lidas</Button>}</header>{items.length===0?<EmptyState kind="no-results" title="Nenhuma notificação" description="As mensagens disponíveis aparecerão aqui."/>:<ul>{items.slice(index,index+1).map(item=><li key={item.id}><StatusBadge tone={item.tone??'neutral'}>{item.read?'Lida':'Não lida'}</StatusBadge><strong>{item.title}</strong>{item.description&&<p>{item.description}</p>}{item.time&&<span className="etd-caption">{item.time}</span>}<div className="flex flex-wrap gap-1">{!item.read&&onRead&&<Button variant="ghost" onClick={()=>onRead(item.id)}>Marcar como lida</Button>}{onDismiss&&<Button variant="ghost" onClick={()=>onDismiss(item.id)}>Dispensar</Button>}</div></li>)}</ul>}{items.length>1&&<div className="etd-notification-pages"><Button variant="ghost" disabled={index===0} onClick={()=>setPage(index-1)}>Anterior</Button><span className="etd-caption">{index+1} / {items.length}</span><Button variant="ghost" disabled={index+1>=items.length} onClick={()=>setPage(index+1)}>Próxima</Button></div>}</section>}</AnchoredDisclosure>;
}

/** Operation feedback is transient; persistent diagnostics and scientific notices use Alert. */
export function OperationNotice({message,tone='success'}:{message:string|null|undefined;tone?:Tone}) {
  const context=useContext(ToastContext);const notify=context?.notify;const last=useRef<string|null>(null);
  useEffect(()=>{if(!message){last.current=null;return;}if(notify&&last.current!==message){last.current=message;notify({title:message,tone});}},[message,notify,tone]);
  return !notify&&message?<Alert tone={tone}>{message}</Alert>:null;
}
