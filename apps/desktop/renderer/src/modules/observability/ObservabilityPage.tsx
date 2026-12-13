import { Dialog, RowViewAction, InfoDisclosure, ContextMenu } from '../../ui/design-system/overlays';
import { Radar, Wifi, Timer, Brain, CircleHelp, ShieldAlert, CheckCheck } from 'lucide-react';
import { PAGE_SIZE as PAGE } from '../../shared/constants/pagination';
import { DetailWorkspace, WorkspaceTabs, useWorkspaceEnabled, useRememberedState } from '../../ui/design-system/workspace';
import { DatePicker, FormBottomBar } from '../../ui/design-system/patterns';
import { FilterDialog } from '../../ui/design-system/filters';
import { OperationNotice } from '../../ui/design-system/feedback';
import { Bell, Activity, Download, Settings2 } from 'lucide-react';
import { StateTag } from '../../ui/components/StateTag/StateTag';
import { dateTime } from '../../shared/utils/formatters';
import { MonitoringHeader as PageHeader, MonitoringSection as Section, MonitoringNotice as Notice, MonitoringEmpty as Empty } from '../../ui/design-system/monitoring';
import { LoadingState } from '../../ui/components/LoadingState/LoadingState';
import { DataTable, Pagination } from '../../ui/design-system/tables';
import { DistributionChart as CountChart } from '../../ui/design-system/DistributionChart';
import { performanceRows, performanceColumns, ms, analysisDistribution, eligibilityDistribution, validCounts } from './observabilityData';

import { Fragment, useEffect, useState, type FormEvent } from 'react';
import { ExperimentalHistory } from '../model/ExperimentalHistory';
import { AlertList, AlertDetailContent } from './alerts/AlertList';
import { useAlertCoordinator, type AlertTransition } from './alerts/AlertCoordinator';
import { Card, EmptyState, MetricCard } from '../../ui/design-system/surfaces';
import { RefreshButton, Button as EtdButton } from '../../ui/design-system/actions';
import { Input, Select } from '../../ui/design-system/fields';
import { Checkbox, Switch } from '../../ui/design-system/controls';
import { Alert } from '../../ui/design-system/feedback';
import type { AlertEvent, AlertPolicy, AlertPage, ObservabilityOverview, OperationalReportQuery, PerformancePage } from '@etd/contracts';
import { useResource } from '../../ui/common';




export function ObservabilityPage({refreshSeconds,onOpenNetwork,administrative=false,view="combined"}:{administrative?:boolean;view?:"alerts"|"metrics"|"combined";refreshSeconds:number;onOpenNetwork?:(id:string)=>void}) {
  const workspace=useWorkspaceEnabled();
  const [selectedAlert,setSelectedAlert]=useRememberedState<AlertEvent|null>('selected-alert',null,'entry');
  const [policyOpen,setPolicyOpen]=useState(false);const [activeTab,setActiveTab]=useState("alerts");const [experimentalRefresh,setExperimentalRefresh]=useState(0);const [experimentalLoading,setExperimentalLoading]=useState(false);
  const [reportOpen,setReportOpen]=useState(false);
  const [selectedPerformance,setSelectedPerformance]=useState<ReturnType<typeof performanceRows>[number]|null>(null);
  const showMetrics = administrative && view !== "alerts";
  const showAlerts = view !== "metrics" || !administrative;
  const coordinator = useAlertCoordinator();
  const [alertOffset, setAlertOffset] = useRememberedState('alert-offset',0);
  const [perfOffset, setPerfOffset] = useRememberedState('perf-offset',0);
  const [alertState, setAlertState] = useRememberedState<'NEW'|'ACKNOWLEDGED'|'DISMISSED'|''>('alert-state','NEW');
  const [alertDraft,setAlertDraft]=useState<typeof alertState>(alertState);
  const [platform, setPlatform] = useRememberedState<'WINDOWS'|'LINUX'|''>('platform','');
  const [platformDraft,setPlatformDraft]=useState<typeof platform>(platform);
  const [policy, setPolicy] = useState<AlertPolicy|null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [report, setReport] = useState<OperationalReportQuery>({
    source:'ANALYSES',format:'CSV',mask_identifiers:true,confirm_unmasked:false,
  });
  const overview = useResource<ObservabilityOverview|null>(()=>showMetrics?window.etd.observabilityOverview():Promise.resolve(null), [coordinator.revision,showMetrics], refreshSeconds);
  const alerts = useResource<AlertPage|null>(()=>showAlerts?window.etd.observabilityAlerts({
    limit:PAGE,offset:alertOffset,...(alertState?{state:alertState}:{})
  }):Promise.resolve(null), [alertOffset,alertState,coordinator.revision,showAlerts], refreshSeconds);
  const performance = useResource<PerformancePage|null>(()=>showMetrics?window.etd.observabilityPerformance({
    limit:PAGE,offset:perfOffset,...(platform?{platform}:{})
  }):Promise.resolve(null), [perfOffset,platform,showMetrics], refreshSeconds);
  const policyData = useResource<AlertPolicy|null>(()=>showAlerts?window.etd.alertPolicy():Promise.resolve(null), [showAlerts], 60);
  const currentPolicy=policy ?? policyData.data;
  // Handling the last item of a filtered page may make its offset invalid.
  useEffect(()=>{if(!alerts.loading&&!alerts.error&&alerts.data&&alertOffset>0&&alertOffset>=alerts.data.total)setAlertOffset(Math.max(0,Math.floor((alerts.data.total-1)/PAGE)*PAGE));},[alerts.loading,alerts.error,alerts.data,alertOffset]);

  async function updatePolicy(e:FormEvent) {
    e.preventDefault();if(!currentPolicy||busy||coordinator.busy||policyData.error||policyData.loading)return;
    setBusy(true);setError('');setNotice('');
    try {setPolicy(await window.etd.saveAlertPolicy(currentPolicy));setPolicyOpen(false);setNotice('Política de alertas atualizada.');}
    catch {setError('Não foi possível atualizar a política de alertas.');}
    finally {setBusy(false);}
  }
  async function handleAlert(alert:AlertEvent,state:AlertTransition) {
    if(busy||coordinator.busy)return;
    setBusy(true);setError('');setNotice('');
    try {if(await coordinator.handle(alert,state))setNotice('Alerta atualizado.');}
    catch {setError('Não foi possível atualizar este alerta.');}
    finally {setBusy(false);}
  }
  async function exportReport(e:FormEvent) {
    e.preventDefault();if(!showMetrics||busy)return;setBusy(true);setError('');setNotice('');
    try {
      if(report.date_from&&report.date_to&&report.date_from>report.date_to){setError('Período inválido.');return;}
      if(!report.mask_identifiers&&!report.confirm_unmasked){setError('Confirme a exportação de SSID e BSSID sem máscara.');return;}
      const result=await window.etd.exportReport(report);
      setNotice(result.saved?`Relatório salvo. Registros exportados: ${result.total_records}.`:'Exportação cancelada.');
    } catch {setError('Falha na exportação. Confira os filtros, limites e a disponibilidade do modelo científico.');}
    finally {setBusy(false);}
  }
  const results = overview.data ? analysisDistribution(overview.data) : [];
  const eligibility = overview.data ? eligibilityDistribution(overview.data) : [];
  const pageHeader={title:showMetrics?(showAlerts?"Métricas, alertas e relatórios":"Métricas e relatórios"):"Alertas",information:showMetrics?"Indicadores operacionais locais; não representam avaliação científica.":"Alertas não confirmam ataques nem garantem segurança.",actions:<>{workspace&&showAlerts&&<EtdButton variant="secondary" icon={<Settings2 size={18} aria-hidden="true"/>} disabled={busy||coordinator.busy} onClick={()=>{setError('');setNotice('');setPolicy(null);setPolicyOpen(true);policyData.reload();}}>Configurar alertas</EtdButton>}{workspace&&showMetrics&&<EtdButton variant="secondary" icon={<Download size={18} aria-hidden="true"/>} disabled={busy} onClick={()=>{setError('');setNotice('');setReportOpen(true);}}>Exportar relatório</EtdButton>}<RefreshButton label={workspace?(activeTab==='experimental'?"Atualizar resultados experimentais":activeTab==='alerts'?"Atualizar alertas":"Atualizar indicadores"):"Atualizar"} loading={workspace&&activeTab==='experimental'?experimentalLoading:showMetrics&&overview.loading||showAlerts&&alerts.loading} onClick={()=>{if(workspace&&activeTab==='experimental'){setExperimentalRefresh(v=>v+1);return;}if(showAlerts&&(!workspace||activeTab==='alerts')){coordinator.refresh();policyData.reload();}if(showMetrics&&(!workspace||activeTab==='metrics'||!showAlerts)){overview.reload();if(!workspace)performance.reload();}}}/></>};
  const header=<>    {!policyOpen&&!reportOpen&&<><OperationNotice message={notice}/><OperationNotice message={error} tone="danger"/></>}
  </>;
  const indicators=showMetrics?<section className="etd-r2211-list">
      {overview.loading&&<LoadingState message="Consultando métricas locais…"/>}
      {overview.error&&<Notice kind="error">Falha ao consultar métricas locais.</Notice>}
      {!overview.loading&&!overview.error&&overview.data&&<>
        <div className="etd-remaining-metrics">
          <MetricCard icon={Activity} label="Análises" value={overview.data.analysis_count.toLocaleString('pt-BR')}/>
          <MetricCard icon={CheckCheck} label="Elegíveis" value={overview.data.eligible_count.toLocaleString('pt-BR')}/>
          <MetricCard icon={ShieldAlert} label="Suspeitas" value={overview.data.suspicious_count.toLocaleString('pt-BR')}/>
          <MetricCard icon={CircleHelp} label="Inconclusivas" value={overview.data.inconclusive_count.toLocaleString('pt-BR')}/>
          <MetricCard icon={Bell} label="Alertas não lidos" value={overview.data.unread_alerts.toLocaleString('pt-BR')}/>
          <MetricCard icon={Wifi} label="Cobertura" value={overview.data.coverage_ratio===null?'Não disponível':`${(overview.data.coverage_ratio*100).toFixed(1)}%`}/>
        </div>
        <div className="etd-monitor-panels">
          <Section title="Resultados das análises">{validCounts(results) ? <CountChart label="Contagens por resultado" data={results}/> : <Notice kind="warning">Contagens de resultados inconsistentes; gráfico indisponível.</Notice>}</Section>
          <Section title="Elegibilidade das análises">{validCounts(eligibility) ? <CountChart label="Contagens por elegibilidade" data={eligibility}/> : <Notice kind="warning">Contagens de elegibilidade inconsistentes; gráfico indisponível.</Notice>}</Section>
        </div>
        <div className="etd-remaining-metrics"><MetricCard icon={Radar} label="Varreduras instrumentadas" value={overview.data.instrumented_scans.toLocaleString('pt-BR')}/><MetricCard icon={Timer} label="Tempo médio ponta a ponta" value={ms(overview.data.mean_end_to_end_ms)}/><MetricCard icon={Brain} label="Inferência média" value={ms(overview.data.mean_inference_ms)}/></div>
      </>}
    </section>:null;
  const policyBody=<>
      {policyData.loading&&<LoadingState message="Consultando política de alertas…"/>}
      {policyData.error&&<Alert tone="danger">Falha ao consultar política de alertas.</Alert>}
      <form id="etd-alert-policy" className="etd-alert-policy-form" onSubmit={updatePolicy}>
        <div className="etd-r2301-policy-toggle"><div className="etd-r2301-service-icon"><Bell size={22} aria-hidden="true"/></div><div><strong>Emissão de alertas</strong><p className="etd-caption">{currentPolicy?.enabled?'Alertas ativados':'Alertas desativados'}</p></div><Switch label="Ativar alertas" className="etd-r2301-switch-end" checked={currentPolicy?.enabled??false} disabled={!currentPolicy||busy||coordinator.busy||!!policyData.error||policyData.loading}
          onChange={e=>setPolicy({...currentPolicy!,enabled:e.target.checked})}/></div>
        <Input label="Intervalo mínimo para repetição (s)" type="number" required min={60} max={86400} value={currentPolicy?.cooldown_seconds??''}
          disabled={!currentPolicy||busy||coordinator.busy||!!policyData.error||policyData.loading} onChange={e=>setPolicy({...currentPolicy!,cooldown_seconds:Number(e.target.value)})}/>
        {!workspace&&<EtdButton type="submit" disabled={!currentPolicy||busy||coordinator.busy||!!policyData.error||policyData.loading}>{administrative ? "Salvar política" : "Salvar alertas"}</EtdButton>}
      </form>
    </>;
  const policyContent=showAlerts?<Section title="Configuração dos alertas">{policyBody}</Section>:null;
  const alertFilter=<FilterDialog count={Number(Boolean(alertState))} onResetDraft={()=>setAlertDraft(alertState)} onApply={e=>{e.preventDefault();setAlertState(alertDraft);setAlertOffset(0);}} onClearDraft={()=>setAlertDraft('')} onClearApplied={()=>{setAlertDraft('');setAlertState('');setAlertOffset(0);}}><Select label="Estado do alerta" value={alertDraft} onChange={e=>setAlertDraft(e.target.value as typeof alertState)}>
        <option value="">Todos</option><option value="NEW">Novos</option><option value="ACKNOWLEDGED">{administrative ? "Reconhecidos" : "Lidos"}</option><option value="DISMISSED">Dispensados</option>
      </Select></FilterDialog>;
  const alertTable=showAlerts?<section className="etd-r2211-list">
    <DataTable<AlertEvent> serverPage pagination={!alerts.error&&alerts.data&&<Pagination total={alerts.data.total} offset={alertOffset} limit={PAGE} disabled={alerts.loading||busy||coordinator.busy} onChange={setAlertOffset}/>} toolbar label="Alertas de anomalia" rows={alerts.error?[]:alerts.data?.items??[]} total={alerts.error?undefined:alerts.data?.total} rowKey={item=>item.alert_id}
      
      toolbarContent={alertFilter}
      loading={alerts.loading} error={alerts.error?'Falha ao consultar alertas.':undefined} onRetry={coordinator.refresh}
      empty={<EmptyState kind="no-results" icon={Bell} illustration={alertState?"search":"alerts"} title="Nenhum alerta para este filtro." description="A ausência de alertas não garante segurança."/>}
      columns={[
        {key:'date',label:'Data (local)',render:item=>dateTime(item.created_at_utc)},
        {key:'message',label:'Alerta',render:item=>administrative?item.message:'Suspeita de anomalia'},
        {key:'state',label:'Estado',render:item=><StateTag status={item.state} publicView={!administrative}/>},
        {key:'action',label:'Ações',render:item=><ContextMenu label={`Mais ações: alerta ${item.alert_id}`} actions={[
          {id:'view',label:'Visualizar',onSelect:()=>setSelectedAlert(item)},
          ...(onOpenNetwork?[{id:'network',label:administrative?'Ver observação':'Ver rede',onSelect:()=>onOpenNetwork(item.observation_id)}]:[]),
          ...(item.state==='NEW'?[{id:'ack',label:administrative?'Reconhecer':'Marcar como lido',disabled:alerts.loading||busy||coordinator.busy,onSelect:()=>void handleAlert(item,'ACKNOWLEDGED')},
            {id:'dismiss',label:'Dispensar',disabled:alerts.loading||busy||coordinator.busy,onSelect:()=>void handleAlert(item,'DISMISSED')}]:[])
        ]}/>}
      ]}/>
  </section>:null;
  const alertsContent=showAlerts?<Card title="Alertas de anomalia" headingLevel={2} description={administrative?"Observações elegíveis acima do limiar; não confirmam ataques.":"Avisos sobre redes suspeitas. Um aviso não confirma um ataque."}>
      <div className="etd-real-alert-heading">{alertFilter}<RefreshButton label="Atualizar alertas" loading={alerts.loading} onClick={coordinator.refresh} /></div>
      {alerts.loading?<LoadingState message="Consultando alertas…"/>:alerts.error?<Alert tone="danger">Falha ao consultar alertas.</Alert>:alerts.data&&<>
        {alerts.data.items.length?<AlertList administrative={administrative} items={alerts.data.items} busy={busy||coordinator.busy} onHandle={handleAlert} onOpenNetwork={onOpenNetwork} onOpenDetails={workspace?setSelectedAlert:undefined}/>:<EmptyState kind="no-results" icon={Bell} illustration={alertState?"search":"alerts"} title="Nenhum alerta para este filtro." description="A ausência de alertas não garante segurança."/>}
        <Pagination total={alerts.data.total} offset={alertOffset} limit={PAGE} onChange={setAlertOffset}/>
      </>}
    </Card>:null;
  const performanceFilters=<FilterDialog buttonLabel="Plataforma" title="Filtrar desempenho" count={Number(Boolean(platform))} onResetDraft={()=>setPlatformDraft(platform)} onApply={()=>{setPlatform(platformDraft);setPerfOffset(0);}} onClearDraft={()=>setPlatformDraft('')} onClearApplied={()=>{setPlatform('');setPlatformDraft('');setPerfOffset(0);}}><Select label="Plataforma" value={platformDraft} onChange={e=>setPlatformDraft(e.target.value as typeof platform)}>
        <option value="">Todas</option><option value="WINDOWS">Windows</option><option value="LINUX">Linux</option>
      </Select></FilterDialog>;
  const perfContent=showMetrics?<Section title="Desempenho por varredura">
      
      {performance.error&&<Notice kind="error">Falha ao consultar tempos registrados.</Notice>}
      
      <DataTable serverPage pagination={<Pagination total={performance.data?.total??0} offset={perfOffset} limit={PAGE} onChange={setPerfOffset}/>} toolbar toolbarContent={<>{performanceFilters}<RefreshButton label="Atualizar desempenho" loading={performance.loading} onClick={performance.reload}/></>} total={performance.data?.total??0} label="Desempenho por varredura" rows={performanceRows(performance.error?[]:performance.data?.items??[])} columns={workspace?[...performanceColumns,{key:"action",label:"Ação",render:row=><RowViewAction context={`Desempenho ${row.date}`} onSelect={()=>setSelectedPerformance(row)}/>}]:performanceColumns} rowKey={row=>row.id} loading={performance.loading} empty={performance.error?<span/>:<Empty icon={Activity} illustration={platform?"search":"scans"}>Nenhuma varredura instrumentada.</Empty>}/>
      <Dialog open={selectedPerformance!==null} onOpenChange={open=>{if(!open)setSelectedPerformance(null);}} title="Detalhes do desempenho">{selectedPerformance&&<dl className="etd-monitor-details">{performanceColumns.map(col=><Fragment key={col.key}><dt>{col.label}</dt><dd>{col.render(selectedPerformance)}</dd></Fragment>)}</dl>}</Dialog>
    </Section>:null;
  const reportBody=<>
      <form className="etd-remaining-form" onSubmit={exportReport}>
        <Select label="Fonte" value={report.source} onChange={e=>setReport(r=>({...r,source:e.target.value as OperationalReportQuery['source'],status:undefined,date_from:undefined,date_to:undefined}))}>
          <option value="ANALYSES">Análises</option><option value="NETWORKS">Observações Wi-Fi</option><option value="SCANS">Varreduras e métricas</option><option value="SCIENTIFIC">Manifesto científico aprovado</option>
        </Select>
        <Select label="Formato" value={report.format} onChange={e=>setReport(r=>({...r,format:e.target.value as 'CSV'|'PDF'}))}>
          <option value="CSV">CSV</option><option value="PDF">PDF</option>
        </Select>
        {report.source!=='SCIENTIFIC'&&<div className="etd-monitor-form">
          <DatePicker label="Desde (UTC)" value={report.date_from??''} onChange={e=>setReport(r=>({...r,date_from:e.target.value||undefined}))}/>
          <DatePicker label="Até (UTC)" value={report.date_to??''} onChange={e=>setReport(r=>({...r,date_to:e.target.value||undefined}))}/>
          {report.source!=='NETWORKS'&&<Select label="Estado" value={report.status??''} onChange={e=>setReport(r=>({...r,status:e.target.value||undefined}))}>
            <option value="">Todos</option>
            {(report.source==='ANALYSES'?['SEM_ANOMALIA','SUSPEITA','CONTEXTO_INSUFICIENTE','ERRO']:['PENDING','RUNNING','COMPLETED','FAILED','CANCELLED']).map(v=><option key={v} value={v}>{v}</option>)}
          </Select>}
        </div>}
        <Checkbox label="Mascarar SSID e BSSID" checked={report.mask_identifiers} onChange={e=>setReport(r=>({...r,mask_identifiers:e.target.checked,confirm_unmasked:false}))}/>
        {!report.mask_identifiers&&<Checkbox label="Confirmo a exportação de SSID e BSSID sem máscara para uso autorizado" checked={report.confirm_unmasked} onChange={e=>setReport(r=>({...r,confirm_unmasked:e.target.checked}))}/>}
        <FormBottomBar><EtdButton icon={<Download size={20} aria-hidden="true"/>} type="submit" disabled={busy}>Salvar CSV/PDF</EtdButton></FormBottomBar>
      </form>
      <p className="etd-monitor-hint">Os relatórios científicos apresentam somente metadados de um modelo aprovado. Não são produzidas métricas de ataque sem rótulos independentes.</p>
    </>;
  const reportContent=showMetrics?<Section title="Exportar relatório" actions={<InfoDisclosure label="Sobre os relatórios">Os relatórios usam apenas dados locais persistidos. Importações administrativas mantêm exportação própria e autorização remota.</InfoDisclosure>}>{reportBody}</Section>:null;
  const tabs=[...(showAlerts?[{id:'alerts',label:'Alertas',content:alertTable},...(workspace&&typeof window.etd.experimental?.history==='function'?[{id:'experimental',label:'Indícios experimentais',content:<ExperimentalHistory view="alerts" administrative={administrative} refreshSeconds={refreshSeconds} externalRefresh={experimentalRefresh} onLoadingChange={setExperimentalLoading}/>}]:[])]:[]),...(showMetrics?[{id:'metrics',label:'Métricas',content:<>{indicators}{perfContent}</>}]:[])];
  const listContent=<>{!workspace&&<PageHeader {...pageHeader}/>} {header}{workspace?<><WorkspaceTabs featured={pageHeader} onTabChange={setActiveTab} label="Seções de alertas e métricas" disabled={busy||coordinator.busy} tabs={tabs}/>
      {showAlerts&&<Dialog title="Configurar alertas" information="Configure a emissão de alertas e o intervalo mínimo para repetição de um mesmo alerta." open={policyOpen} onOpenChange={open=>{if(!busy&&!coordinator.busy){setPolicyOpen(open);if(!open)setPolicy(null);}}} dismissible={!busy&&!coordinator.busy} size="md" footer={<><EtdButton variant="secondary" disabled={busy||coordinator.busy} onClick={()=>{setPolicy(null);setPolicyOpen(false);}}>Cancelar</EtdButton><EtdButton type="submit" form="etd-alert-policy" disabled={!currentPolicy||busy||coordinator.busy||!!policyData.error||policyData.loading}>Salvar</EtdButton></>}>{policyBody}{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}</Dialog>}
      {showMetrics&&<Dialog title="Exportar relatório" open={reportOpen} onOpenChange={open=>{if(!busy)setReportOpen(open);}} dismissible={!busy} size="lg">{reportBody}{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}</Dialog>}
    </>:<>{indicators}{policyContent}{alertsContent}{perfContent}{reportContent}</>}</>;
  const detailContent=selectedAlert?<Section title="Indícios e orientações"><p>{administrative?selectedAlert.message:'Uma rede apresentou comportamento diferente do esperado.'}</p><p className="etd-monitor-hint">Registro exibido no momento da abertura. Consulte a lista para tratar ou atualizar o alerta.</p><AlertDetailContent alert={selectedAlert} administrative={administrative}/>{onOpenNetwork&&<EtdButton variant="secondary" onClick={()=>onOpenNetwork(selectedAlert.observation_id)}>Ver rede associada</EtdButton>}</Section>:null;
  return <div className="etd-monitor etd-observability"><DetailWorkspace list={listContent} detail={detailContent} label="Detalhes do alerta" detailKey={selectedAlert?.alert_id} onBack={()=>setSelectedAlert(null)}/></div>;
}
