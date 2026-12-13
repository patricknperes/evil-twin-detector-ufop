import { useEffect, useRef, useState } from 'react';
import type { ReferenceComparison } from '../../../../electron/reference-ipc';
import { Button } from '../../ui/design-system/actions';
import { MonitoringNotice } from '../../ui/design-system/monitoring';
import { errorMessage } from '../../shared/utils/errorMessage';
import { dateTime } from '../../shared/utils/formatters';

const labels:Record<ReferenceComparison['status'],string>={
  MATCH:'Metadados correspondentes à referência',
  DIFFERENT:'Divergência em relação à referência',
  NO_REFERENCE:'Nenhuma referência vigente para este SSID e adaptador',
  INSUFFICIENT_CONTEXT:'Contexto insuficiente para comparação',
};
const reasons:Record<ReferenceComparison['reasons'][number],string>={
  SSID_UNAVAILABLE:'SSID indisponível.',
  NO_ACTIVE_REFERENCE:'Não há referência vigente neste contexto.',
  REFERENCE_CONTEXT_DIFFERENT:'Contexto da referência incompatível.',
  OBSERVATION_PRECEDES_REFERENCE:'A observação antecede a aprovação da referência. Realize uma nova varredura.',
  FRESHNESS_NOT_CONFIRMED:'A atualidade da observação não foi confirmada.',
  QUALITY_FLAGS_PRESENT:'O coletor registrou restrições de qualidade.',
  IDENTITY_FIELDS_MISSING:'Metadados de identidade necessários estão ausentes ou inválidos.',
  BSSID_NOT_IN_APPROVED_REFERENCE:'BSSID não consta na referência vigente.',
  SECURITY_DIFFERS_FROM_APPROVED_REFERENCE:'Protocolo de segurança diverge da referência vigente.',
};
export function ReferenceComparisonPanel({observationId,scanId,disabled,compare}:{
  observationId:string;scanId:string;disabled:boolean;compare:(input:{observation_id:string})=>Promise<ReferenceComparison>;
}){
  const [result,setResult]=useState<ReferenceComparison|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const pending=useRef(false);
  const mounted=useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  async function check(){
    if(pending.current||disabled)return;
    pending.current=true;setBusy(true);setResult(null);setError('');
    try{
      const value=await compare({observation_id:observationId});
      if(value.observation_id!==observationId||value.scan_id!==scanId)throw new Error('REFERENCE_RESULT_MISMATCH');
      if(mounted.current)setResult(value);
    }catch(e){if(mounted.current)setError(errorMessage(e));}
    finally{pending.current=false;if(mounted.current)setBusy(false);}
  }
  return <div className="grid gap-2">
    <h4>Comparação com referência confiável vigente</h4>
    <p className="etd-monitor-hint">Consulta cadastral no instante da análise; independente do modelo experimental. Correspondência não comprova legitimidade, divergência não confirma ataque. Não gera alertas oficiais nem autoriza inferência.</p>
    <div className="etd-monitor-actions"><Button variant="secondary" disabled={disabled||busy} onClick={()=>void check()}>{busy?'Comparando…':'Comparar com referência vigente'}</Button></div>
    {error&&<MonitoringNotice kind="error">{error}</MonitoringNotice>}
    {!disabled&&result&&<div role="status" className="grid gap-2">
      <MonitoringNotice kind={result.status==='DIFFERENT'?'warning':'info'}>{labels[result.status]}</MonitoringNotice>
      {result.reasons.length>0&&<ul>{result.reasons.map(code=><li key={code}>{reasons[code]}</li>)}</ul>}
      <dl className="etd-monitor-details">
        <div><dt>Consultada em</dt><dd>{dateTime(result.compared_at_utc)}</dd></div>
        {result.reference_id&&<div><dt>Identificador da revisão consultada</dt><dd className="etd-technical">{result.reference_id}</dd></div>}
        {result.reference_approved_at_utc&&<div><dt>Aprovação da revisão</dt><dd>{dateTime(result.reference_approved_at_utc)}</dd></div>}
      </dl>
    </div>}
  </div>;
}
