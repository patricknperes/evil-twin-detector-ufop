import { useCallback, useEffect, useRef, useState } from 'react';
import type { AlertEvent, AlertPage } from '@etd/contracts';
import { Bell, X } from 'lucide-react';
import { RefreshButton, Button, IconButton } from '../../../ui/design-system/actions';
import { Alert, OperationNotice } from '../../../ui/design-system/feedback';
import { AnchoredDisclosure, Dialog } from '../../../ui/design-system/overlays';
import { LoadingPanel } from '../../../ui/design-system/loading';
import { EmptyState } from '../../../ui/design-system/surfaces';
import { useResource } from '../../../shared/hooks/useResource';
import { AlertList, AlertDetailContent } from './AlertList';
import { useAlertCoordinator, type AlertTransition } from './AlertCoordinator';
const LIMIT = 5;
export function AlertNotificationCenter({refreshSeconds,onOpenReports,onOpenNetwork,administrative=false}: {
  administrative?:boolean;
  refreshSeconds:number; onOpenReports?:()=>void; onOpenNetwork?:(id:string)=>void;
}) {
  const [detail,setDetail]=useState<AlertEvent|null>(null);
  const [capacity,setCapacity]=useState(()=>Math.max(onOpenReports?0:1,Math.min(3,Math.floor((window.innerHeight-240)/260))));
  useEffect(()=>{const resize=()=>setCapacity(Math.max(onOpenReports?0:1,Math.min(3,Math.floor((window.innerHeight-240)/260))));window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize);},[onOpenReports]);
  const previewObserver=useRef<ResizeObserver|null>(null);
  const measurePanel=useCallback((element:HTMLElement|null)=>{previewObserver.current?.disconnect();previewObserver.current=null;if(!element||typeof ResizeObserver==='undefined'||!onOpenReports)return;const measure=()=>{const panel=element.closest<HTMLElement>('.etd-real-notification-panel');if(panel&&panel.offsetHeight>window.innerHeight-24)setCapacity(n=>Math.max(0,n-1));};const observer=new ResizeObserver(measure);observer.observe(element);previewObserver.current=observer;measure();},[onOpenReports]);
  useEffect(()=>()=>previewObserver.current?.disconnect(),[]);
  const coordinator = useAlertCoordinator();
  const resource = useResource<AlertPage>(()=>window.etd.observabilityAlerts({limit:LIMIT,offset:0,state:'NEW'}), [coordinator.revision], refreshSeconds);
  const [feedback,setFeedback] = useState<{error:boolean;text:string}|null>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const unread = !resource.loading&&!resource.error&&resource.data&&Number.isSafeInteger(resource.data.unread)&&resource.data.unread>=0 ? resource.data.unread : null;
  const label = unread===null ? 'Notificações' : `Notificações, ${unread} não lidas`;
  async function handle(alert:AlertEvent,state:AlertTransition) {
    // Move focus off a button that will disappear after a successful transition.
    refreshButton.current?.focus(); setFeedback(null);
    try {if(await coordinator.handle(alert,state))setFeedback({error:false,text:state==='ACKNOWLEDGED'?'Alerta reconhecido.':'Alerta dispensado.'});}
    catch {setFeedback({error:true,text:'Não foi possível atualizar o alerta. Consulte seu estado atualizado e tente novamente, se necessário.'});}
  }
  const preview=resource.data?.items.slice(0,capacity)??[];
  return <><AnchoredDisclosure label={label} icon={<Bell size={20} aria-hidden="true"/>} panelClass="etd-notification-panel etd-real-notification-panel" triggerChildren={unread!==null&&unread>0?<span className="etd-notification-count" aria-hidden="true">{unread>99?'99+':unread}</span>:undefined}>{close=>
    <section ref={measurePanel} aria-label="Central de notificações" className="etd-real-notification-center">
      <header className="etd-real-alert-heading"><h2>Notificações</h2><IconButton label="Fechar notificações" onClick={close}><X size={20} aria-hidden="true"/></IconButton></header>

      <div className="etd-real-alert-heading"><span className="etd-caption">{resource.loading?'Consultando contagem…':unread===null?'Contagem indisponível':`${unread} não lidas`}</span><RefreshButton label="Atualizar notificações" loading={resource.loading} ref={refreshButton} onClick={()=>{setFeedback(null);coordinator.refresh();}} /></div>

      <OperationNotice message={feedback?.text} tone={feedback?.error?'danger':'success'}/>
      {resource.loading?<LoadingPanel label="Consultando alertas…"/>:resource.error?<Alert tone="danger">Falha ao consultar notificações. Tente atualizar.</Alert>:resource.data&&unread!==null?<>
        {unread>preview.length&&<p className="etd-caption">Exibindo {preview.length} de {unread} alertas novos. Consulte a lista completa de alertas.</p>}
        {preview.length?<AlertList compact administrative={administrative} items={preview} onOpenDetails={alert=>{close();setDetail(alert);}} busy={coordinator.busy} onHandle={handle} onOpenNetwork={onOpenNetwork?id=>{close();onOpenNetwork(id);}:undefined}/>:unread===0?<EmptyState kind="no-results" icon={Bell} title="Nenhum alerta novo" description="Alertas reconhecidos ou dispensados permanecem no histórico. A ausência de alertas não garante segurança."/>:<Alert tone="info">{capacity===0?"Consulte a listagem completa para visualizar os alertas.":"Há alertas novos, mas a lista não está disponível. Atualize ou consulte os alertas."}</Alert>}
      </>:<Alert tone="warning">Contagem de alertas indisponível. Tente atualizar.</Alert>}
      {onOpenReports&&<Button variant="ghost" className="etd-alert-reports-link" onClick={()=>{close();onOpenReports();}}>Ver todas as notificações</Button>}
    </section>}
  </AnchoredDisclosure><Dialog title="Detalhes da notificação" open={detail!==null} onOpenChange={open=>{if(!open)setDetail(null);}} size="lg" footer={detail&&onOpenNetwork?<Button variant="secondary" onClick={()=>{const id=detail.observation_id;setDetail(null);onOpenNetwork(id);}}>{administrative?'Ver observação':'Ver rede'}</Button>:undefined}>{detail&&<AlertDetailContent alert={detail} administrative={administrative}/>}</Dialog></>;
}
