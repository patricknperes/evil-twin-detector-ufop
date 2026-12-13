import { FlaskConical, ScanSearch, Download } from 'lucide-react';
import { Switch, Checkbox } from '../../ui/design-system/controls';
import { Dialog } from '../../ui/design-system/overlays';
import { ToolbarCriterion } from '../../ui/design-system/tables';
import { AdminCorrelationTag } from '../../ui/components/StateTag/CorrelationTag';
import { useCandidatePageSession } from './CandidatePageSession';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useWorkspaceVisible, useWorkspaceEnabled } from '../../ui/design-system/workspace';
import type { ExperimentalEvidenceRow } from '../../../../electron/experimental-ipc';
import { DataTable, type Column } from '../../ui/design-system/tables';
import { Button } from '../../ui/design-system/actions';
import { ContextualAlerts, StatusBadge, type Tone } from '../../ui/design-system/feedback';
import { MonitoringNotice } from '../../ui/design-system/monitoring';
import { InfoDisclosure } from '../../ui/design-system/overlays';
import { SectionHeader } from '../../ui/design-system/SectionHeader';
import { dateTime } from '../../shared/utils/formatters';
import { errorMessage } from '../../shared/utils/errorMessage';

type Identity = {observation_id:string;scan_id:string};
type Props<Row extends {id:string}> = {administrative:boolean; observations:readonly Identity[]; rows:readonly Row[];
  columns:readonly Column<Row>[]; label:string; serverPage?:boolean; total?:number; toolbarContent?:ReactNode; pagination?:ReactNode; revision?:number; allowInference?:boolean; automatic?:boolean; renderSummary?:(row:ExperimentalEvidenceRow|undefined,busy:boolean,failed:boolean)=>ReactNode};

const referenceLabels:Record<NonNullable<ExperimentalEvidenceRow['reference']>['status'],[string,Tone]> = {
  MATCH:['Correspondente','neutral'], DIFFERENT:['Divergência cadastral','warning'],
  NO_REFERENCE:['Sem referência','neutral'], INSUFFICIENT_CONTEXT:['Contexto cadastral insuficiente','neutral'],
};
const referenceReasons:Partial<Record<NonNullable<ExperimentalEvidenceRow['reference']>['reasons'][number],string>> = {
  BSSID_NOT_IN_APPROVED_REFERENCE:'BSSID não consta na referência vigente.',
  SECURITY_DIFFERS_FROM_APPROVED_REFERENCE:'Protocolo de segurança diverge da referência vigente.',
  FRESHNESS_NOT_CONFIRMED:'Atualidade da observação não confirmada.',
  QUALITY_FLAGS_PRESENT:'A observação contém sinalizações de qualidade.',
  OBSERVATION_PRECEDES_REFERENCE:'Observação anterior à aprovação da referência.',
  IDENTITY_FIELDS_MISSING:'Identificadores insuficientes.',
  REFERENCE_CONTEXT_DIFFERENT:'Contexto da referência diferente.',
  SSID_UNAVAILABLE:'Nome da rede indisponível.',
  NO_ACTIVE_REFERENCE:'Nenhuma referência ativa para a consulta.',
};
export function EvidenceCell({row,detailed=false,compact=false}:{row:ExperimentalEvidenceRow;detailed?:boolean;compact?:boolean}) {
  const reference = row.reference;
  const [label,tone] = reference ? referenceLabels[reference.status] : ['Comparação não realizada','neutral'] as const;
  const candidate = row.candidate;
  const analysis = candidate?.analysis;
  const score = analysis?.eligibility==='ELIGIBLE' ? analysis.results.one_class_svm : undefined;
  const unavailable:Record<string,string>={NOT_AUTHORIZED:'Não analisada — AP não autorizado',NOT_LOADED:'Não analisada — modelo descarregado ou indisponível',NOT_ANALYZED:'Não analisada — execução ainda não solicitada',SCAN_NOT_COMPLETED:'Não analisada — varredura não concluída'};
  const state = !candidate ? unavailable[row.candidate_state??'']??'Sem resultado registrado' : !score ? 'Contexto insuficiente' :
    score.state==='ANOMALY_INDICATION' ? 'Indício de anomalia' : 'Sem indício experimental';
  if(compact){return <div className="etd-compact-status etd-r2209-evidence-compact"><AdminCorrelationTag row={row} compact/><InfoDisclosure label="Informações do parecer híbrido"><EvidenceCell row={row} detailed/></InfoDisclosure></div>;}
  return <div className="grid gap-1">
    <AdminCorrelationTag row={row} details={detailed}/>
    <div><StatusBadge tone={tone}>Referência: {label}</StatusBadge></div>
    {reference && (detailed||!row.candidate_state) && <span className="etd-caption">Consulta: {dateTime(reference.compared_at_utc)}</span>}
    {(detailed||!row.candidate_state||reference?.status==='DIFFERENT')&&reference?.reasons.map(reason=>referenceReasons[reason] && <span className="etd-caption" key={reason}>{referenceReasons[reason]}</span>)}
    <div><StatusBadge tone={score?.state==='ANOMALY_INDICATION'?'warning':'neutral'}>SVM: {state}</StatusBadge></div>
    {row.candidate_state==='INELIGIBLE'&&<span className="etd-caption">Avaliação executada; não foi possível calcular um score.</span>}
    {row.candidate_state==='SCORED'&&<span className="etd-caption">Análise pelo modelo realizada.</span>}
    {score && (detailed||!row.candidate_state) && <span className="etd-caption">Score: {score.score.toFixed(8)} · Limiar: {score.threshold.toFixed(8)}</span>}
    {candidate && (detailed||!row.candidate_state) && <span className="etd-caption">Registro: {dateTime(candidate.analyzed_at_utc)}</span>}
    {score && (detailed||!row.candidate_state) && <span className="etd-caption">Não é uma probabilidade de ataque. Modelo experimental sem aprovação científica.</span>}
  </div>;
}

/** Read-only lookup on visible rows; optional explicit single-observation inference
 * in administrative details. Backend enforces existing authorization and scan state.
 * Optional session-authorized page inference; each request is independently
 * granted and checked. No background inference or publication. */
export function ObservationEvidenceTable<Row extends {id:string}>(props:Props<Row>) {
  if(!props.administrative || typeof window.etd.experimental?.evidence!=='function')
    return <DataTable toolbar serverPage={props.serverPage} total={props.total} toolbarContent={props.toolbarContent} pagination={props.pagination} rowKey={row=>row.id} label={props.label} rows={props.rows} columns={props.columns}/>;
  return <EvidenceSelection {...props}/>;
}
function EvidenceSelection<Row extends {id:string}>(props:Props<Row>) {
  const key = JSON.stringify([props.revision??0,props.observations.map(o=>[o.observation_id,o.scan_id])]);
  return <EvidenceQuery key={key} {...props}/>;
}
function EvidenceQuery<Row extends {id:string}>({observations,rows,columns,label,allowInference=false,automatic=false,renderSummary,serverPage,total,toolbarContent,pagination}:Props<Row>) {
  const session=useCandidatePageSession();
  const canAuto=automatic&&session!==null&&typeof window.etd.experimental?.evaluatePage==='function';
  const autoRun=Boolean(canAuto&&session?.enabled);
  const visible=useWorkspaceVisible();const workspace=useWorkspaceEnabled();const ConsentControl=workspace?Switch:Checkbox;const lastAuto=useRef<boolean|null>(null);
  const [result,setResult]=useState<Map<string,ExperimentalEvidenceRow>|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [exporting,setExporting]=useState(false);
  const [researchOpen,setResearchOpen]=useState(false);
  const [exportMessage,setExportMessage]=useState('');
  const live=useRef(false);
  const pending=useRef(false);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  const canAnalyze=allowInference && observations.length===1 && typeof window.etd.experimental?.status==='function' && typeof window.etd.experimental?.analyze==='function';
  async function query(runInference=false,runPage=false){
    if(pending.current || !observations.length || observations.length>20 || (runInference&&!canAnalyze))return;
    const evidence=window.etd.experimental?.evidence;
    if(typeof evidence!=='function')return;
    pending.current=true;setBusy(true);setError('');setResult(null);
    try {
      if(runInference){
        const status=await window.etd.experimental.status();
        if(!live.current)return;
        if(!status.available)throw new Error('EXPERIMENTAL_MODEL_NOT_LOADED');
        if(status.version!=='0.2.0-candidate') {setError('Carregue o modelo experimental compatível na página Modelos.');return;}
        const observation=observations[0];
        const calculated=await window.etd.experimental.analyze({observation_id:observation.observation_id});
        if(!live.current)return;
        if(calculated.observation_id!==observation.observation_id || calculated.scan_id!==observation.scan_id || calculated.version!=='0.2.0-candidate')throw new Error('EXPERIMENTAL_RESULT_MISMATCH');
      }
      const ids={observation_ids:observations.map(o=>o.observation_id)};
      const evaluatePage=window.etd.experimental?.evaluatePage;
      const data=runPage&&canAuto&&session?.enabled&&evaluatePage ? await evaluatePage({...ids,confirmation:'AUTHORIZED_EXPERIMENTAL_PAGE'}) : await evidence(ids);
      const matches=data.items.length===observations.length && data.items.every((item,index)=>
        item.observation_id===observations[index].observation_id && item.scan_id===observations[index].scan_id);
      if(!matches)throw new Error('EXPERIMENTAL_RESULT_MISMATCH');
      if(live.current)setResult(new Map(data.items.map(item=>[item.observation_id,item])));
    } catch(e){if(live.current)setError(errorMessage(e));}
    finally{pending.current=false;if(live.current)setBusy(false);}
  }
  // A session consent is required for automatic inference; the default is read-only.
  useEffect(()=>{if(!automatic){lastAuto.current=null;return;}if(!visible||pending.current||lastAuto.current===autoRun)return;lastAuto.current=autoRun;void query(false,autoRun);},[automatic,autoRun,visible,busy]);
  async function exportPage(){
    if(exporting||!observations.length||observations.length>20||typeof window.etd.experimental?.exportCorrelation!=='function')return;
    setExporting(true);setExportMessage('');
    try{const value=await window.etd.experimental.exportCorrelation({observation_ids:observations.map(o=>o.observation_id)});
      if(live.current&&value.saved)setExportMessage('Evidências exportadas em JSON. O arquivo contém dados de origem, não o parecer final. Mantenha-o privado.');
    }catch(e){if(live.current)setExportMessage(errorMessage(e));}
    finally{if(live.current)setExporting(false);}
  }
  const combined:Column<Row>[]=[...columns];
  const index=combined.findIndex(column=>column.key==='action');
  combined.splice(index<0?combined.length:index,0,{key:'experimental-evidence',label:automatic?'Parecer híbrido':'Evidências locais',render:row=>{
    const item=result?.get(row.id);
    return item?<EvidenceCell row={item} detailed={allowInference} compact={!allowInference&&columns.length>0}/>:<StatusBadge tone="neutral">{busy?'Consultando…':'Não consultadas'}</StatusBadge>;
  }});
  const evidenceRows=result?[...result.values()]:[];
  const comparable=evidenceRows.filter(r=>r.correlation?.quality==='COMPARABLE').length;
  const matched=evidenceRows.filter(r=>r.reference?.status==='MATCH').length;
  const divergent=evidenceRows.filter(r=>r.reference?.status==='DIFFERENT').length;
  const scored=evidenceRows.filter(r=>r.candidate?.analysis.eligibility==='ELIGIBLE').length;
  const inconclusive=evidenceRows.filter(r=>r.candidate&&r.candidate.analysis.eligibility!=='ELIGIBLE').length;
  const indications=evidenceRows.filter(r=>r.candidate?.analysis.eligibility==='ELIGIBLE'&&r.candidate.analysis.results.one_class_svm?.state==='ANOMALY_INDICATION').length;
  const singleSummary=renderSummary&&observations.length===1;
  const item=singleSummary?result?.get(observations[0].observation_id):undefined;
  const researchCaution="A ausência de indícios não garante segurança. Uma divergência não confirma ataque. Os resultados experimentais não alteram o histórico nem os alertas oficiais.";
  const researchModal=workspace&&!singleSummary&&!allowInference;
  const automaticHelp="O modelo experimental verificado é carregado ao iniciar o serviço autorizado. Marque para analisar os APs autorizados nas páginas e nos detalhes, sem repetir resultados. A opção vale até sair da conta ou perder o acesso administrativo; não roda em segundo plano. Uma solicitação já iniciada pode terminar.";
  const evidenceHelp=<>{automatic&&<p className="etd-monitor-hint">Consulta ao abrir a seleção. Com a opção ativa, pode calcular resultados experimentais ausentes. A exportação é sempre uma nova consulta somente leitura.</p>}{canAnalyze&&<p className="etd-monitor-hint">O botão de execução individual registra ou atualiza o resultado experimental apenas para AP autorizado em varredura concluída.</p>}</>;
  const researchInformation=<><p>Ferramentas experimentais restritas à sessão administrativa.</p><p>{researchCaution}</p>{canAuto&&<p>{automaticHelp}</p>}{evidenceHelp}</>;
  const researchControls=<div className={`etd-research-controls${researchModal?' etd-research-controls-modal':''}`}>
    {canAuto&&session&&<SectionHeader className="etd-research-auto" headingLevel={3} title="Análise automática" subtitle="Analisar automaticamente os APs autorizados nesta sessão administrativa." actions={<>{!researchModal&&<InfoDisclosure label="Como as evidências são consultadas">{evidenceHelp}</InfoDisclosure>}<div className="etd-research-toggle"><span className="etd-caption">{session.enabled?"Ativada":"Desativada"}</span><ConsentControl className="etd-research-consent" label="Analisar automaticamente os APs autorizados nesta sessão administrativa" checked={session.enabled} disabled={busy} onChange={e=>session.setEnabled(e.target.checked)}/></div></>}/> }
    <div className="etd-research-action-group"><div className="etd-research-action-row"><Button variant="secondary" disabled={busy||!observations.length||observations.length>20} onClick={()=>void query(false,autoRun)}><ScanSearch size={18} aria-hidden="true"/>{busy?'Processando evidências…':'Consultar evidências desta página'}</Button>
    {automatic&&typeof window.etd.experimental?.exportCorrelation==='function'&&<Button variant="secondary" disabled={busy||exporting||!observations.length||observations.length>20} onClick={()=>void exportPage()}><Download size={18} aria-hidden="true"/> Exportar evidências (JSON)</Button>}
    {canAnalyze && <Button disabled={busy} onClick={()=>void query(true)}>Executar SVM experimental nesta observação</Button>}</div>{!researchModal&&!canAuto&&(automatic||canAnalyze)&&<InfoDisclosure label="Como as evidências são consultadas">{evidenceHelp}</InfoDisclosure>}</div>
    {automatic&&result&&!singleSummary&&<section className="etd-r2301-research-section"><h3>Resumo desta consulta</h3><p role="status"> {evidenceRows.length} observação(ões) · {comparable} com contexto comparável · {matched} correspondentes e {divergent} divergentes do cadastro · {scored} com score SVM · {indications} com indício experimental · {inconclusive} sem score por contexto insuficiente · {evidenceRows.length-scored-inconclusive} sem avaliação experimental registrada. Não é uma probabilidade de segurança.</p></section>}
    {automatic&&!result&&!singleSummary&&<section className="etd-r2301-research-section"><h3>Resumo desta consulta</h3><p className="etd-caption">Nenhuma evidência consultada neste recorte.</p></section>}
    {exportMessage&&<p role="status">{exportMessage}</p>}
    {!researchModal&&(!automatic||singleSummary)&&<p className="etd-monitor-hint">{researchCaution}</p>}
    {!researchModal&&canAuto&&!singleSummary&&<details className="etd-r2209-technical"><summary>Sobre a análise automática</summary><p className="etd-monitor-hint">{automaticHelp}</p></details>}
  </div>;
  const researchTrigger=<ToolbarCriterion><div className="etd-research-toolbar-group"><Button variant="secondary" icon={<FlaskConical size={18} aria-hidden="true"/>} onClick={()=>setResearchOpen(true)}>Pesquisa científica</Button><ContextualAlerts items={[{id:"observation-experimental",title:"Aviso experimental",message:researchCaution,tone:"warning"}]}/></div></ToolbarCriterion>;
  return <>
    {singleSummary&&renderSummary?.(item,busy,Boolean(error))}
    {researchModal?<Dialog open={researchOpen} onOpenChange={setResearchOpen} title="Pesquisa científica" size="md" className="etd-r2301-research-modal" footer={<><InfoDisclosure label="Informações da pesquisa científica">{researchInformation}</InfoDisclosure><Button variant="secondary" onClick={()=>setResearchOpen(false)}>Fechar</Button></>}>
      <div className="etd-r2301-research">{researchControls}{error&&<MonitoringNotice kind="error">Não foi possível consultar as evidências. {error}</MonitoringNotice>}</div>
    </Dialog>:researchControls}
    {!researchModal&&error&&<MonitoringNotice kind="error">Não foi possível consultar as evidências. {error}</MonitoringNotice>}
    {singleSummary?<details className="etd-r20-disclosure"><summary>Detalhes técnicos da referência e do SVM</summary>{canAuto&&<><h3>Sobre a análise automática</h3><p className="etd-monitor-hint">{automaticHelp}</p></>}{item?<EvidenceCell row={item} detailed/>:<p className="etd-monitor-hint">{busy?"Consultando evidências…":"Nenhum resultado consultado."}</p>}</details>:<DataTable toolbar serverPage={serverPage} total={total} toolbarContent={<>{toolbarContent}{researchModal&&researchTrigger}</>} pagination={pagination} rowKey={row=>row.id} label={label} rows={rows} columns={combined}/>}
  </>;
}
