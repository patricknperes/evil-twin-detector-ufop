import { InfoDisclosure } from '../../ui/design-system/overlays';
import { Switch } from '../../ui/design-system/controls';
import { DetailWorkspace, WorkspaceTabs, useWorkspaceEnabled, useRememberedState } from '../../ui/design-system/workspace';
import { Card } from '../../ui/design-system/surfaces';
import { ScanProgress } from '../../ui/design-system/patterns';
import { StatusBadge, OperationNotice } from '../../ui/design-system/feedback';
import { CandidateMonitorPanel } from '../model/CandidateMonitorPanel';
import { ReferenceMonitorPanel } from '../model/ReferenceMonitorPanel';
import { ExperimentalHistory } from '../model/ExperimentalHistory';
import { ExperimentalScanPanel } from '../model/ExperimentalPanels';
import { RefreshButton, Button, BackIconButton } from '../../ui/design-system/actions';
import { Input, Select } from '../../ui/design-system/fields';
import { DataTable, Pagination, TableSearch } from '../../ui/design-system/tables';
import { FilterDialog } from '../../ui/design-system/filters';
import { Dialog } from '../../ui/design-system/overlays';
import { MonitoringSection as Section, MonitoringNotice as Notice, MonitoringEmpty as Empty, MonitoringLoading as LoadingState } from '../../ui/design-system/monitoring';
import { useResource } from '../../shared/hooks/useResource';
import { PAGE_SIZE } from '../../shared/constants/pagination';
import { collectorLabel, permissionLabel } from '../../shared/utils/publicMonitoring';
import { errorMessage } from '../../shared/utils/errorMessage';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { ScanSession } from '@etd/contracts';
import { StateTag } from '../../ui/components/StateTag/StateTag';
import type { NetworkItem, PeriodicSettings, ScannerState, WifiInterface, Page } from '../../../../electron/preload';

import { Radar, X, Save, Settings2, ShieldCheck, Wifi, Timer } from 'lucide-react';
import { scanRows, scanColumns, observedRows, observedColumns } from './scanColumns';
import { ObservationEvidenceTable } from '../model/ObservationEvidenceTable';
import { R13_SCOPE } from '../../shared/utils/r13Decision';
import { R15_SCOPE } from '../../shared/utils/r15Decision';
import { PROTECTION_SCOPE } from '../../shared/utils/wifiProtection';

interface ScanData { scanner: ScannerState; interfaces: WifiInterface[]; interfaceError: string | null; scans: Page<ScanSession> }

export function ScanPage({ refreshSeconds, onOpenNetwork, initialScanId, onClearSelection, administrative = false }: {
  administrative?: boolean;
  refreshSeconds: number; onOpenNetwork: (id: string) => void; initialScanId: string | null; onClearSelection?:()=>void;
}) {
  const workspace=useWorkspaceEnabled();
  const [offset, setOffset] = useRememberedState('offset',0);
  const [scanModal,setScanModal]=useState(false);
  const [periodicModal,setPeriodicModal]=useState(false);
  const [experimentalRevision, setExperimentalRevision] = useState(0);
  const [selectedInterface, setSelectedInterface] = useRememberedState('selected-interface','');
  const [selectedScanId, setSelectedScanIdState] = useRememberedState<string | null>('selected-scan',initialScanId,'entry');
  const [observedOffset,setObservedOffset]=useRememberedState('observed-offset',0,'entry');
  const [observedSearch,setObservedSearch]=useRememberedState('observed-search','','entry');
  const [observedTotal,setObservedTotal]=useState<number|null>(null);
  const [observedSecurity,setObservedSecurity]=useRememberedState('observed-security','','entry');
  const [draftSecurity,setDraftSecurity]=useState('');
  const [detailTab,setDetailTab]=useRememberedState('scan-detail-tab','networks','entry');
  const [experimentalRefresh,setExperimentalRefresh]=useState(0);
  const [experimentalLoading,setExperimentalLoading]=useState(false);
  function setSelectedScanId(id:string|null){setObservedOffset(0);setObservedTotal(null);setObservedSearch('');setObservedSecurity('');setDetailTab('networks');setSelectedScanIdState(id);}
  const [periodic, setPeriodic] = useState<PeriodicSettings>({ enabled: false, interface_id: null, interval_seconds: 180 });
  const periodicLoaded = useRef(false);
  const [busy, setBusy] = useState(false);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [operationSuccess, setOperationSuccess] = useState<string | null>(null);
  const [appliedStatus, setAppliedStatus] = useRememberedState('status','');
  const [scanStatusFilter, setScanStatusFilter] = useState(appliedStatus);
  const [scanSearch,setScanSearch]=useRememberedState('scan-search','');
  const list = useResource<ScanData>(async () => {
    const [scanner, adapterQuery, scans] = await Promise.all([
      window.etd.scannerStatus(), window.etd.wifiInterfaces().then(interfaces => ({ interfaces, interfaceError: null as string | null }))
        .catch(error => ({ interfaces: [] as WifiInterface[], interfaceError: errorMessage(error) })),
      window.etd.uiScans({ limit: PAGE_SIZE, offset, ...(appliedStatus ? { status: appliedStatus } : {}), ...(scanSearch.trim()?{query:scanSearch.trim()}:{}) }),
    ]);
    return { scanner, ...adapterQuery, scans };
  }, [offset, appliedStatus, scanSearch], refreshSeconds);
  const observedQuery = useResource<{scanId:string|null;offset:number;search:string;security:string;page:Page<NetworkItem>}>(async()=>{
    const scanId=selectedScanId;
    const page=scanId?await window.etd.uiNetworks({limit:PAGE_SIZE,offset:observedOffset,scan_id:scanId,...(observedSearch.trim()?{query:observedSearch.trim()}:{}),...(observedSecurity.trim()?{security:observedSecurity.trim()}:{})}):{items:[],total:0,limit:PAGE_SIZE,offset:0};
    return {scanId,offset:observedOffset,search:observedSearch,security:observedSecurity,page};
  },[selectedScanId,observedOffset,observedSearch,observedSecurity],refreshSeconds);
  const observed={...observedQuery,data:observedQuery.data?.scanId===selectedScanId&&observedQuery.data.offset===observedOffset&&observedQuery.data.search===observedSearch&&observedQuery.data.security===observedSecurity?observedQuery.data?.page??null:null};

  useEffect(()=>{if(observed.data&&!observedSearch&&!observedSecurity)setObservedTotal(observed.data.total);},[observed.data,observedSearch,observedSecurity]);
  useEffect(() => {
    if (initialScanId&&initialScanId!==selectedScanId) setSelectedScanId(initialScanId);
  }, [initialScanId]);
  // Keep the visible adapter and the actionable form state synchronized before paint.
  useLayoutEffect(() => {
    if (!list.data) return;
    setSelectedInterface(current => list.data!.interfaces.some(item => item.interface_id === current)
      ? current : list.data!.interfaces[0]?.interface_id ?? '');
    if (!periodicLoaded.current) {
      setPeriodic(list.data.scanner.periodic);
      periodicLoaded.current = true;
    }
  }, [list.data]);

  async function action(task: () => Promise<unknown>, success: string) {
    setBusy(true); setOperationError(null); setOperationSuccess(null);
    try {
      await task();
      setOperationSuccess(success);
      list.reload(); observed.reload();
    } catch (error) {
      setOperationError(errorMessage(error));
    } finally { setBusy(false); }
  }
  async function startScan() {
    if (!selectedInterface) return;
    await action(async () => {
      const started = await window.etd.startScan({ interface_id: selectedInterface });
      setSelectedScanId(started.scan_id);
      setOffset(0);
      setScanModal(false);
    }, 'Varredura solicitada. O resultado será atualizado conforme o coletor responder.');
  }
  function savePeriodic(event: FormEvent) {
    event.preventDefault();
    if(!Number.isInteger(periodic.interval_seconds)||periodic.interval_seconds<120||periodic.interval_seconds>86400||(periodic.enabled&&!selectedInterface))return;
    const value = { ...periodic, interface_id: periodic.enabled ? selectedInterface : null };
    void action(async () => { setPeriodic(await window.etd.configurePeriodic(value)); setPeriodicModal(false); }, 'Configuração periódica salva.');
  }
  const columns = useMemo(() => scanColumns(setSelectedScanId, administrative), [administrative]);
  const observationColumns = useMemo(() => observedColumns(onOpenNetwork, administrative), [onOpenNetwork, administrative]);
  const scanner=list.data?.scanner;
  const collectorStatus=scanner?collectorLabel(scanner.collector_status):'Não consultado';
  const permissionsStatus=scanner?permissionLabel(scanner.permissions_status):'Não consultado';
  const manualActive=Boolean(scanner?.active_scan_id);
  const periodicEnabled=scanner?.periodic.enabled;
  const scanFilters=<FilterDialog count={Number(Boolean(appliedStatus))} onResetDraft={()=>setScanStatusFilter(appliedStatus)} onApply={e=>{e.preventDefault();setOffset(0);setAppliedStatus(scanStatusFilter);}} onClearDraft={()=>setScanStatusFilter('')} onClearApplied={()=>{setScanStatusFilter('');setAppliedStatus('');setOffset(0);}}>
    <Select label="Estado" value={scanStatusFilter} onChange={e=>setScanStatusFilter(e.target.value)}><option value="">Todos</option><option value="COMPLETED">Concluídas</option><option value="RUNNING">Em andamento</option><option value="FAILED">Falhas</option><option value="CANCELLED">Canceladas</option><option value="PENDING">Pendentes</option></Select>
  </FilterDialog>;
  const scanRecords=<Section flat={workspace} title="Registro das varreduras">
    <DataTable serverPage pagination={<Pagination total={list.data?.scans.total??0} offset={offset} limit={PAGE_SIZE} onChange={setOffset}/>} toolbar toolbarContent={<><TableSearch label="Pesquisar varreduras por origem, estado ou data UTC" placeholder="Origem, estado ou data UTC..." value={scanSearch} onSearch={query=>{setOffset(0);setScanSearch(query);}}/>{scanFilters}</>} total={list.data?.scans.total??0} loading={list.loading} rowKey={row=>row.id} label="Registro das varreduras" rows={scanRows(list.error?[]:list.data?.scans.items??[],list.data?.interfaces??[],administrative)} columns={columns} empty={list.error?<span/>:<Empty icon={Radar} illustration={scanSearch.trim()||appliedStatus?"search":"scans"} description="Ajuste o filtro de estado ou solicite uma varredura.">Nenhuma varredura corresponde aos filtros.</Empty>}/>
  </Section>;
  const scanOperations=<>
    {list.loading && <LoadingState message="Consultando coletor…"/>}
    {list.error && <Notice kind="error">{list.error}</Notice>}
    {busy && <LoadingState message="Processando solicitação…"/>}
    {!scanModal&&!periodicModal&&operationError&&<OperationNotice message={operationError} tone="danger"/>}
    <OperationNotice message={operationSuccess}/>
    <Card className="etd-scan-operation-panel">
      <div className="etd-scan-operation-grid">
        <section className="etd-scan-operation-mode" aria-label="Varredura manual">
          <h2 className="etd-card-title etd-scan-operation-title"><Radar size={20} aria-hidden="true"/> Varredura manual</h2>
          <div className="etd-scan-operation-row">
            <dl className="etd-scan-operation-values"><div><dt>Estado</dt><dd><StatusBadge tone={manualActive?'info':'neutral'}>{!scanner?'Estado não consultado':manualActive?'Varredura em andamento':'Aguardando início'}</StatusBadge></dd></div></dl>
            <div className="etd-scan-operation-actions"><Button variant="primary" icon={<Radar size={18} aria-hidden="true"/>} onClick={()=>{setOperationError(null);setScanModal(true);}} disabled={busy}>Nova varredura</Button>
        {manualActive&&<Button variant="secondary" type="button" onClick={() => void action(
          () => window.etd.cancelScan({ scan_id: list.data!.scanner.active_scan_id! }), 'Cancelamento solicitado.',
        )} disabled={busy || !list.data?.scanner.active_scan_id}>Cancelar varredura</Button>}</div>
          </div>
          {scanner?.active_scan_id&&<ScanProgress label="Aguardando conclusão do coletor"/>}
        </section>
        <section className="etd-scan-operation-mode" aria-label={administrative?'Varredura periódica':'Varredura automática'}>
          <h2 className="etd-card-title etd-scan-operation-title"><Timer size={20} aria-hidden="true"/> {administrative?'Varredura periódica':'Varredura automática'}</h2>
          <div className="etd-scan-operation-row">
            <dl className="etd-scan-operation-values"><div><dt>Estado</dt><dd><StatusBadge tone={periodicEnabled?'success':'neutral'}>{scanner?periodicEnabled?'Ativada':'Desativada':'Não consultado'}</StatusBadge></dd></div><div><dt>Intervalo</dt><dd className="etd-scan-operation-interval">{scanner?`${scanner.periodic.interval_seconds} s`:'—'}</dd></div></dl>
            <div className="etd-scan-operation-actions"><Button variant="secondary" aria-label="Configurar varredura automática" icon={<Settings2 size={18} aria-hidden="true"/>} disabled={busy||!list.data} onClick={()=>{if(list.data)setPeriodic(list.data.scanner.periodic);setOperationError(null);setPeriodicModal(true);}}>Configurar</Button></div>
          </div>
        </section>
      </div>
      <div className="etd-scan-operation-health">
        <dl className="etd-scan-operation-statuses" aria-label="Condições do coletor">
          <div><dt><Wifi size={16} aria-hidden="true"/> Coletor</dt><dd><StatusBadge tone={scanner?.collector_status==='READY'?'success':'neutral'}>{collectorStatus}</StatusBadge></dd></div>
          <div><dt><ShieldCheck size={16} aria-hidden="true"/> Permissões</dt><dd><StatusBadge tone={scanner?.permissions_status==='DENIED'?'warning':scanner?.permissions_status==='GRANTED'?'success':'neutral'}>{permissionsStatus}</StatusBadge></dd></div>
        </dl>
        <InfoDisclosure label="Informações do coletor" title="Coletor e permissões">
          <p>Permissões não confirmadas não equivalem a acesso negado ou concedido.</p>
          {administrative&&scanner&&<dl className="etd-monitor-details"><dt>Coletor</dt><dd>{scanner.collector_status} {scanner.collector_reason_code}</dd><dt>Permissões</dt><dd>{scanner.permissions_status} {scanner.permissions_reason_code}</dd></dl>}
        </InfoDisclosure>
      </div>
      {list.data?.interfaceError&&<Notice kind="error">Não foi possível consultar os adaptadores. {list.data.interfaceError}</Notice>}
    </Card>
    <Dialog open={scanModal} onOpenChange={value=>{if(!busy)setScanModal(value);}} title="Nova varredura" size="md" dismissible={!busy} footer={<><Button variant="secondary" disabled={busy} onClick={()=>setScanModal(false)}>Cancelar</Button><Button loading={busy} disabled={!selectedInterface||Boolean(list.data?.scanner.active_scan_id)} onClick={()=>void startScan()}>Iniciar varredura</Button></>}>
        <Select label="Interface Wi-Fi" aria-label="Interface Wi-Fi" value={selectedInterface} onChange={e => setSelectedInterface(e.target.value)} disabled={busy}>
            {(!list.data?.interfaces.length) && <option value="">{list.data?.interfaceError ? 'Consulta indisponível' : list.loading ? 'Consultando interfaces…' : 'Nenhuma interface disponível'}</option>}
            {list.data?.interfaces.map(item => <option key={item.interface_id} value={item.interface_id}>{item.description}{administrative ? ` (${item.state})` : ''}</option>)}
          </Select>
        {operationError&&<Notice kind="error">{operationError}</Notice>}
      </Dialog>
    <Dialog open={periodicModal} onOpenChange={value=>{if(!busy){if(!value&&list.data)setPeriodic(list.data.scanner.periodic);setPeriodicModal(value);}}} title="Configurar varredura automática" information="A frequência real depende das políticas do sistema operacional. Configuração salva localmente." informationLabel="Sobre a varredura automática" className="etd-periodic-dialog" size="md" dismissible={!busy} footer={<><Button variant="secondary" disabled={busy} onClick={()=>{if(list.data)setPeriodic(list.data.scanner.periodic);setPeriodicModal(false);}}>Cancelar</Button><Button variant="primary" icon={<Save size={18} aria-hidden="true"/>} type="submit" form="etd-periodic-form" disabled={busy || (periodic.enabled && !selectedInterface) || !Number.isInteger(periodic.interval_seconds) || periodic.interval_seconds < 120 || periodic.interval_seconds > 86400}>Salvar</Button></>}>
      <form id="etd-periodic-form" className="etd-periodic-form" onSubmit={savePeriodic}>
        <div className="etd-periodic-toggle"><div><strong>Varredura automática</strong><p className="etd-caption">Realizar varreduras em intervalos periódicos.</p></div><Switch label="Ativar" checked={periodic.enabled} onChange={e => setPeriodic(current => ({ ...current, enabled: e.target.checked }))} disabled={busy}/></div>
        <Select label="Adaptador da varredura automática" value={selectedInterface} onChange={e=>setSelectedInterface(e.target.value)} disabled={busy}>{!list.data?.interfaces.length&&<option value="">Nenhuma interface disponível</option>}{list.data?.interfaces.map(item=><option key={item.interface_id} value={item.interface_id}>{item.description}</option>)}</Select>
        <Input disabled={busy} label="Intervalo (segundos)" hint="Intervalo permitido: 120 a 86.400 segundos." type="number" min="120" max="86400" step="1" required value={periodic.interval_seconds}
          onChange={e => setPeriodic(current => ({ ...current, interval_seconds: Number(e.target.value) }))}/>
      </form>
      {operationError&&<Notice kind="error">{operationError}</Notice>}</Dialog>
  </>;
  const listContent=<>
    <WorkspaceTabs featured={{title:"Varreduras",actions:<RefreshButton label="Atualizar" loading={list.loading} onClick={list.reload}/>}} beforeContent={scanOperations} label="Varreduras" tabs={[{id:'records',label:'Registros',content:<>    {scanRecords}
</>},...(administrative&&(typeof window.etd.references?.monitorLatest==='function'||window.etd.experimental?.candidateMonitor)?[{id:'monitor',label:'Acompanhamento',content:<>    {administrative&&(typeof window.etd.references?.monitorLatest==='function'||window.etd.experimental?.candidateMonitor)&&<div className="etd-r2209-adapter"><Select label="Interface Wi-Fi do acompanhamento" value={selectedInterface} onChange={e=>setSelectedInterface(e.target.value)} disabled={busy}>{!list.data?.interfaces.length&&<option value="">Nenhuma interface disponível</option>}{list.data?.interfaces.map(item=><option key={item.interface_id} value={item.interface_id}>{item.description}</option>)}</Select></div>}
    <div className="etd-monitor-panels etd-r2209-monitor-pair">{administrative && selectedInterface && typeof window.etd.references?.monitorLatest === 'function' &&
      <ReferenceMonitorPanel key={`reference-${selectedInterface}`} interfaceId={selectedInterface} monitor={window.etd.references.monitorLatest} onOpenScan={setSelectedScanId} exportSnapshot={window.etd.references.exportMonitorSnapshot}/>}
    {administrative && selectedInterface && window.etd.experimental?.candidateMonitor &&
      <CandidateMonitorPanel key={`candidate-${selectedInterface}`} interfaceId={selectedInterface} actions={window.etd.experimental.candidateMonitor} onOpenScan={setSelectedScanId}/>}</div>
</>}]:[])]} legacy={<>    {administrative&&(typeof window.etd.references?.monitorLatest==='function'||window.etd.experimental?.candidateMonitor)&&<div className="etd-r2209-adapter"><Select label="Interface Wi-Fi do acompanhamento" value={selectedInterface} onChange={e=>setSelectedInterface(e.target.value)} disabled={busy}>{!list.data?.interfaces.length&&<option value="">Nenhuma interface disponível</option>}{list.data?.interfaces.map(item=><option key={item.interface_id} value={item.interface_id}>{item.description}</option>)}</Select></div>}
    {administrative && selectedInterface && typeof window.etd.references?.monitorLatest === 'function' &&
      <ReferenceMonitorPanel key={`reference-${selectedInterface}`} interfaceId={selectedInterface} monitor={window.etd.references.monitorLatest} onOpenScan={setSelectedScanId} exportSnapshot={window.etd.references.exportMonitorSnapshot}/>}
    {administrative && selectedInterface && window.etd.experimental?.candidateMonitor &&
      <CandidateMonitorPanel key={`candidate-${selectedInterface}`} interfaceId={selectedInterface} actions={window.etd.experimental.candidateMonitor} onOpenScan={setSelectedScanId}/>}
    {scanRecords}
</>}/>
  </>;
  const observedControls=<><TableSearch label="Pesquisar redes observadas" placeholder="Pesquisar redes..." value={observedSearch} onSearch={query=>{setObservedOffset(0);setObservedSearch(query);}}/><FilterDialog count={Number(Boolean(observedSecurity))} onResetDraft={()=>setDraftSecurity(observedSecurity)} onApply={e=>{e.preventDefault();setObservedOffset(0);setObservedSecurity(draftSecurity);}} onClearDraft={()=>setDraftSecurity('')} onClearApplied={()=>{setObservedSecurity('');setObservedOffset(0);}}><Input label="Tipo de segurança" maxLength={100} value={draftSecurity} onChange={e=>setDraftSecurity(e.target.value)}/></FilterDialog></>;
  const observedPager=<Pagination total={observed.data?.total??0} offset={observedOffset} limit={PAGE_SIZE} onChange={setObservedOffset} disabled={observed.loading||busy}/>;
  const selectedRecord=list.data?.scans.items.find(scan=>scan.scan_id===selectedScanId);
  const evaluationInformation=<><p>{PROTECTION_SCOPE} {R13_SCOPE} {R15_SCOPE}</p>{administrative&&selectedScanId&&<div className="etd-scan-info-id"><strong>Identificador da varredura</strong><code className="etd-technical etd-monitor-id">{selectedScanId}</code></div>}</>;
  const detailContent=selectedScanId?<>
    {workspace&&operationError&&<OperationNotice message={operationError} tone="danger"/>}
    <WorkspaceTabs key={selectedScanId} onTabChange={setDetailTab} featured={workspace?{title:"Detalhes da varredura",information:evaluationInformation,informationLabel:"Sobre a avaliação",status:selectedRecord?<StateTag status={selectedRecord.status}/>:list.data?.scanner.active_scan_id===selectedScanId?<StatusBadge tone="info">Em andamento</StatusBadge>:undefined,metrics:observedTotal!==null?[{label:"Observações",value:observedTotal}]:[],actions:<>{list.data?.scanner.active_scan_id===selectedScanId&&<Button variant="secondary" disabled={busy} onClick={()=>void action(()=>window.etd.cancelScan({scan_id:selectedScanId}),'Cancelamento solicitado.')}>Cancelar varredura</Button>}<BackIconButton disabled={busy} onClick={()=>{setSelectedScanId(null);onClearSelection?.();}}/><RefreshButton label="Atualizar" loading={detailTab==='experimental'?experimentalLoading:observed.loading} onClick={()=>{if(detailTab==='experimental')setExperimentalRefresh(v=>v+1);else observed.reload();}}/></>}:undefined} label="Detalhes da varredura" tabs={[{id:'networks',label:'Redes observadas',content:<>    <Section flat={workspace} title="Observações da varredura selecionada" actions={!workspace?<InfoDisclosure label="Sobre a avaliação">{evaluationInformation}</InfoDisclosure>:undefined}>
      {!workspace&&<div className="etd-monitor-actions"><Button variant="secondary" icon={<X size={18} aria-hidden="true"/>} type="button" onClick={() => setSelectedScanId(null)}>Fechar</Button></div>}
      {observed.loading && <LoadingState message="Carregando observações…"/>}
      {observed.error && <Notice kind="error">{observed.error}</Notice>}
      {!observed.error && !!observed.data?.items.length && <ObservationEvidenceTable serverPage total={observed.data.total} administrative={administrative} automatic={observed.data.items.some(item=>Boolean(item.correlation))} revision={experimentalRevision}
        toolbarContent={observedControls} pagination={observedPager} label="Observações da varredura selecionada" observations={observed.data.items.map(item=>item.observation)}
        rows={observedRows(observed.data.items)} columns={observationColumns}/>}
      {!observed.data?.items.length&&<DataTable serverPage toolbar toolbarContent={observedControls} pagination={observedPager} label="Observações da varredura selecionada" rows={observedRows([])} rowKey={row=>row.id} columns={observationColumns} loading={observed.loading} empty={observed.error?<span/>:<Empty illustration={observedSearch.trim()||observedSecurity?"search":"networks"} description="A ausência de observações não comprova segurança da rede.">Nenhuma observação registrada neste recorte.</Empty>}/>} 
</Section></>},...(administrative&&window.etd.experimental?[{id:'inference',label:'Inferência experimental',content:<>{administrative && window.etd.experimental && <ExperimentalScanPanel key={selectedScanId} scanId={selectedScanId}
        observations={(observed.data?.items ?? []).map(item => item.observation).filter(item => item.scan_id === selectedScanId)}
        onAnalyzed={()=>setExperimentalRevision(v=>v+1)} maskBssid={true} disabled={observed.loading || Boolean(observed.error) || list.data?.scans.items.find(scan => scan.scan_id === selectedScanId)?.status !== 'COMPLETED'}/>}</>}]:[]),...(typeof window.etd.experimental?.history==='function'?[{id:'experimental',label:'Resultados experimentais',content:<>{typeof window.etd.experimental?.history === 'function' && <ExperimentalHistory key={`${selectedScanId}:${experimentalRevision}`} view="scan" administrative={administrative} scanId={selectedScanId} refreshSeconds={refreshSeconds} externalRefresh={workspace?experimentalRefresh:undefined} onLoadingChange={setExperimentalLoading}/>}</>}]:[])]}/>
    </>:null;
  return <div className="etd-monitor"><DetailWorkspace list={listContent} detail={detailContent} ownHeader detailKey={selectedScanId??undefined} label="Detalhes da varredura" onBack={()=>{setSelectedScanId(null);onClearSelection?.();}} busy={busy}/></div>;
}
