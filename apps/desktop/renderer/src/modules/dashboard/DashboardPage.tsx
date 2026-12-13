import { ExperimentalHistory } from '../model/ExperimentalHistory';
import { WorkspaceTabs, useWorkspaceEnabled } from '../../ui/design-system/workspace';
import { useMemo, useState } from 'react';
import { Activity, Clock, ChartNoAxesCombined, CircleHelp, CircleX, History, Radar, TriangleAlert, Wifi, RadioTower, ShieldCheck, type LucideIcon } from 'lucide-react';
import type { ScanSession } from '@etd/contracts';
import type { ExperimentalActions } from '../../../../electron/experimental-ipc';
import type { DashboardSummary, ModelState, ScannerState, WifiInterface, Page } from '../../../../electron/preload';
import { collectorLabel, sourceLabel } from '../../shared/utils/publicMonitoring';
import { dateTime } from '../../shared/utils/formatters';
import { useResource } from '../../shared/hooks/useResource';
import { SectionHeader } from '../../ui/design-system/SectionHeader';
import { RefreshButton, Button, NavigationLink } from '../../ui/design-system/actions';
import { RowViewAction, InfoDisclosure, InfoTooltip } from '../../ui/design-system/overlays';
import { Card, MetricCard, EmptyState } from '../../ui/design-system/surfaces';
import { Alert, StatusBadge, ContextualAlerts, type Tone } from '../../ui/design-system/feedback';
import { LoadingPanel, Skeleton } from '../../ui/design-system/loading';
import { DistributionChart } from '../../ui/design-system/DistributionChart';
import { dashboardDistributions, validCount } from './dashboardMetrics';

interface DashboardData { summary: DashboardSummary; scanner: ScannerState; model: ModelState; }
const RECENT_LIMIT = 5;
const count = (value: number) => validCount(value) ? value.toLocaleString('pt-BR') : '—';
const scanStates: Record<string, { label: string; tone: Tone }> = {
  COMPLETED: {label:'Concluída',tone:'success'}, FAILED:{label:'Falhou',tone:'danger'},
  RUNNING:{label:'Em andamento',tone:'info'}, CANCELLED:{label:'Cancelada',tone:'neutral'}, PENDING:{label:'Pendente',tone:'neutral'},
};
function ScanBadge({status}: {status:string}) {
  const state = Object.hasOwn(scanStates,status) ? scanStates[status] : {label:status || 'Não informado',tone:'neutral' as const};
  return <StatusBadge tone={state.tone}>{state.label}</StatusBadge>;
}
/** Five recent records, using the existing navigation callbacks and authorized adapter names. */
function RecentActivityCards({items,interfaceName,onOpen}:{items:readonly ScanSession[];interfaceName?:(id:string)=>string;onOpen?:(id:string)=>void}) {
  return <ul className="etd-recent-grid" aria-label="Varreduras recentes">{items.slice(0,RECENT_LIMIT).map(scan=>{
    const timestamp=dateTime(scan.requested_at_utc);
    const Origin=scan.source==='MANUAL'?Radar:Clock;
    const adapter=interfaceName?.(scan.interface_id);
    return <li className="etd-recent-card" key={scan.scan_id}>
      <div className="etd-recent-head"><span className="etd-recent-icon"><Origin size={20} aria-hidden="true"/></span><strong>{sourceLabel(scan.source)}</strong>{onOpen&&<RowViewAction context={`Detalhes da varredura ${timestamp}`} onSelect={()=>onOpen(scan.scan_id)}/>}</div>
      <strong className="etd-recent-time" title={timestamp}>{timestamp}</strong>
      {adapter&&<span className="etd-recent-adapter" title={adapter}><Wifi size={16} aria-hidden="true"/><span>{adapter}</span></span>}
      {interfaceName&&scan.error_code&&<p className="etd-caption etd-recent-error">{scan.error_code}</p>}
      <div className="etd-recent-footer"><ScanBadge status={scan.status}/></div>
    </li>;
  })}</ul>;
}
function OperationStatus({icon:Icon,label,status,tone='neutral',hint,detail}:{icon:LucideIcon;label:string;status:string;tone?:Tone;hint:string;detail?:string}) {
  return <article className="etd-card etd-operation-status">
    <div className="etd-operation-status-head"><Icon size={18} aria-hidden="true"/><h3>{label}</h3>{detail&&<InfoDisclosure label={`Informações: ${label}`}>{detail}</InfoDisclosure>}</div>
    <div className={`etd-operation-state etd-tone-${tone}`}><span className="etd-operation-state-dot" aria-hidden="true"/><strong>{status}</strong></div>
    <p className="etd-caption">{hint}</p>
  </article>;
}
export function DashboardPage({ refreshSeconds, openScan, openHistory, openModel, openScanDetails, administrative = false }: {
  refreshSeconds: number; openScan: () => void; openHistory: () => void; openModel?: () => void; administrative?: boolean;
  openScanDetails?: (id: string) => void;
}) {
  const workspace=useWorkspaceEnabled();
  const [tab,setTab]=useState('overview');
  const [experimentalRefresh,setExperimentalRefresh]=useState(0);
  const [historyLoading,setHistoryLoading]=useState(false);
  const experimentalTab=workspace&&typeof window.etd.experimental?.history==='function'?[{id:'experimental',label:'Resultados experimentais',content:<ExperimentalHistory key={administrative?'admin':'user'} view="dashboard" administrative={administrative} refreshSeconds={refreshSeconds} externalRefresh={experimentalRefresh} onLoadingChange={setHistoryLoading}/>}]:[];
  const result = useResource<DashboardData>(async () => {
    const [summary, scanner, model] = await Promise.all([
      window.etd.dashboard(), window.etd.scannerStatus(), administrative ? window.etd.modelState() : window.etd.runtimeStatus().then(status => ({available:status.model_available,reason_code:null,model_id:null,model_version:null,feature_schema_version:null,artifact_sha256:null,threshold:null})),
    ]);
    return { summary, scanner, model };
  }, [administrative], refreshSeconds);
  const experimental = useResource<Awaited<ReturnType<ExperimentalActions['runtime']>>>(async () => typeof window.etd.experimental?.runtime === 'function' ? window.etd.experimental.runtime() : null, [], refreshSeconds);
  const experimentalActive = experimental.data?.available === true && experimental.data.automatic;
  const adapters = useResource<WifiInterface[]>(async () => administrative ? window.etd.wifiInterfaces() : [], [administrative], refreshSeconds);
  const recent = useResource<Page<ScanSession>>(async () => window.etd.uiScans({ limit: RECENT_LIMIT, offset: 0 }), [], refreshSeconds);
  const distribution = useMemo(() => result.data ? dashboardDistributions(result.data.summary) : null, [result.data]);
  const reload = () => { if(workspace&&tab==='experimental'){setExperimentalRefresh(v=>v+1);return;} result.reload(); adapters.reload(); recent.reload(); experimental.reload(); };
  const interfaceName = (id: string) => adapters.data?.find(item => item.interface_id === id)?.description ?? id;
  const summary = result.data?.summary;
  const featuredCounts=Boolean(workspace&&summary&&!result.loading&&!result.error);
  const scanner = result.data?.scanner;
  const model = result.data?.model;
  if (!administrative) return <div className="etd-dashboard">
    <WorkspaceTabs onTabChange={setTab} featured={{title:"Visão geral",actions:<RefreshButton label="Atualizar" onClick={reload} loading={tab==='experimental'?historyLoading:result.loading}/>}} label="Visão geral" tabs={[{id:'overview',label:'Resumo',content:<><Card className="etd-scan-operation-panel">
      {result.loading ? <LoadingPanel label="Consultando monitoramento…"/> : result.error ? <Alert tone="danger">Não foi possível atualizar o estado do monitoramento. Tente novamente.</Alert> : scanner && model && <>
      <div className="etd-scan-operation-grid">
        <section className="etd-scan-operation-mode"><h2 className="etd-card-title etd-scan-operation-title"><Radar size={20}/> Varreduras</h2><div className="etd-scan-operation-row"><dl className="etd-scan-operation-values"><div><dt>Estado atual</dt><dd><StatusBadge tone={scanner.active_scan_id?'info':'neutral'}>{scanner.active_scan_id?'Em andamento':'Aguardando início'}</StatusBadge></dd></div></dl><Button onClick={openScan}>Ir para varreduras</Button></div></section>
        <section className="etd-scan-operation-mode"><h2 className="etd-card-title etd-scan-operation-title"><Clock size={20}/> Monitoramento automático</h2><div className="etd-scan-operation-row"><dl className="etd-scan-operation-values"><div><dt>Estado atual</dt><dd><StatusBadge tone={scanner.periodic.enabled?'success':'neutral'}>{scanner.periodic.enabled?'Ativado':'Desativado'}</StatusBadge></dd></div></dl><NavigationLink label="Ver histórico" onClick={openHistory}/></div></section>
      </div><div className="etd-scan-operation-health"><dl className="etd-scan-operation-statuses"><div><dt>Wi-Fi</dt><dd><StatusBadge tone={scanner.collector_status==='READY'?'success':'neutral'}>{collectorLabel(scanner.collector_status)}</StatusBadge></dd></div><div><dt>Avaliação por regras</dt><dd><StatusBadge>Disponível</StatusBadge></dd></div><div><dt>Modelo oficial</dt><dd><StatusBadge tone={model.available?'neutral':'warning'}>{model.available?'Disponível':'Indisponível'}</StatusBadge></dd></div></dl><InfoTooltip label="Limitações da avaliação" text={`A avaliação por regras da configuração Wi-Fi está disponível em Redes e Varreduras. ${model.available?'O modelo oficial está disponível.':'O modelo oficial não está ativo.'} ${experimentalActive?'Monitoramento experimental ativo para APs autorizados. Não substitui a análise oficial. ':''}A criptografia não garante a segurança da rede. A ausência de suspeitas não garante a segurança de uma rede. Os resultados não confirmam ataques nem garantem a segurança da rede.`}/></div></>}
    </Card>
    {summary && !result.error && !result.loading && <section aria-label="Resumo do monitoramento" className="etd-dashboard-metrics">
      <MetricCard icon={Radar} label="Varreduras" value={count(summary.scans_total)}/>
      <MetricCard icon={Wifi} label="Redes observadas" value={count(summary.observations_total)} hint="Registros, não redes únicas"/>
      <MetricCard icon={TriangleAlert} label="Suspeitas registradas" value={count(summary.suspicion_total)} hint="Não confirma ataques"/>
    </section>}
    <Card className="etd-recent-section" headingLevel={2} title="Atividade recente" description="Últimas varreduras registradas neste dispositivo.">
      {recent.loading ? <LoadingPanel label="Consultando atividade…"/> : recent.error ? <Alert tone="danger">Não foi possível consultar a atividade recente.</Alert> : recent.data && (recent.data.items.length ? <RecentActivityCards items={recent.data.items} onOpen={openScanDetails}/> : <EmptyState kind="initial" icon={Activity} title="Nenhuma atividade recente." description="Inicie uma varredura para consultar os resultados."/>)}
    </Card>
    </>},...experimentalTab]}/>
  </div>;
  return <div className="etd-dashboard">
    <WorkspaceTabs onTabChange={setTab} featured={{title:"Dashboard",metrics:featuredCounts&&summary?[{label:"Varreduras",value:count(summary.scans_total)},{label:"Observações (registros)",value:count(summary.observations_total)},{label:"Análises",value:count(summary.analyses_total)}]:[],actions:<RefreshButton label="Atualizar" onClick={reload} loading={tab==='experimental'?historyLoading:result.loading}/>}} beforeContent={<>{result.loading && <><LoadingPanel label="Consultando indicadores…"/><div className="etd-dashboard-metrics" aria-hidden="true">{Array.from({length:6},(_,i)=><div className="etd-card" key={i}><Skeleton width="65%"/><Skeleton width="35%" height={36} className="etd-dashboard-skeleton-value"/></div>)}</div></>}
    {result.error && <Alert tone="danger" title="Não foi possível atualizar os indicadores">{result.error}{result.data && ' — Últimos dados disponíveis; atualização não confirmada.'}</Alert>}
    {summary && <>
      <section aria-label="Indicadores registrados" className="etd-dashboard-metrics">
        {!featuredCounts&&<><MetricCard icon={Radar} label="Varreduras" value={count(summary.scans_total)} hint="Registros locais"/>
        <MetricCard icon={Wifi} label="Observações" value={count(summary.observations_total)} hint="Não equivale a redes únicas"/>
        <MetricCard icon={ChartNoAxesCombined} label="Análises" value={count(summary.analyses_total)} hint="Resultados registrados"/></>}
        <MetricCard icon={TriangleAlert} label="Suspeitas registradas" value={count(summary.suspicion_total)} hint="Não confirma ataques"/>
        <MetricCard icon={CircleHelp} label="Inconclusivas" value={count(summary.inconclusive_total)} hint="Contexto ou resultado inconclusivo"/>
        <MetricCard icon={CircleX} label="Varreduras com falha" value={count(summary.failed_scans)} hint="Falhas registradas"/>
      </section>
      {![summary.scans_total,summary.observations_total,summary.analyses_total,summary.suspicion_total,summary.inconclusive_total,summary.failed_scans].every(validCount) && <Alert tone="warning">Alguns indicadores estão indisponíveis por contagens inválidas.</Alert>}
    </>}</>} label="Dashboard" tabs={[{id:'overview',label:'Resumo',content:<>    <Card className="etd-recent-section" headingLevel={2} title="Atividade recente" description={`Até ${RECENT_LIMIT} varreduras mais recentes.`} actions={<NavigationLink label="Ver histórico completo" onClick={openHistory}/>}>
      {recent.loading && <LoadingPanel label="Consultando atividade…"/>}
      {recent.error && <Alert tone="danger">{recent.error}{recent.data && ' — Última lista disponível.'}</Alert>}
      {recent.data && (recent.data.items.length ? <RecentActivityCards items={recent.data.items} interfaceName={interfaceName} onOpen={openScanDetails}/> : <EmptyState kind="initial" icon={Activity} title="Nenhuma atividade recente." description="As varreduras registradas aparecerão aqui."/>)}
    </Card>
</>},{id:'operation',label:'Operação',content:<>    <section className="etd-operation-section" aria-label="Operação">
      <SectionHeader title="Operação" information="Monitoramento local e ações rápidas. A coleta, a avaliação por regras e o modelo científico oficial são mecanismos distintos. Resultados experimentais não substituem análises oficiais nem confirmam ataques."/>
      {scanner && model ? <>
        <div className="etd-operation-status-grid">
          <OperationStatus icon={RadioTower} label="Coletor" status={scanner.collector_status==='READY'?'Pronto':collectorLabel(scanner.collector_status)} tone={scanner.collector_status==='READY'?'success':'warning'} hint={scanner.collector_reason_code?'Consulte o motivo informado.':'Sem bloqueio informado'} detail={[scanner.collector_status,scanner.collector_reason_code].filter(Boolean).join(' · ')}/>
          <OperationStatus icon={Radar} label="Varredura atual" status={scanner.active_scan_id?'Em andamento':'Inativa'} tone={scanner.active_scan_id?'info':'neutral'} hint={scanner.active_scan_id?'Coleta em execução.':'Nenhuma execução em andamento.'}/>
          <OperationStatus icon={Clock} label="Varredura periódica" status={scanner.periodic.enabled?'Ativa':'Desativada'} tone={scanner.periodic.enabled?'info':'neutral'} hint={`Intervalo: ${scanner.periodic.interval_seconds} s`}/>
          <OperationStatus icon={ShieldCheck} label="Modelo científico oficial" status={model.available?'Disponível':'Indisponível'} tone={model.available?'neutral':'warning'} hint={model.available?'Análise disponível.':'Avaliação por regras disponível.'} detail={model.available?[model.model_id,model.model_version].filter(Boolean).join(' — '):model.reason_code??'Sem modelo aprovado'}/>
        </div>
      </> : <p className="etd-dashboard-muted">{result.loading?'Consultando estado operacional…':'Estado operacional indisponível.'}</p>}
      <div className="etd-operation-quick"><h3>Ações rápidas</h3><div className="etd-dashboard-actions">{experimentalActive&&<ContextualAlerts items={[{id:"operation-experimental",title:"Monitoramento experimental",message:"Monitoramento experimental ativo; não confirma ataque.",tone:"warning"}]}/>}<Button onClick={openScan} icon={<Radar size={20} aria-hidden="true"/>}>Ir para varreduras</Button><Button variant="secondary" onClick={openHistory} icon={<History size={20} aria-hidden="true"/>}>Ver histórico</Button>{openModel&&<NavigationLink label="Ver modelo" onClick={openModel}/>}</div></div>
    </section>
    <div className="etd-dashboard-panels etd-operation-panels">
      <Card headingLevel={2} title="Adaptadores Wi-Fi" actions={<InfoDisclosure label="Informações: Adaptadores Wi-Fi">Interfaces retornadas pelo serviço local. O estado do rádio não comprova a segurança da conexão.</InfoDisclosure>}>
        {adapters.loading && <LoadingPanel label="Consultando adaptadores…"/>}
        {adapters.error && <Alert tone="danger">{adapters.error}{adapters.data && ' — Última lista disponível.'}</Alert>}
        {adapters.data && (adapters.data.length ? <ul className="etd-dashboard-list etd-operation-adapters">{adapters.data.map(item => <li key={item.interface_id}><span className="etd-operation-icon"><Wifi size={20} aria-hidden="true"/></span><div className="etd-dashboard-list-main"><strong title={item.description}>{item.description}</strong><span className="etd-caption">Estado: {item.state}</span></div><StatusBadge tone={item.radio_enabled===true?'success':'neutral'}>{item.radio_enabled===null?'Não informado':item.radio_enabled?'Rádio ativo':'Rádio desativado'}</StatusBadge></li>)}</ul> : <EmptyState kind="no-results" icon={Wifi} title="Nenhum adaptador disponível." description="O serviço não retornou interfaces Wi-Fi."/>)}
      </Card>
      <Card headingLevel={2} title="Última varredura" actions={summary?.last_scan&&openScanDetails?<RowViewAction context="Última varredura" onSelect={()=>{if(summary.last_scan)openScanDetails(summary.last_scan.scan_id);}}/>:undefined}>
        {summary ? (!summary.last_scan ? <EmptyState kind="initial" icon={Radar} title="Nenhuma varredura registrada." description="A última varredura registrada aparecerá aqui."/> : <div className="etd-operation-last-scan"><div className="etd-operation-last-head"><span className="etd-operation-icon"><Radar size={20} aria-hidden="true"/></span><strong>{dateTime(summary.last_scan.requested_at_utc)}</strong><ScanBadge status={summary.last_scan.status}/></div><dl className="etd-dashboard-details">
          <dt>Interface</dt><dd>{interfaceName(summary.last_scan.interface_id)}</dd>
          <dt>Erro</dt><dd>{summary.last_scan.error_code ?? '—'}</dd>
        </dl></div>) : <p className="etd-dashboard-muted">{result.loading?'Consultando última varredura…':'Dados da última varredura indisponíveis.'}</p>}
      </Card>
    </div>
</>},{id:'indicators',label:'Distribuições',content:<>    {summary && distribution && <div className="etd-dashboard-panels etd-r2303-distributions">
      <Card headingLevel={2} title="Distribuição das varreduras" description="Contagem por estado registrado.">
        {validCount(summary.scans_total) && distribution.scans.every(item=>validCount(item.value)) ? <DistributionChart data={distribution.scans} label="Contagens por estado de varredura"/> : <Alert tone="warning">Contagens inconsistentes; gráfico indisponível.</Alert>}
        <p className="etd-caption">Outros estados incluem varreduras pendentes, em andamento ou canceladas.</p>
      </Card>
      <Card headingLevel={2} title="Distribuição das análises" description="Contagem por resultado registrado.">
        {validCount(summary.analyses_total) && distribution.analyses.every(item=>validCount(item.value)) ? <DistributionChart data={distribution.analyses} label="Contagens por resultado de análise"/> : <Alert tone="warning">Contagens inconsistentes; gráfico indisponível.</Alert>}
        <p className="etd-caption">Outros resultados podem incluir erros e resultados sem anomalia. Não representam redes comprovadamente seguras.</p>
      </Card>
    </div>}
</>},...experimentalTab]}/>
  </div>;
}
