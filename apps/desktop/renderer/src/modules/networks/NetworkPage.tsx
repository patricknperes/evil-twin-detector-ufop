import { ExperimentalHistory } from '../model/ExperimentalHistory';
import { DetailWorkspace, WorkspaceTabs, useWorkspaceEnabled, useRememberedState } from '../../ui/design-system/workspace';
import { DatePicker } from '../../ui/design-system/patterns';
import { RefreshButton, Button, BackIconButton } from '../../ui/design-system/actions';
import { Input, Select, SearchInput } from '../../ui/design-system/fields';
import { DataTable, Pagination, TableSearch } from '../../ui/design-system/tables';
import { FilterDialog, filterCount, useFilters } from '../../ui/design-system/filters';
import { DetailsPanel, RowViewAction } from '../../ui/design-system/overlays';
import { MonitoringHeader as PageHeader, MonitoringSection as Section, MonitoringNotice as Notice, MonitoringEmpty as Empty, MonitoringLoading as LoadingState } from '../../ui/design-system/monitoring';
import { useResource } from '../../shared/hooks/useResource';
import { PAGE_SIZE } from '../../shared/constants/pagination';
import { dateTime, maskedBssid, valueOrDash } from '../../shared/utils/formatters';
import { StateTag } from '../../ui/components/StateTag/StateTag';
import { CorrelationTag } from '../../ui/components/StateTag/CorrelationTag';
import { WifiProtectionTag } from '../../ui/components/StateTag/WifiProtectionTag';
import { historicalContext, IDENTITY_GUIDANCE } from '../../shared/utils/wifiContext';
import { assessWifiProtection, PROTECTION_SCOPE } from '../../shared/utils/wifiProtection';
import { useEffect, useMemo, useState, type FormEvent, useRef } from 'react';
import type { NetworkDetails, NetworkFilters, NetworkItem, Page } from '../../../../electron/preload';

import { Wifi } from 'lucide-react';
import { analysisGuidance, observableReasons } from '../../shared/utils/publicMonitoring';
import { signalLevel, SignalStrength } from '../../ui/components/SignalStrength/SignalStrength';
import { networkRows, networkColumns, historyRows, historyColumnsFor } from './networkColumns';
import { ObservationEvidenceTable } from '../model/ObservationEvidenceTable';
import { R19HistoryPanel } from '../model/R19HistoryPanel';
import { NetworkVerdictPanel } from './NetworkVerdictPanel';
import { networkEvidence } from '../../ui/components/StateTag/NetworkEvidenceIndicators';
import { EvidenceReport } from '../../ui/design-system/EvidenceIndicators';
import { SectionHeader } from '../../ui/design-system/SectionHeader';
import { Card } from '../../ui/design-system/surfaces';
import { StatusBadge } from '../../ui/design-system/feedback';
import { r15Decision } from '../../shared/utils/r15Decision';
import { presentR20 } from '../../shared/utils/r20Presentation';

type Fields = { query: string; security: string; status: string; date_from: string; date_to: string };
const blank: Fields = { query: '', security: '', status: '', date_from: '', date_to: '' };

function NetworkDetailsPanel({ observationId, maskBssid, refreshSeconds, onClose, administrative, onOpenObservation }: {
  administrative: boolean;
  observationId: string; maskBssid: boolean; refreshSeconds: number; onClose: () => void; onOpenObservation:(id:string)=>void;
}) {
  const workspace=useWorkspaceEnabled();
  const [detailTab,setDetailTab]=useState('analysis');
  const [detailRefresh,setDetailRefresh]=useState(0);
  const [detailExperimentalLoading,setDetailExperimentalLoading]=useState(false);
  const details = useResource<NetworkDetails>(() => window.etd.networkDetails({ observation_id: observationId }),
    [observationId], refreshSeconds);
  const context=details.data && !details.error && details.data.observation.observation_id===observationId ? historicalContext(details.data.observation,details.data.matching_observations):null;
  const current=details.data && !details.error && details.data.observation.observation_id===observationId ? details.data:null;
  const canEvidence=Boolean(administrative&&current&&typeof window.etd.experimental?.evidence==='function');
  const analysis=current?<>      {canEvidence?<div className="etd-r20-stack">
        <ObservationEvidenceTable administrative={administrative} allowInference automatic={Boolean(current.correlation)} observations={[current.observation]}
          rows={[{id:current.observation.observation_id}]} columns={[]} label="Evidências da observação"
          renderSummary={(row,busy,failed)=><NetworkVerdictPanel details={current} administrative={administrative} maskBssid={maskBssid} expanded={workspace} row={row} busy={busy} failed={failed}/>}/>
      </div>:<NetworkVerdictPanel details={current} administrative={administrative} maskBssid={maskBssid} expanded={workspace}/>}
</>:null;
  const general=current?<>      <Section title="Rede observada"><dl className="etd-monitor-details">
        <dt>{administrative ? 'SSID' : 'Nome da rede'}</dt><dd>{current.observation.ssid?.trim()||'Oculto'}</dd>
        <dt>BSSID</dt><dd>{maskedBssid(current.observation.bssid, maskBssid)}</dd>
        <dt>Coleta</dt><dd>{dateTime(current.observation.captured_at_utc)}</dd>
        {administrative&&<><dt>Plataforma</dt><dd>{current.observation.platform}</dd><dt>Interface</dt><dd>{current.observation.interface_id}</dd></>}
        <dt>{administrative ? 'RSSI (dBm)' : 'Intensidade do sinal'}</dt><dd>{administrative ? <SignalStrength dbm={current.observation.signal_dbm}/> : signalLevel(current.observation.signal_dbm)}</dd>
        <dt>Canal / frequência</dt><dd>{valueOrDash(current.observation.channel)} / {valueOrDash(current.observation.frequency_mhz)} MHz</dd>
        <dt>Segurança</dt><dd>{valueOrDash(current.observation.security_protocol)} / {valueOrDash(current.observation.authentication_type)}</dd>
        {administrative&&<><dt>Cifra</dt><dd>{valueOrDash(current.observation.cipher)}</dd></>}
        <dt>Conectado</dt><dd>{valueOrDash(current.observation.is_connected)}</dd>
        {administrative&&<><dt>Possível cache</dt><dd>{current.observation.is_cached === null ? 'Não verificado' : valueOrDash(current.observation.is_cached)}</dd>
        {current.observation.raw_metadata?.bss_freshness_evidence === 'BSS_HOST_TIMESTAMP_IN_SCAN_WINDOW' &&
          <><dt>Atualidade da observação</dt><dd>Recepção informada pelo driver dentro da janela da coleta (não comprova contexto atômico).</dd></>}
        {current.observation.raw_metadata?.bss_freshness_evidence === 'BSS_HOST_TIMESTAMP_BEFORE_SCAN' &&
          <><dt>Atualidade da observação</dt><dd>Recepção anterior à solicitação da varredura; possível cache.</dd></>}
        <dt>Versão do coletor</dt><dd>{current.observation.collector_version}</dd>
        <dt>Qualidade</dt><dd>{current.observation.quality_flags.join(', ') || 'Sem sinalizações'}</dd>
        <dt>Atributos indisponíveis</dt><dd>{Object.entries(current.observation.availability_flags).map(([field, reason]) => `${field}: ${reason}`).join('; ') || 'Nenhum'}</dd></>}
      </dl></Section></>:null;
  const protection=current?<>      <Section title="Avaliação de segurança Wi-Fi">
        <WifiProtectionTag assessment={assessWifiProtection(current.observation)}/>
        <p>{assessWifiProtection(current.observation).explanation}</p>
        <p className="etd-monitor-hint">{PROTECTION_SCOPE}</p>
        <p><strong>Identidade da rede:</strong> não verificada pela configuração de segurança.</p>
        {!administrative&&<p className="etd-monitor-hint">O modelo SVM é experimental; seus resultados não estão disponíveis neste perfil.</p>}
        {current.observation.is_cached===null && <p className="etd-monitor-hint">Atualidade não verificada pelo coletor. Faça uma nova varredura se necessário.</p>}
        {current.correlation?<CorrelationTag context={current.correlation} protection={assessWifiProtection(current.observation)} details showTechnical={administrative}/>:context?.changed.length ? <Notice kind="warning">Alteração de configuração observada: {context.changed.join(', ')}. Comparação com registro de {dateTime(context.previousAt)} do mesmo SSID/BSSID e adaptador. Pode ser uma mudança legítima; não confirma ataque.</Notice>
          : context ? <p>Sem diferença nos campos comparáveis do registro anterior ({dateTime(context.previousAt)}). Isso não verifica a identidade do AP.</p>
          : <p>Contexto histórico comparável não disponível nos registros retornados.</p>}
        <p>{IDENTITY_GUIDANCE}</p>
      </Section></>:null;
  const records=current?<>      <Section title="Análises da observação">
        {current.analyses.length === 0 ? <Empty illustration="history">Sem análises registradas para esta observação.</Empty> :
          current.analyses.map(analysis => <article className="etd-monitor-analysis" key={analysis.analysis_id}>
            <p><strong><StateTag status={analysis.status} publicView={!administrative} evidenceCodes={analysis.evidence_codes}/></strong> — {dateTime(analysis.analyzed_at_utc)}</p>
            <p>{administrative ? analysis.explanation : analysisGuidance(analysis.status, analysis.evidence_codes)}</p>
            {!administrative&&observableReasons(analysis.evidence_codes).map(reason=><p key={reason}>{reason}</p>)}
            {administrative&&<dl className="etd-monitor-details">
              <dt>Elegibilidade</dt><dd>{analysis.eligibility}</dd><dt>Escore / limiar</dt><dd>{valueOrDash(analysis.anomaly_score)} / {valueOrDash(analysis.threshold)}</dd>
              <dt>Modelo</dt><dd>{valueOrDash(analysis.model_version)}</dd>
              <dt>Evidências</dt><dd>{analysis.evidence_codes.join(', ') || 'Nenhuma'}</dd>
            </dl>}
          </article>)}
        <p className="etd-monitor-hint">Anomalia estatística não confirma a existência de um Evil Twin.</p>
      </Section></>:null;
  const evidenceReport=current?(()=>{
    const assessed=assessWifiProtection(current.observation);
    const indicators=networkEvidence(assessed,current.correlation);
    const verdict=presentR20(r15Decision(current.correlation,assessed));
    const historical=indicators.find(i=>i.id==='history');
    if(historical&&!current.correlation&&context){historical.status=context.changed.length?'Alterações observadas':'Campos comparáveis consistentes';historical.tone=context.changed.length?'warning':'info';historical.description=`Registro anterior: ${dateTime(context.previousAt)}. ${context.changed.length?context.changed.join(', '):'Sem diferenças nos campos comparados'}. Isso não autentica o AP.`;}
    return <div className="etd-network-report">
      {general}
      <section className="etd-report-section"><SectionHeader title="Evidências identificadas" information={PROTECTION_SCOPE}/><Card className="etd-report-evidence-surface"><EvidenceReport items={indicators}/></Card></section>
      <section className="etd-report-section"><SectionHeader title="Avaliações da observação" information="A avaliação por regras, a correlação observacional e os registros oficiais são distintos. Resultados experimentais ficam na aba correspondente, conforme as permissões."/><Card className="etd-report-evidence-surface"><div className="etd-report-evidence-list"><article className="etd-report-evidence-row"><div className="etd-report-evidence-copy"><strong>Avaliação da proteção Wi-Fi</strong><p>{assessed.explanation}</p></div><StatusBadge tone={assessed.state==='PROTECTED'?'info':assessed.state==='INCONCLUSIVE'?'neutral':'warning'}>{assessed.label}</StatusBadge></article><article className="etd-report-evidence-row"><div className="etd-report-evidence-copy"><strong>Correlação e parecer observacional</strong><p>{verdict.explanation}</p>{current.correlation?<p className="etd-caption">Consulta: {dateTime(current.correlation.evaluated_at_utc)}</p>:<p className="etd-caption">Contexto de correlação não disponível.</p>}</div><StatusBadge tone={verdict.tone}>{verdict.title}</StatusBadge></article></div></Card></section>
      {current.correlation&&<details className="etd-r20-disclosure"><summary>Escopo e metodologia da correlação</summary><CorrelationTag context={current.correlation} protection={assessed} details showTechnical={administrative}/></details>}
      {records}
      <section className="etd-report-section"><SectionHeader title="Orientações ao usuário"/><Card><p>{r15Decision(current.correlation,assessed).guidance}</p><p>{IDENTITY_GUIDANCE}</p></Card></section>
    </div>;
  })():null;
  const research=current?<>      {canEvidence && !details.loading && <R19HistoryPanel key={JSON.stringify([observationId,...current.matching_observations.map(o=>o.observation_id)])} details={current}/>}
</>:null;
  const history=current?<>      <Section title="Histórico do mesmo SSID e BSSID">
        {current.matching_observations.length === 0 ? <Empty illustration="history">Nenhuma outra observação com o mesmo par SSID/BSSID.</Empty>
          : <DataTable toolbar rowKey={row => row.id} label="Histórico do mesmo SSID e BSSID" rows={historyRows(current.matching_observations)} columns={workspace?[...historyColumnsFor(administrative),{key:"action",label:"Ações",render:(row:ReturnType<typeof historyRows>[number])=><RowViewAction context={`Análises de ${row.captured}`} onSelect={()=>onOpenObservation(row.id)}/>}]:historyColumnsFor(administrative)}/>}
        <p className="etd-monitor-hint">Até 20 outros registros do mesmo identificador; SSIDs iguais com BSSIDs distintos não são tratados automaticamente como uma mesma rede. Selecione uma observação para consultar as análises registradas para ela.</p>
      </Section></>:null;
  return <div className="etd-monitor">
    {(!workspace||!current)&&<PageHeader title="Detalhes da observação" actions={<BackIconButton onClick={onClose}/>}/>}
    {details.loading && <LoadingState message="Carregando detalhes…"/>}
    {details.error && <Notice kind="error">{details.error}</Notice>}
    {current && <>
      <WorkspaceTabs onTabChange={setDetailTab} featured={workspace?{title:"Detalhes da observação",actions:<><BackIconButton onClick={onClose}/><RefreshButton label="Atualizar" loading={detailTab==='experimental'?detailExperimentalLoading:details.loading} onClick={()=>detailTab==='experimental'?setDetailRefresh(v=>v+1):details.reload()}/></>,metrics:[{label:administrative?"RSSI":"Intensidade do sinal",value:administrative?(current.observation.signal_dbm==null?"—":`${current.observation.signal_dbm} dBm`):signalLevel(current.observation.signal_dbm)},...(administrative?[{label:"Canal",value:valueOrDash(current.observation.channel)}]:[])]}:undefined} label="Detalhes da rede" tabs={[{id:'analysis',label:'Visão geral',content:analysis},{id:'general',label:'Dados e evidências',content:evidenceReport},{id:'history',label:'Histórico',content:<>{research}{history}</>},...(workspace&&typeof window.etd.experimental?.history==='function'?[{id:'experimental',label:'Resultados experimentais',content:<ExperimentalHistory key={observationId} view="networks" observationId={observationId} administrative={administrative} refreshSeconds={refreshSeconds} externalRefresh={detailRefresh} onLoadingChange={setDetailExperimentalLoading}/>}]:[])]} legacy={<>{analysis}{research}<details className="etd-r20-disclosure"><summary>Dados da varredura e características técnicas</summary>{general}</details><details className="etd-r20-disclosure"><summary>Avaliação de segurança Wi-Fi — detalhes</summary>{protection}</details><details className="etd-r20-disclosure"><summary>Registros da análise oficial</summary>{records}</details><details className="etd-r20-disclosure"><summary>Histórico de observações anteriores</summary>{history}</details></>}/>
    </>}
  </div>;
}

export function NetworkPage({ refreshSeconds, maskBssid, selectedId, onClearSelection, onOpenObservation, administrative = false }: {
  administrative?: boolean;
  refreshSeconds: number; maskBssid: boolean; selectedId: string | null; onClearSelection: () => void; onOpenObservation?:(id:string)=>void;
}) {
  const workspace=useWorkspaceEnabled();
  const [activeTab,setActiveTab]=useState('observations');
  const [experimentalRefresh,setExperimentalRefresh]=useState(0);
  const [experimentalLoading,setExperimentalLoading]=useState(false);
  const {draft,setDraft,applied,setApplied} = useFilters<Fields>(blank,'network-filters');
  const [offset, setOffset] = useRememberedState('offset',0);
  const [openId, setOpenId] = useRememberedState<string | null>('selected-network',selectedId,'entry');
  const previousSelected=useRef(selectedId);
  useEffect(() => { if (selectedId!==previousSelected.current){previousSelected.current=selectedId;if(selectedId)setOpenId(selectedId);} }, [selectedId]);
  const list = useResource<Page<NetworkItem>>(() => {
    const filters: NetworkFilters = { limit: PAGE_SIZE, offset };
    (Object.keys(applied) as Array<keyof Fields>).forEach(key => { if (applied[key]) filters[key] = applied[key]; });
    return window.etd.uiNetworks(filters);
  }, [offset, applied], refreshSeconds);
  function apply(event: FormEvent) { event.preventDefault(); setOffset(0); setApplied({ ...draft, query:workspace?applied.query:draft.query }); }
  function clear() { setDraft(blank); setApplied(blank); setOffset(0); }
  function closeDetails() { setOpenId(null); onClearSelection(); }
  const columns = useMemo(() => networkColumns(setOpenId, administrative).filter(c=>administrative||c.key!=='channel'), [administrative]);

  const tableFilters=<FilterDialog count={filterCount(workspace?{...applied,query:""}:applied)} onResetDraft={()=>setDraft(applied)} onApply={apply} onClearDraft={()=>setDraft(workspace?{...blank,query:applied.query}:blank)} onClearApplied={clear}>
      {!workspace&&<SearchInput label={administrative ? "SSID ou BSSID" : "Nome da rede ou identificador"} maxLength={128} value={draft.query} onChange={e => setDraft(d => ({ ...d, query: e.target.value }))}/>}
      <Input label={administrative ? "Segurança (valor exato)" : "Tipo de segurança"} maxLength={100} value={draft.security} onChange={e => setDraft(d => ({ ...d, security: e.target.value }))}/>
      <Select label="Estado da análise oficial" value={draft.status} onChange={e => setDraft(d => ({ ...d, status: e.target.value }))}>
        <option value="">Todos</option><option value="SEM_ANOMALIA">Sem anomalia</option><option value="SUSPEITA">Suspeita</option>
        <option value="CONTEXTO_INSUFICIENTE">Inconclusivo</option><option value="ERRO">Erro</option><option value="SEM_ANALISE">Não analisado</option>
      </Select>
      <DatePicker label="Desde (UTC)"  value={draft.date_from} max={draft.date_to || undefined} onChange={e => setDraft(d => ({ ...d, date_from: e.target.value }))}/>
      <DatePicker label="Até (UTC)"  value={draft.date_to} min={draft.date_from || undefined} onChange={e => setDraft(d => ({ ...d, date_to: e.target.value }))}/>
    </FilterDialog>;
  const tableActions=<>{workspace&&<TableSearch label={administrative?"SSID ou BSSID":"Nome da rede ou identificador"} placeholder="Pesquisar redes..." value={applied.query} onSearch={query=>{setOffset(0);setApplied(old=>({...old,query}));}}/>}{tableFilters}</>;
  const records=<><Section flat={workspace} title="Observações">
      
      {list.loading && <LoadingState message="Carregando redes…"/>}
      {list.error && <Notice kind="error">{list.error}</Notice>}
      
      {!list.error && !!list.data?.items.length ? <ObservationEvidenceTable serverPage total={list.data.total} pagination={<Pagination total={list.data.total} offset={offset} limit={PAGE_SIZE} onChange={setOffset}/>} toolbarContent={tableActions} administrative={administrative} automatic={list.data.items.some(item=>Boolean(item.correlation))} label="Observações de redes"
        observations={list.data.items.map(item=>item.observation)} rows={networkRows(list.data.items, maskBssid)} columns={columns}/> : <DataTable serverPage toolbar toolbarContent={tableActions} label="Observações de redes" rows={networkRows([],maskBssid)} rowKey={row=>row.id} columns={columns} loading={list.loading} empty={list.error?<span/>:<Empty icon={Wifi} illustration={filterCount(applied)>0?"search":"networks"} description="Ajuste os filtros ou consulte os registros após uma varredura.">Nenhuma observação corresponde aos filtros.</Empty>}/> }
    </Section>
  </>;
  const listContent=<><WorkspaceTabs onTabChange={setActiveTab} featured={{title:"Redes observadas",actions:<RefreshButton label="Atualizar" loading={activeTab==='experimental'?experimentalLoading:list.loading} onClick={()=>activeTab==='experimental'?setExperimentalRefresh(v=>v+1):list.reload()}/> ,information:"Indícios não confirmam ataques nem garantem segurança. O filtro de estado usa a análise oficial."}} label="Redes observadas" tabs={[{id:'observations',label:'Observações',content:records},...(workspace&&typeof window.etd.experimental?.history==='function'?[{id:'experimental',label:'Resultados experimentais',content:<ExperimentalHistory view="networks" administrative={administrative} refreshSeconds={refreshSeconds} externalRefresh={experimentalRefresh} onLoadingChange={setExperimentalLoading}/>}]:[])]}/></>;
  const detailContent=openId?<NetworkDetailsPanel key={openId} administrative={administrative} observationId={openId} onClose={closeDetails} onOpenObservation={onOpenObservation??setOpenId} maskBssid={maskBssid} refreshSeconds={refreshSeconds}/>:null;
  return <div className="etd-monitor"><DetailWorkspace list={listContent} detail={detailContent} legacyDetail={<DetailsPanel open={Boolean(openId)} onOpenChange={value=>{if(!value)closeDetails();}} title="Detalhes da rede" size="lg">{detailContent}</DetailsPanel>} label="Detalhes da rede" detailKey={openId??undefined} ownHeader onBack={closeDetails}/></div>;
}
