import { ShieldCheck } from 'lucide-react';
import { InfoDisclosure } from '../../ui/design-system/overlays';
import { useEffect, useState } from 'react';
import type { ReferenceMonitorInput, ReferenceMonitorSnapshot } from '../../../../electron/reference-ipc';
import { Button } from '../../ui/design-system/actions';
import { MonitoringNotice, MonitoringSection } from '../../ui/design-system/monitoring';
import { errorMessage } from '../../shared/utils/errorMessage';
import { dateTime } from '../../shared/utils/formatters';

const POLL_MS = 15000;
const REASONS: Record<string,string> = {
  BSSID_NOT_IN_APPROVED_REFERENCE:'BSSID não consta na referência vigente.',
  SECURITY_DIFFERS_FROM_APPROVED_REFERENCE:'Protocolo de segurança divergente.',
};

/** Session-local view: explicit activation; no scan start, training or official alert. */
export function ReferenceMonitorPanel({interfaceId,monitor,onOpenScan,exportSnapshot}:{interfaceId:string;onOpenScan?:(scanId:string)=>void;exportSnapshot?:(input:{scan_id:string})=>Promise<{saved:boolean}>;
  monitor:(input:ReferenceMonitorInput)=>Promise<ReferenceMonitorSnapshot|null>}) {
  const [after,setAfter] = useState<string|null>(null);
  const [snapshot,setSnapshot] = useState<ReferenceMonitorSnapshot|null>(null);
  const [error,setError] = useState('');
  const [exporting,setExporting]=useState(false);
  const [exportMessage,setExportMessage]=useState('');
  useEffect(()=>{
    if (!after) return;
    let live=true, pending=false;
    let timer:number|undefined;
    async function refresh() {
      if (!live || pending || !after) return;
      pending=true;
      try {
        const next=await monitor({interface_id:interfaceId,after});
        if (live) setSnapshot(next);
      } catch(e) {
        if (live) {
          live=false;
          if (timer!==undefined) window.clearInterval(timer);
          setSnapshot(null);setError(errorMessage(e));setAfter(null);
        }
      } finally {pending=false;}
    }
    void refresh();
    timer=window.setInterval(()=>void refresh(),POLL_MS);
    return ()=>{live=false;if(timer!==undefined)window.clearInterval(timer);};
  },[after,interfaceId,monitor]);
  function toggle() {
    setSnapshot(null);setError('');
    setAfter(current=>current?null:new Date().toISOString());
  }
  async function exportCurrent(scanId:string) {
    if(!exportSnapshot||exporting)return;
    setExporting(true);setExportMessage('');
    try{const result=await exportSnapshot({scan_id:scanId});if(result.saved)setExportMessage('Comparação atual exportada em JSON.');}
    catch(e){setExportMessage(errorMessage(e));}finally{setExporting(false);}
  }
  return <MonitoringSection title="Referências confiáveis" actions={<InfoDisclosure label="Sobre as referências confiáveis">Comparação cadastral automática da varredura concluída mais recente após a ativação. Não confirma ataques nem legitimidade, não aciona o modelo e não gera alertas oficiais.</InfoDisclosure>}>
    <div className="etd-r2301-service-head"><div className="etd-r2301-service-icon"><ShieldCheck size={24} aria-hidden="true"/></div><p>Acompanhamento das referências cadastradas.</p></div>
    <div className="etd-r2301-service-status"><span>Estado atual</span><strong role="status">{after?'Acompanhamento ativo':'Acompanhamento desativado'}</strong></div>
    <div className="etd-r2209-help etd-r2301-service-frequency"><span>Consulta a cada 15 s</span><InfoDisclosure label="Como funciona o acompanhamento"><p className="etd-monitor-hint">Escolha o adaptador acima. Ative a varredura periódica e salve o intervalo ou inicie uma varredura manual. A consulta é renovada a cada 15 segundos enquanto esta página estiver aberta; sair da página ou trocar o adaptador encerra o acompanhamento. A coleta periódica tem seu próprio controle.</p></InfoDisclosure></div>
    <div className="etd-monitor-actions etd-r2301-service-action"><Button variant="secondary" onClick={toggle}>{after?'Desativar acompanhamento de referências':'Ativar acompanhamento de referências'}</Button></div>
    {error&&<MonitoringNotice kind="error">Acompanhamento interrompido: {error}</MonitoringNotice>}
    {after&&!snapshot&&<p>Aguardando nova varredura concluída e consulta autorizada.</p>}
    {after&&snapshot&&<div className="grid gap-2">
      <p>Varredura {snapshot.source==='PERIODIC'?'periódica':'manual'} · {dateTime(snapshot.finished_at_utc)}</p>
      <p className="etd-monitor-hint">ID da varredura: {snapshot.scan_id} · Referências consultadas em {dateTime(snapshot.compared_at_utc)}</p>
      <dl className="etd-monitor-details">
        <div><dt>Observações comparadas</dt><dd>{snapshot.total}</dd></div>
        <div><dt>Correspondentes</dt><dd>{snapshot.counts.MATCH}</dd></div>
        <div><dt>Divergentes</dt><dd>{snapshot.counts.DIFFERENT}</dd></div>
        <div><dt>Sem referência</dt><dd>{snapshot.counts.NO_REFERENCE}</dd></div>
        <div><dt>Inconclusivas</dt><dd>{snapshot.counts.INSUFFICIENT_CONTEXT}</dd></div>
      </dl>
      {snapshot.counts.DIFFERENT>0&&<MonitoringNotice kind="warning">Divergência cadastral identificada: verifique as observações e referências vigentes. Não é confirmação de ataque.</MonitoringNotice>}
      {snapshot.divergences.length>0&&<ul>{snapshot.divergences.map(row=><li key={row.observation_id}><strong>{row.ssid}</strong> — {row.reasons.map(reason=>REASONS[reason]??reason).join(' ')} (revisão {row.reference_id})</li>)}</ul>}
      {snapshot.counts.DIFFERENT>snapshot.divergences.length&&<p>Exibindo as primeiras {snapshot.divergences.length} divergências; a contagem inclui todas.</p>}
      {snapshot.total===0&&<p>Nenhuma observação registrada nesta varredura.</p>}
      <div className="etd-monitor-actions">
        {onOpenScan&&<Button variant="secondary" onClick={()=>onOpenScan(snapshot.scan_id)}>Ver observações desta varredura</Button>}
        {exportSnapshot&&<Button variant="secondary" disabled={exporting} onClick={()=>void exportCurrent(snapshot.scan_id)}>Exportar nova consulta desta varredura (JSON)</Button>}
      </div>
      {exportMessage&&<p role="status">{exportMessage}</p>}
      {exportSnapshot&&<p className="etd-monitor-hint">A exportação consulta novamente as referências vigentes; o resultado pode mudar se elas foram revisadas. O JSON contém SSIDs e deve ser mantido privado.</p>}
      <p className="etd-monitor-hint">Resultado da consulta atual, não um histórico persistido de comparações.</p>
    </div>}
  </MonitoringSection>;
}
