import { useRememberedState } from '../../ui/design-system/workspace';
import { PAGE_SIZE as LIMIT } from '../../shared/constants/pagination';
import { useEffect, useState } from 'react';
import { DetailWorkspace, useWorkspaceVisible, useWorkspaceEnabled } from '../../ui/design-system/workspace';
import type { ExperimentalActions } from '../../../../electron/experimental-ipc';
import { MonitoringSection } from '../../ui/design-system/monitoring';
import { BackIconButton, IconButton, RefreshButton } from '../../ui/design-system/actions';
import { InfoDisclosure, RowViewAction, Dialog } from '../../ui/design-system/overlays';
import { ContextualAlerts, type ContextualAlert } from '../../ui/design-system/feedback';
import { EmptyState } from '../../ui/design-system/surfaces';
import { Download, FlaskConical, TriangleAlert, Activity, Database } from 'lucide-react';
import { validCount } from '../dashboard/dashboardMetrics';
import { DataTable, Pagination, TableSearch, type Column } from '../../ui/design-system/tables';
import { errorMessage } from '../../shared/utils/errorMessage';
import { EvidenceIndicators,type EvidenceIndicator } from '../../ui/design-system/EvidenceIndicators';
import { FilterDialog } from '../../ui/design-system/filters';
import { Select } from '../../ui/design-system/fields';

type Page = Awaited<ReturnType<ExperimentalActions['history']>>;
type Row = Page['items'][number];

function state(row: Row, algorithm: 'one_class_svm' | 'isolation_forest') {
  if (row.analysis.eligibility !== 'ELIGIBLE') return 'Contexto insuficiente';
  if (algorithm === 'isolation_forest' && row.analysis.version === '0.2.0-candidate') return 'Não aplicado ao modelo experimental';
  const r = algorithm === 'one_class_svm' ? row.analysis.results.one_class_svm : row.analysis.version === '0.1.0' ? row.analysis.results.isolation_forest : undefined;
  if (!r) return '—';
  return `${r.score.toFixed(8)} / ${r.threshold.toFixed(8)} — ${r.state === 'ANOMALY_INDICATION' ? 'Indício de anomalia' : 'Sem alerta'}`;
}

const caution='Resultados experimentais do perfil atual: não confirmam ataques nem garantem a segurança da rede. São separados dos registros e alertas oficiais.';
function shortResult(row:Row, algorithm?:'one_class_svm') {
  if(row.analysis.eligibility!=='ELIGIBLE')return 'Contexto insuficiente';
  if(algorithm==='one_class_svm') {
    const result=row.analysis.results.one_class_svm;
    return !result?'Não analisada':result.state==='ANOMALY_INDICATION'?'Indício de anomalia':'Sem alerta';
  }
  return Object.values(row.analysis.results).some(x=>x.state==='ANOMALY_INDICATION')?'Indício de anomalia':'Sem alerta';
}
function experimentalIndicators(row:Row,administrative:boolean):EvidenceIndicator[]{
 const label=shortResult(row);
 const eligible=row.analysis.eligibility==='ELIGIBLE';
 const explanation=label==='Sem alerta'?'Nenhum alerta emitido nesta avaliação experimental. Não comprova a segurança da rede.':label==='Indício de anomalia'?'Indicação experimental; não confirma ataque.':'Não foi possível obter uma pontuação experimental neste registro.';
 return [
  {id:'result',icon:label==='Indício de anomalia'?TriangleAlert:Activity,title:'Resultado experimental',status:label,description:administrative?`${explanation} One-Class SVM: ${state(row,'one_class_svm')}. Isolation Forest: ${state(row,'isolation_forest')}.`:explanation,tone:label==='Indício de anomalia'?'warning':label==='Sem alerta'?'info':'neutral'},
  {id:'context',icon:Database,title:'Contexto da análise',status:eligible?'Elegível':'Contexto insuficiente',description:eligible?'O registro atendeu aos requisitos de entrada da avaliação experimental.':'Os requisitos de entrada não foram atendidos para este registro.',tone:eligible?'info':'neutral'},
  {id:'nature',icon:FlaskConical,title:'Natureza experimental',status:'Resultado experimental',description:caution,tone:'neutral'},
 ];
}
function ExperimentalResultTag({row,administrative}:{row:Row;administrative:boolean}) {return <EvidenceIndicators items={experimentalIndicators(row,administrative)}/>;}
function ResultDetails({row,administrative,onBack,embedded=false}:{row:Row;administrative:boolean;onBack:()=>void;embedded?:boolean}) {
 const a=row.analysis;
 const svm=a.eligibility==='ELIGIBLE'?a.results.one_class_svm:undefined;
 const forest=a.eligibility==='ELIGIBLE'&&a.version==='0.1.0'?a.results.isolation_forest:undefined;
 return <section className="etd-experimental-detail etd-experimental-detail-r2218" aria-label="Resultado experimental selecionado">
  {!embedded&&<header className="etd-experimental-heading"><div className="etd-page-title-line"><h2>Detalhes do resultado experimental</h2><InfoDisclosure label="Sobre a avaliação">{caution}</InfoDisclosure></div><BackIconButton onClick={onBack}/></header>}
  <div className="etd-exp-identity"><div><span className="etd-caption">Rede analisada</span><h3>{row.ssid??'Oculto'}</h3></div><ExperimentalResultTag row={row} administrative={administrative}/></div>
  <section className="etd-exp-section"><h3 className="etd-card-title">Características da observação</h3><div className="etd-exp-metrics"><div><span className="etd-caption">Intensidade do sinal (RSSI)</span><strong>{row.rssi_dbm===null?'—':`${row.rssi_dbm} dBm`}</strong></div><div><span className="etd-caption">Canal</span><strong>{row.channel??'—'}</strong></div></div></section>
  <section className="etd-exp-section"><h3 className="etd-card-title">Informações da análise</h3><dl className="etd-exp-metadata"><div><dt className="etd-caption">Data da análise</dt><dd>{new Date(row.analyzed_at_utc).toLocaleString('pt-BR')}</dd></div><div><dt className="etd-caption">Versão do modelo</dt><dd>{a.version}</dd></div></dl></section>
  {administrative&&<><section className="etd-exp-section"><h3 className="etd-card-title">One-Class SVM</h3><dl className="etd-dashboard-details"><dt>Resultado</dt><dd>{shortResult(row,'one_class_svm')}</dd><dt>Score</dt><dd className="etd-technical">{svm?String(svm.score):'—'}</dd><dt>P95 (limiar)</dt><dd className="etd-technical">{svm?String(svm.threshold):'—'}</dd></dl></section><section className="etd-exp-section"><h3 className="etd-card-title">Isolation Forest</h3><dl className="etd-dashboard-details"><dt>Resultado</dt><dd>{forest?(forest.state==='ANOMALY_INDICATION'?'Indício de anomalia':'Sem alerta'):state(row,'isolation_forest')}</dd><dt>Score</dt><dd className="etd-technical">{forest?String(forest.score):'—'}</dd><dt>P95 (limiar)</dt><dd className="etd-technical">{forest?String(forest.threshold):'—'}</dd></dl></section></>}
 </section>;
}

/** Read-only projection for the current local profile; no official alerts are modified. */
export function ExperimentalHistory({view, refreshSeconds, scanId, observationId, administrative=false,externalRefresh,onLoadingChange}: {view:'dashboard'|'networks'|'history'|'alerts'|'scan'; refreshSeconds:number; scanId?:string; observationId?:string; administrative?:boolean;externalRefresh?:number;onLoadingChange?:(loading:boolean)=>void}) {
  const [runtime,setRuntime] = useState<Awaited<ReturnType<ExperimentalActions['runtime']>>>(null);
  const [page, setPage] = useState<Page | null>(null);
  const [offset, setOffset] = useRememberedState(`experimental-offset:${view}`,0);
  const [query,setQuery]=useRememberedState(`experimental-search:${view}`,'');
  type FilterResult=''|'NO_ALERT'|'ANOMALY_INDICATION'|'INSUFFICIENT';
  const [resultFilter,setResultFilter]=useRememberedState<FilterResult>(`experimental-filter:${view}`,'');
  const [draftFilter,setDraftFilter]=useState<FilterResult>('');
  const [unfilteredTotal,setUnfilteredTotal]=useState<number|null>(null);
  const [alerts, setAlerts] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision,setRevision] = useState(0);
  const [refreshing,setRefreshing]=useState(false);
  const [exporting,setExporting] = useState(false);
  const [exportMessage,setExportMessage] = useState('');
  const dashboard=view==='dashboard';
  const workspace=useWorkspaceEnabled();
  const [selected,setSelected]=useState<Row|null>(null);
  const alertsOnly = view === 'alerts';
  const visible=useWorkspaceVisible();
  useEffect(()=>{setSelected(null);setOffset(0);setQuery('');setResultFilter('');},[administrative,view,scanId,observationId]);
  useEffect(()=>{onLoadingChange?.(refreshing&&visible);return()=>onLoadingChange?.(false);},[refreshing,visible,onLoadingChange]);
  useEffect(()=>{if(!visible)setSelected(null);},[visible]);
  useEffect(() => {
    if(!visible)return;
    let live = true, pending = false;
    async function refresh() {
      if (pending||!live) return;
      pending = true;setRefreshing(true);
      try {
        const next = await window.etd.experimental.history({limit:LIMIT,offset, ...(scanId?{scan_id:scanId}:{}), ...(observationId?{observation_id:observationId}:{}), alerts_only:alertsOnly,...(query.trim()?{query:query.trim()}:{}),...(resultFilter?{result:resultFilter}:{}),...(administrative?{administrative:true as const}:{})});
        const flagged = view === 'dashboard' ? await window.etd.experimental.history({limit:1,offset:0,alerts_only:true,...(administrative?{administrative:true as const}:{})}) : null;
        const all=dashboard&&(query.trim()||resultFilter)?await window.etd.experimental.history({limit:1,offset:0,alerts_only:false,...(administrative?{administrative:true as const}:{})}):next;
        const current = view === 'dashboard' && typeof window.etd.experimental.runtime === 'function'
          ? await window.etd.experimental.runtime().catch(()=>null) : null;
        if (live) { if(offset>0&&offset>=next.total){setOffset(Math.max(0,Math.floor((next.total-1)/LIMIT)*LIMIT));return;} setRuntime(current); setPage(next); setUnfilteredTotal(all.total); setAlerts(flagged?.total ?? null); setError(null); }
      } catch(e) { if(live) { setError(errorMessage(e)); setPage(null); setUnfilteredTotal(null); setAlerts(null); setRuntime(null); } }
      finally { pending = false;if(live)setRefreshing(false); }
    }
    void refresh();
    const timer = window.setInterval(refresh, Math.max(5,refreshSeconds)*1000);
    return () => {live=false;window.clearInterval(timer);};
  },[offset,scanId,observationId,alertsOnly,view,refreshSeconds,revision,administrative,visible,query,resultFilter,externalRefresh]);
  const columns: Column<Row>[] = dashboard||workspace ? [
    {key:'ssid',label:'Rede',render:r=>r.ssid??'Oculto'},
    {key:'time',label:'Análise',render:r=>new Date(r.analyzed_at_utc).toLocaleString('pt-BR')},
    {key:'rssi',label:'RSSI',render:r=>r.rssi_dbm===null?'—':`${r.rssi_dbm} dBm`},
    {key:'channel',label:'Canal',render:r=>r.channel??'—'},
    ...(!dashboard&&administrative?[{key:'version',label:'Modelo',render:(r:Row)=>r.analysis.version},{key:'svm',label:'One-Class SVM (score / P95)',defaultHidden:true,render:(r:Row)=>state(r,'one_class_svm')},{key:'forest',label:'Isolation Forest (score / P95)',defaultHidden:true,render:(r:Row)=>state(r,'isolation_forest')}]:[]),
    {key:'state',label:'Resultado experimental',render:r=><ExperimentalResultTag row={r} administrative={administrative}/>},
    {key:'action',label:'Ações',render:r=><RowViewAction context={`Resultado experimental: ${r.ssid??'Oculto'} — ${new Date(r.analyzed_at_utc).toLocaleString('pt-BR')}`} onSelect={()=>setSelected(r)}/>},
  ] : [
    {key:'ssid',label:'Rede',render:r=>r.ssid ?? 'Oculto'},
    {key:'time',label:'Análise',render:r=>new Date(r.analyzed_at_utc).toLocaleString('pt-BR')},
    {key:'version',label:'Modelo',render:r=>r.analysis.version},
    {key:'rssi',label:'RSSI / canal',render:r=>`${r.rssi_dbm ?? '—'} / ${r.channel ?? '—'}`},
    ...(administrative ? [
      {key:'svm',label:'One-Class SVM (score / P95)',render:(r:Row)=>state(r,'one_class_svm')},
      {key:'forest',label:'Isolation Forest (score / P95)',render:(r:Row)=>state(r,'isolation_forest')},
    ] : [{key:'state',label:'Resultado experimental',render:(r:Row)=>r.analysis.eligibility !== 'ELIGIBLE' ? 'Contexto insuficiente' : Object.values(r.analysis.results).some(x=>x.state==='ANOMALY_INDICATION') ? 'Indício de anomalia' : 'Sem alerta'}]),
  ];
  async function exportPage() {
    if (!page || exporting || !administrative) return;
    setExporting(true); setExportMessage('');
    try {
      const result = await window.etd.experimental.exportHistory({limit:LIMIT,offset,...(scanId?{scan_id:scanId}:{}),...(observationId?{observation_id:observationId}:{}),alerts_only:alertsOnly,...(query.trim()?{query:query.trim()}:{}),...(resultFilter?{result:resultFilter}:{})});
      if (result.saved) setExportMessage('Página experimental exportada.');
    } catch(e) { setExportMessage(errorMessage(e)); }
    finally {setExporting(false);}
  }
  if(page?.supported===false) return null;
  const includesR10=dashboard&&administrative&&page?.items.some(item=>item.analysis.version==='0.2.0-candidate');
  const percentage=page&&alerts!==null&&unfilteredTotal!==null&&validCount(unfilteredTotal)&&validCount(alerts)&&unfilteredTotal>0&&alerts<=unfilteredTotal?`${(100*alerts/unfilteredTotal).toLocaleString('pt-BR',{maximumFractionDigits:1})}% dos registros`:undefined;
  const notices:ContextualAlert[]=[{id:'experimental-caution',title:'Sobre os resultados experimentais',message:caution,tone:'warning'}];
  if(dashboard&&runtime&&!includesR10)notices.push({id:'experimental-runtime',title:runtime.available&&runtime.automatic?'Monitoramento experimental ativo':'Monitoramento experimental indisponível ou desativado',message:runtime.available&&runtime.automatic?'As próximas varreduras serão analisadas para APs autorizados.':'Consulte o administrador para disponibilizar o modelo.',tone:'info'});
  const controls=<><TableSearch label="Pesquisar redes no histórico experimental" placeholder="Pesquisar redes..." value={query} onSearch={value=>{setPage(null);setOffset(0);setQuery(value);}}/><FilterDialog count={Number(Boolean(resultFilter))} onResetDraft={()=>setDraftFilter(resultFilter)} onApply={e=>{e.preventDefault();if(draftFilter!==resultFilter){setPage(null);setOffset(0);setResultFilter(draftFilter);}}} onClearDraft={()=>setDraftFilter('')} onClearApplied={()=>{if(resultFilter){setPage(null);setOffset(0);setResultFilter('');}}}><Select label="Resultado experimental" value={draftFilter} onChange={e=>setDraftFilter(e.target.value as FilterResult)}><option value="">Todos</option><option value="NO_ALERT">Sem alerta</option><option value="ANOMALY_INDICATION">Indício de anomalia</option><option value="INSUFFICIENT">Contexto insuficiente</option></Select></FilterDialog><ContextualAlerts items={notices}/>{externalRefresh===undefined&&<RefreshButton label="Atualizar resultados experimentais" loading={refreshing} onClick={()=>setRevision(v=>v+1)}/>}{administrative&&typeof window.etd.experimental?.exportHistory==='function'&&page&&page.items.length>0&&<IconButton label="Exportar página experimental (JSON)" disabled={exporting} aria-busy={exporting||undefined} onClick={()=>void exportPage()}><Download size={18} aria-hidden="true"/></IconButton>}</>;
  const title=alertsOnly?'Indícios experimentais (não são alertas oficiais)':dashboard?'Resultados experimentais':'Resultados experimentais locais';
  const content=<>
    {dashboard&&externalRefresh===undefined&&<header className="etd-experimental-heading"><div className="etd-page-title-line"><h2>{title}</h2><InfoDisclosure label="Informações: Resultados experimentais">Resultados restritos ao perfil atual.{includesR10&&<p>O histórico inclui resultados do modelo experimental. O acompanhamento periódico é controlado em Varreduras.</p>}</InfoDisclosure></div></header>}
    {dashboard&&page&&<section className="etd-card etd-experimental-metrics etd-experimental-summary" aria-label="Resumo experimental"><div><div className="etd-metric-label"><FlaskConical size={18} aria-hidden="true"/>Resultados registrados</div><div className="etd-metric">{unfilteredTotal!==null&&validCount(unfilteredTotal)?unfilteredTotal.toLocaleString("pt-BR"):"—"}</div></div><div><div className="etd-metric-label"><TriangleAlert size={18} aria-hidden="true"/>Com algum indício</div><div className="etd-metric">{alerts===null||!validCount(alerts)?"—":alerts.toLocaleString("pt-BR")}</div>{percentage&&<p className="etd-caption">{percentage}</p>}</div></section>}
    {exportMessage&&<p role="status">{exportMessage}</p>}
    {!dashboard&&!workspace&&page&&<p role="status">{alertsOnly?'Observações com algum indício':'Resultados registrados'}: {page.total}</p>}
    <DataTable serverPage toolbar pagination={page&&<Pagination total={page.total} offset={offset} limit={LIMIT} onChange={setOffset} disabled={refreshing}/>} total={page?.total} label="Histórico experimental" rows={page?.items??[]} columns={columns} rowKey={r=>`${r.analysis.observation_id}:${r.analysis.version}`} toolbarTitle={dashboard?<h3 className="etd-experimental-table-title">Histórico experimental</h3>:workspace&&view!=='scan'&&(alertsOnly||externalRefresh===undefined)?<h2 className="etd-card-title">{alertsOnly?"Indícios experimentais":"Resultados experimentais"}</h2>:undefined} toolbarContent={controls} loading={!page&&!error} error={error??undefined} onRetry={()=>setRevision(v=>v+1)} empty={<EmptyState kind="no-results" icon={FlaskConical} illustration={query.trim()||resultFilter?"search":"experimental"} title="Nenhum resultado experimental encontrado" description={query.trim()||resultFilter?"Nenhum registro corresponde à pesquisa ou aos filtros selecionados.":observationId?"Não existem resultados experimentais disponíveis para esta observação.":"Não existem resultados experimentais disponíveis neste recorte."}/>}/>
  </>;
  if(!dashboard)return workspace?<section className="etd-r2211-list">{content}<Dialog title="Detalhes do resultado experimental" information={caution} open={selected!==null&&visible} onOpenChange={open=>{if(!open)setSelected(null);}} size="lg">{selected&&<ResultDetails row={selected} administrative={administrative} onBack={()=>setSelected(null)} embedded/>}</Dialog></section>:<MonitoringSection title={title}>{content}</MonitoringSection>;
  return <DetailWorkspace label="Detalhes do resultado experimental" ownHeader list={<section className="etd-experimental-section">{content}</section>} detail={selected&&visible?<ResultDetails row={selected} administrative={administrative} onBack={()=>setSelected(null)}/>:null} onBack={()=>setSelected(null)}/>;
}
