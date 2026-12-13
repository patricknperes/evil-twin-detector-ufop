import { useId, useState } from 'react';
import type { AlertEvent } from '@etd/contracts';
import { ChevronDown, ChevronUp, ExternalLink, TriangleAlert } from 'lucide-react';
import { Button } from '../../../ui/design-system/actions';
import { StateTag } from '../../../ui/components/StateTag/StateTag';
import { observableReasons } from '../../../shared/utils/publicMonitoring';
import { dateTime } from '../../../shared/utils/formatters';
import type { AlertTransition } from './AlertCoordinator';

export function AlertList({items, busy, onHandle, onOpenNetwork, onOpenDetails, compact=false, administrative = false}: {
  administrative?: boolean;
  compact?:boolean;
  items: readonly AlertEvent[]; busy: boolean;
  onHandle: (alert: AlertEvent, state: AlertTransition) => void;
  onOpenNetwork?: (id: string) => void;
  onOpenDetails?: (alert:AlertEvent)=>void;
}) {
  return <ul className="etd-real-alert-list" aria-label="Alertas de anomalia">{items.map(alert =>
    <AlertItem compact={compact} administrative={administrative} key={alert.alert_id} alert={alert} busy={busy} onHandle={onHandle} onOpenNetwork={onOpenNetwork} onOpenDetails={onOpenDetails}/>)}</ul>;
}
function AlertItem({alert, busy, onHandle, onOpenNetwork, onOpenDetails, administrative,compact}: {
  administrative: boolean;
  compact:boolean;
  alert: AlertEvent; busy: boolean; onHandle: (alert: AlertEvent, state: AlertTransition) => void;
  onOpenNetwork?: (id: string) => void;
  onOpenDetails?: (alert:AlertEvent)=>void;
}) {
  const [expanded, setExpanded] = useState(false);
  const detailId = useId();
  return <li className={`etd-real-alert-item${compact?" etd-notification-item":""}`}>
    <div className="etd-real-alert-heading"><strong>{compact&&<TriangleAlert size={18} aria-hidden="true"/>}Suspeita de anomalia</strong><StateTag status={alert.state} publicView={!administrative}/></div>
    <time className="etd-caption" dateTime={alert.created_at_utc} title={dateTime(alert.created_at_utc)}>{compact?dateTime(alert.created_at_utc).replace(/(:\d{2}):\d{2}(?=\s|$)/,"$1"):dateTime(alert.created_at_utc)}</time>
    <p>{administrative && !compact ? alert.message : "Uma rede apresentou comportamento diferente do esperado. Verifique sua origem antes de se conectar."}</p>
    <div className="etd-real-alert-actions">
      <Button variant="ghost" aria-expanded={onOpenDetails?undefined:expanded} aria-controls={onOpenDetails?undefined:detailId} onClick={()=>onOpenDetails?onOpenDetails(alert):setExpanded(v=>!v)} icon={expanded?<ChevronUp size={16}/>:<ChevronDown size={16}/>}>{onOpenDetails&&!compact?'Visualizar alerta':administrative ? (expanded?'Ocultar evidências':'Ver evidências') : (expanded?'Ocultar orientações':'Entender alerta')}</Button>
      {onOpenNetwork&&<Button variant="ghost" icon={<ExternalLink size={16} aria-hidden="true"/>} onClick={()=>onOpenNetwork(alert.observation_id)}>{administrative ? "Ver observação" : "Ver rede"}</Button>}
    </div>
    <div id={detailId} hidden={!expanded} className="etd-real-alert-details">
      {!onOpenDetails&&<AlertDetailContent alert={alert} administrative={administrative}/>}
    </div>
    {alert.state==='NEW'&&<div className="etd-real-alert-actions"><Button disabled={busy} variant="secondary" onClick={()=>onHandle(alert,'ACKNOWLEDGED')}>{administrative ? "Reconhecer" : "Marcar como lido"}</Button><Button disabled={busy} variant="ghost" onClick={()=>onHandle(alert,'DISMISSED')}>Dispensar</Button></div>}
  </li>;
}

export function AlertDetailContent({alert,administrative}:{alert:AlertEvent;administrative:boolean}){return <>      {administrative?<><dl><dt>Modelo</dt><dd>{alert.model_version}</dd><dt>Observação</dt><dd>{alert.observation_id}</dd><dt>Análise</dt><dd>{alert.analysis_id}</dd><dt>Referência</dt><dd>{alert.reference_id}</dd><dt>Alerta</dt><dd>{alert.alert_id}</dd>{alert.acknowledged_at_utc&&<><dt>Tratado em</dt><dd>{dateTime(alert.acknowledged_at_utc)}</dd></>}</dl>
      <strong>Indícios observáveis</strong>
      {alert.evidence.length ? <div className="etd-real-alert-evidence">{alert.evidence.map((e,i)=><div key={`${e.code}-${i}`}><strong>{e.title}</strong><p>{e.detail}</p><span className="etd-caption etd-technical">{e.code} · {e.kind}</span></div>)}</div> : <p>Nenhum indício adicional registrado.</p>}
      <p className="etd-caption">Evidências observacionais, não uma explicação causal ou confirmação de ataque.</p></>:<>
      {observableReasons(alert.evidence.map(e=>e.code)).map(reason=><p key={reason}>{reason}</p>)}
      <p>Confirme o nome da rede com o responsável pelo local. Evite informar senhas ou dados pessoais enquanto houver dúvida.</p><p className="etd-caption">O alerta não confirma um ataque.</p></>}</>;}
