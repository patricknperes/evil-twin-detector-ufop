import { FlaskConical } from 'lucide-react';
import { ContextualAlerts } from '../../ui/design-system/feedback';
import { InfoDisclosure, Dialog } from '../../ui/design-system/overlays';
import { useEffect, useRef, useState } from 'react';
import type { CandidateMonitorActions } from '../../../../electron/experimental-ipc';
import { Button } from '../../ui/design-system/actions';
import { MonitoringNotice, MonitoringSection } from '../../ui/design-system/monitoring';
import { dateTime } from '../../shared/utils/formatters';
import { errorMessage } from '../../shared/utils/errorMessage';

type Snapshot = NonNullable<Awaited<ReturnType<CandidateMonitorActions['poll']>>>;
export function CandidateMonitorPanel({interfaceId,actions,onOpenScan}:{interfaceId:string;actions:CandidateMonitorActions;onOpenScan?:(scanId:string)=>void}) {
  const [token,setToken]=useState<string|null>(null);
  const [confirmed,setConfirmed]=useState(false);
  const [confirmOpen,setConfirmOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const [error,setError]=useState('');
  const mounted=useRef(false);
  const current=useRef<string|null>(null);
  const actionRef = useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{
    mounted.current=false;
    const previous=current.current;current.current=null;
    // Best effort explicit stop; the server lease remains the fallback.
    if(previous) void actions.stop({token:previous}).catch(()=>undefined);
  };},[actions]);
  useEffect(()=>{
    if(!token)return;
    let live=true,pending=false;
    async function refresh(){
      if(!live||pending||!token||current.current!==token)return;
      pending=true;
      try{
        const next=await actions.poll({token});
        if(live&&current.current===token)setSnapshot(next);
      }catch(e){
        if(live&&current.current===token){current.current=null;setToken(null);setSnapshot(null);setConfirmed(false);setError(errorMessage(e));void actions.stop({token}).catch(()=>undefined);}
      }finally{pending=false;}
    }
    void refresh();
    const timer=window.setInterval(()=>void refresh(),15000);
    return()=>{live=false;window.clearInterval(timer);};
  },[token,actions]);
  async function start(){
    if(!confirmed||busy||token||actionRef.current)return;
    actionRef.current=true;setBusy(true);setError('');setSnapshot(null);
    try{
      const value=await actions.start({interface_id:interfaceId,confirmation:'AUTHORIZED_EXPERIMENTAL_PERIODIC'});
      if(mounted.current){current.current=value.token;setToken(value.token);setConfirmOpen(false);setConfirmed(false);}
      else void actions.stop({token:value.token}).catch(()=>undefined);
    }catch(e){if(mounted.current)setError(errorMessage(e));}
    finally{actionRef.current=false;if(mounted.current)setBusy(false);}
  }
  async function stop(){
    if(!token||actionRef.current)return;
    actionRef.current=true;current.current=null;setToken(null);setSnapshot(null);setConfirmed(false);setBusy(true);setError('');
    try{await actions.stop({token});}catch(e){if(mounted.current)setError(errorMessage(e));}
    finally{actionRef.current=false;if(mounted.current)setBusy(false);}
  }
  return <MonitoringSection title="Inferência periódica experimental" actions={<ContextualAlerts items={[{id:'periodic-experimental',title:'Aviso experimental',message:'Uso experimental administrativo. Indícios estatísticos não confirmam ataques. Sem publicação, alertas oficiais ou novo treinamento.',tone:'warning'}]}/>}>
    <div className="etd-r2301-service-head"><div className="etd-r2301-service-icon"><FlaskConical size={24} aria-hidden="true"/></div><p>Análise experimental das observações elegíveis.</p></div>
    <div className="etd-r2301-service-status"><span>Estado atual</span><strong role="status">{token?'Inferência periódica experimental ativa':'Inferência periódica experimental desativada'}</strong></div>
    <div className="etd-r2209-help etd-r2301-service-frequency"><span>Consulta a cada 15 s</span><InfoDisclosure label="Como funciona o acompanhamento"><p className="etd-monitor-hint">Carregue o modelo experimental em Modelos e ative a varredura periódica separadamente. Este painel consulta varreduras periódicas concluídas iniciadas após a ativação, em ordem de conclusão, uma por consulta a cada 15 segundos. Apenas APs autorizados para coleta científica são analisados. Sair da página ou trocar o adaptador interrompe novas consultas e solicita o encerramento; uma solicitação já iniciada pode terminar. A sessão expira sem consultas. Resultados registrados permanecem no histórico experimental.</p></InfoDisclosure></div>
    <div className="etd-monitor-actions etd-r2301-service-action">
      {token?<Button variant="secondary" disabled={busy} onClick={()=>void stop()}>Desativar inferência periódica experimental</Button>:<Button disabled={busy} onClick={()=>{setConfirmed(false);setConfirmOpen(true);}}>Ativar inferência periódica experimental</Button>}
    </div>
    <Dialog open={confirmOpen} size="sm" title="Ativar inferência experimental" dismissible={!busy} onOpenChange={v=>{if(!busy){setConfirmOpen(v);setConfirmed(false);}}} footer={<><Button variant="secondary" disabled={busy} onClick={()=>{setConfirmOpen(false);setConfirmed(false);}}>Cancelar</Button><Button disabled={!confirmed||busy} onClick={()=>void start()}>Confirmar ativação</Button></>}><p>Somente APs autorizados serão analisados. Os resultados não confirmam ataques nem integram os alertas oficiais.</p><label><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> Confirmo a análise periódica experimental dos APs autorizados.</label>{error&&<MonitoringNotice kind="error">{error}</MonitoringNotice>}</Dialog>
    {error&&<MonitoringNotice kind="error">Acompanhamento interrompido: {error}</MonitoringNotice>}
    {token&&!snapshot&&<p>Aguardando nova varredura periódica concluída.</p>}
    {token&&snapshot&&<div className="grid gap-2">
      <p>Varredura periódica · {dateTime(snapshot.finished_at_utc)} · {snapshot.version}</p>
      <p className="etd-monitor-hint">ID da varredura: {snapshot.scan_id}</p>
      <dl className="etd-monitor-details">
        <div><dt>Observações na varredura</dt><dd>{snapshot.total}</dd></div>
        <div><dt>Novas análises nesta consulta</dt><dd>{snapshot.newly_analyzed}</dd></div>
        <div><dt>Resultados já registrados</dt><dd>{snapshot.already_recorded}</dd></div>
        <div><dt>APs não autorizados ignorados</dt><dd>{snapshot.skipped_unauthorized}</dd></div>
        <div><dt>Elegíveis</dt><dd>{snapshot.eligible}</dd></div>
        <div><dt>Indícios SVM</dt><dd>{snapshot.indications}</dd></div>
      </dl>
      {onOpenScan&&<div className="etd-monitor-actions"><Button variant="secondary" onClick={()=>onOpenScan(snapshot.scan_id)}>Ver resultados desta varredura</Button></div>}
      {snapshot.indications>0&&<MonitoringNotice kind="warning">Indício de anomalia estatística experimental. Consulte o histórico experimental; não é confirmação de ataque.</MonitoringNotice>}
    </div>}
  </MonitoringSection>;
}
