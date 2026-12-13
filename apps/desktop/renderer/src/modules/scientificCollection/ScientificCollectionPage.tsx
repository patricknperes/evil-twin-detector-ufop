import { RowViewAction, InfoDisclosure } from '../../ui/design-system/overlays';
import { DetailWorkspace, WorkspaceTabs, useWorkspaceEnabled } from '../../ui/design-system/workspace';
import { DataTable, Pagination, ToolbarCriterion, TableSearch, TableToolbar } from '../../ui/design-system/tables';
import { FormBottomBar } from '../../ui/design-system/patterns';
import { OperationNotice, StatusBadge } from '../../ui/design-system/feedback';
import { Database, Radio, Plus, Play, Square, Eye, History } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { ScientificSession } from '../../../../electron/scientific-ipc';
import { RefreshButton, Button, FloatingAddButton, BackIconButton } from '../../ui/design-system/actions';
import { Input, Select, Textarea } from '../../ui/design-system/fields';
import { Checkbox } from '../../ui/design-system/controls';
import { InfoModalButton } from '../../ui/design-system/InfoModalButton';
import { FilterDialog } from '../../ui/design-system/filters';
import { Dialog } from '../../ui/design-system/overlays';
import { MonitoringHeader as PageHeader, MonitoringSection as Section, MonitoringNotice as Notice, MonitoringEmpty as Empty, MonitoringLoading as LoadingState } from '../../ui/design-system/monitoring';
import { StateTag } from '../../ui/components/StateTag/StateTag';
import { dateTime } from '../../shared/utils/formatters';
import { errorMessage } from '../../shared/utils/errorMessage';
import { useResource } from '../../shared/hooks/useResource';
import { SessionProgress } from './SessionProgress';
import { SessionExport, canExportSession } from './SessionExport';
import type { Purpose } from '../laboratory/flow';

const purposeLabel = (purpose: ScientificSession['purpose']) => ({
  PILOT: 'Piloto', NORMAL_CAMPAIGN: 'Campanha normal (não verificada)',
  CONTROLLED_LAB: 'Laboratório controlado (sem rótulos)', LEGACY_UNCLASSIFIED: 'Legado sem classificação',
})[purpose] ?? 'Legado sem classificação';

function FormDialog({open,onClose,title,description,busy,error,children}: {open:boolean;onClose:()=>void;title:string;description:string;busy:boolean;error:string;children:ReactNode}) {
  return <Dialog open={open} onOpenChange={value=>{if(!value&&!busy)onClose();}} title={title} description={description} dismissible={!busy}>
    {open && <div className="etd-science-dialog-content" aria-busy={busy}>{error && <Notice kind="error">{error}</Notice>}{children}</div>}
  </Dialog>;
}
export function ScientificCollectionPage({ refreshSeconds, authorizationOnly = false, integrated = false, refreshRevision=0, onUseSession, onFlowBusyChange }: { refreshSeconds: number; authorizationOnly?: boolean; integrated?:boolean;refreshRevision?:number; onUseSession?:(digest:string,purpose:Purpose)=>void; onFlowBusyChange?:(busy:boolean)=>void }) {
  const workspace=useWorkspaceEnabled();
  const [environmentBusy,setEnvironmentBusy]=useState(false);
  const environments = useResource(() => window.etd.science.list(), [refreshRevision], refreshSeconds);
  const [selected, setSelected] = useState('');
  const [showEnvironment, setShowEnvironment] = useState(false);
  const creating = useRef(false);
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useLayoutEffect(()=>{onFlowBusyChange?.(busy||environmentBusy);return ()=>onFlowBusyChange?.(false);},[busy,environmentBusy,onFlowBusyChange]);
  useEffect(() => {
    if (workspace || !environments.data) return;
    setSelected(previous => environments.data!.items.some(e => e.environment_id === previous)
      ? previous : environments.data!.active_environment_id ?? environments.data!.items[0]?.environment_id ?? '');
  }, [environments.data,workspace]);
  async function create(event: FormEvent) {
    event.preventDefault(); if (creating.current || !/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(code.trim().toUpperCase()) || !description.trim()) return;
    creating.current = true; setBusy(true); setError('');
    try {
      const env = await window.etd.science.createEnvironment({ code: code.trim().toUpperCase(), description });
      setSelected(env.environment_id); setCode(''); setDescription(''); setShowEnvironment(false); environments.reload();
    } catch (e) { setError(errorMessage(e)); } finally { creating.current = false; setBusy(false); }
  }
  const collectionInfo=authorizationOnly ? "Nesta instalação, somente o cadastro de ambientes e APs autorizados está disponível. Sessões científicas, exportações de coletas, treinamento e publicação permanecem bloqueados. Este cadastro não cria referência confiável nem aprova o modelo." : "Registro experimental local. Normalidade não verificada; treinamento científico bloqueado. O cadastro não cria referência confiável nem aprova o modelo. Para exportar, inicie o aplicativo com a mesma chave privada ETD_DATASET_PSEUDONYM_KEY em todas as coletas.";
  const requirements=<InfoModalButton title="Preparação de datasets e requisitos científicos" label="Requisitos científicos"><p>As sessões exportadas são insumos privados; a exportação não autoriza treinamento.</p><ol className="etd-research-steps"><li>Exportar sessões elegíveis com a chave original, preservando os relatórios de integridade.</li><li>Preparar uma coleção privada com <code>scripts/science_collection_cli.py</code>, sem misturar campanhas sem revisão.</li><li>Revisar qualidade, independência física, grupos e manifesto. A aprovação externa é obrigatória.</li><li>Treinar e avaliar somente após atender aos requisitos científicos, com ferramentas autorizadas.</li></ol><p className="etd-monitor-hint">Consulte Datasets, Treinamento e Avaliação para as etapas disponíveis. A coleta não aprova datasets nem libera modelos.</p></InfoModalButton>;
  const listContent=<>{!integrated&&<PageHeader title={authorizationOnly ? "APs autorizados" : "Coleta científica"} 
      information={<>{collectionInfo} Coletas anteriores em JSONL não são importadas automaticamente.</>} status={<StatusBadge tone="warning">{authorizationOnly?"Sessões e exportações bloqueadas":"Treinamento bloqueado"}</StatusBadge>} actions={!workspace||!environments.data?.items.length?<RefreshButton label="Atualizar ambientes" loading={environments.loading} onClick={environments.reload}/>:undefined}/>}
    {environments.loading && <LoadingState message="Consultando ambientes…"/>}

    {environments.error && <Notice kind="error">{environments.error}</Notice>}
    <OperationNotice message={!showEnvironment?error:null} tone="danger"/>
    <Section title="Ambientes experimentais" flat={workspace}>
      <FloatingAddButton aria-label="Novo ambiente" disabled={busy} onClick={()=>{setError('');setShowEnvironment(true);}}>Novo ambiente</FloatingAddButton>
      <FormDialog open={showEnvironment} onClose={()=>{setShowEnvironment(false);setCode('');setDescription('');setError('');}} title="Novo ambiente experimental" description="Registre as condições do ambiente autorizado." busy={busy} error={error}>
      <form className="etd-science-form" onSubmit={create}><fieldset disabled={busy} className="etd-science-fieldset"><div className="etd-science-fields">
        <Input label="Código do ambiente" data-etd-autofocus required maxLength={64} pattern={"[A-Za-z0-9][A-Za-z0-9_\\-]{0,63}"} value={code} onChange={e => setCode(e.target.value)} placeholder="LAB_CELULAR_02"/>
        <Textarea label="Descrição do ambiente" required maxLength={1000} value={description} onChange={e => setDescription(e.target.value)} placeholder="Condições e local experimental (sem endereço)" rows={3}/>
        </div><FormBottomBar><Button variant="primary" icon={<Plus size={20} aria-hidden="true"/>} type="submit" loading={busy} disabled={busy || !code.trim() || !description.trim()}>Cadastrar ambiente</Button></FormBottomBar>
      </fieldset></form></FormDialog>
      {environments.data?.items.length ? (workspace ? <DataTable toolbar toolbarContent={<>{!authorizationOnly&&<ToolbarCriterion>{requirements}</ToolbarCriterion>}{!integrated&&<RefreshButton label="Atualizar ambientes" loading={environments.loading} onClick={environments.reload}/>}</>} label="Ambientes experimentais" rowKey={env=>env.environment_id} rows={environments.data.items} columns={[{key:'code',label:'Ambiente',render:env=>env.code},{key:'description',label:'Descrição',render:env=>env.description},{key:'active',label:'Sessão',render:env=>env.environment_id===environments.data?.active_environment_id?'Ativa':'—'},{key:'action',label:'Ação',render:env=><RowViewAction context={`Visualizar ambiente ${env.code}`} disabled={busy} onSelect={()=>setSelected(env.environment_id)}/>}]}/> : <Select label="Ambiente selecionado" value={selected} onChange={e => setSelected(e.target.value)}>
        {environments.data.items.map(e => <option key={e.environment_id} value={e.environment_id}>{e.code}</option>)}
      </Select>) : environments.data && !environments.loading && !environments.error && <><Empty icon={Database} illustration="search">Nenhum ambiente cadastrado.</Empty>{!authorizationOnly&&requirements}</>}
      {environments.data?.active_environment_id && environments.data.active_environment_id !== selected &&
        <Button variant="secondary" type="button" onClick={() => setSelected(environments.data!.active_environment_id!)}>Abrir ambiente com sessão ativa</Button>}
    </Section>

  </>;
  const detailContent=selected?<><EnvironmentWorkspace key={selected} environmentId={selected} refreshSeconds={refreshSeconds}
      activeEnvironmentId={environments.error ? undefined : environments.data?.active_environment_id} refreshList={environments.reload} authorizationOnly={authorizationOnly} onUseSession={!authorizationOnly?onUseSession:undefined} onBusyChange={setEnvironmentBusy} onBack={()=>setSelected('')}/></>:null;
  return <div className="etd-monitor etd-science"><DetailWorkspace list={listContent} detail={detailContent} label="Detalhes do ambiente" detailKey={selected||undefined} ownHeader onBack={()=>setSelected('')} busy={busy||environmentBusy}/></div>;
}

function EnvironmentWorkspace({ environmentId, refreshSeconds, activeEnvironmentId, refreshList, authorizationOnly, onUseSession, onBusyChange, onBack }: {
  environmentId: string; refreshSeconds: number; activeEnvironmentId: string | null | undefined; refreshList: () => void; authorizationOnly: boolean; onUseSession?:(digest:string,purpose:Purpose)=>void; onBusyChange: (busy:boolean)=>void; onBack:()=>void;
}) {
  const workspace=useWorkspaceEnabled();
  const details = useResource(() => window.etd.science.details({ environment_id: environmentId }), [environmentId], refreshSeconds);
  const collector = useResource(async () => ({ interfaces: await window.etd.wifiInterfaces(), periodic: await window.etd.getPeriodic() }), [], refreshSeconds);
  const [sessionDetail,setSessionDetail]=useState('');const [historySearch,setHistorySearch]=useState('');const [historyFilter,setHistoryFilter]=useState('');const [historyDraft,setHistoryDraft]=useState('');const [historyOffset,setHistoryOffset]=useState(0);const [historyLimit,setHistoryLimit]=useState(12);
  const [apLabel, setApLabel] = useState('');
  const [ssid, setSsid] = useState('');
  const [bssid, setBssid] = useState('');
  const [authorizationNote, setAuthorizationNote] = useState('');
  const [authorized, setAuthorized] = useState(false);
  const [apId, setApId] = useState('');
  const [label, setLabel] = useState('');
  const [purpose, setPurpose] = useState<'PILOT'|'NORMAL_CAMPAIGN'|'CONTROLLED_LAB'>('PILOT');
  const [condition, setCondition] = useState('');
  const [interfaceId, setInterfaceId] = useState('');
  const [target, setTarget] = useState(10);
  const [interval, setInterval] = useState(120);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  useLayoutEffect(()=>{onBusyChange(busy);return ()=>onBusyChange(false);},[busy,onBusyChange]);
  const [showAP, setShowAP] = useState(false);
  const [showSession, setShowSession] = useState(false);
  const acting = useRef(false);
  const [exported, setExported] = useState<Record<string, Awaited<ReturnType<typeof window.etd.science.exportSession>>>>({});
  const active = details.data?.sessions.find(s => s.status === 'ACTIVE');
  const periodic = collector.data?.periodic;
  useEffect(() => {
    if (details.data) setApId(value => details.data!.access_points.some(ap => ap.ap_id === value) ? value : details.data!.access_points[0]?.ap_id ?? '');
  }, [details.data]);
  useEffect(() => {
    if (collector.data) setInterfaceId(value => collector.data!.interfaces.some(i => i.interface_id === value) ? value : collector.data!.interfaces[0]?.interface_id ?? '');
  }, [collector.data]);
  useEffect(() => { setConfirm(false); }, [active?.session_id, active?.progress.total_scans, active?.progress.completed_scans, active?.progress.pending_scans, periodic?.enabled]);
  useEffect(() => { if (active || activeEnvironmentId) setShowSession(false); }, [active?.session_id, activeEnvironmentId]);
  async function action(fn: () => Promise<unknown>, message: string) {
    if (acting.current) return;
    acting.current = true; setBusy(true); setError(''); setSuccess('');
    try { await fn(); if (message) setSuccess(message); details.reload(); collector.reload(); refreshList(); }
    catch (e) { setError(errorMessage(e)); } finally { acting.current = false; setBusy(false); }
  }
  function createAP(event: FormEvent) {
    event.preventDefault(); if (!authorized || !details.data || details.error || !apLabel.trim() || !ssid || !authorizationNote.trim() || !/^(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(bssid.trim())) return;
    void action(async () => {
      const ap = await window.etd.science.createAP({ environment_id: environmentId, ap: {
        label: apLabel, ssid, bssid: bssid.trim(), authorization_note: authorizationNote, operator_authorized: true,
      }});
      setApId(ap.ap_id); setApLabel(''); setSsid(''); setBssid(''); setAuthorizationNote(''); setAuthorized(false); setShowAP(false);
    }, 'AP registrado como declaração do operador, sem aprovação científica.');
  }
  function start(event: FormEvent) {
    event.preventDefault();
    if (activeEnvironmentId !== null || active || !details.data || details.error || collector.error || !periodic || periodic.enabled || !apId || !interfaceId || !label.trim() || !condition.trim() || !Number.isInteger(target) || target < 1 || target > 1000 || !Number.isInteger(interval) || interval < 120 || interval > 86400) return;
    void action(async () => {
      await window.etd.science.startSession({ environment_id: environmentId, session: { ap_id: apId, label, condition, purpose, interface_id: interfaceId, target_scans: target, planned_interval_seconds: interval } });
      setLabel(''); setCondition(''); setPurpose('PILOT'); setShowSession(false);
    }, 'Sessão registrada. Ative a coleta periódica quando estiver pronto.');
  }
  function close(session: ScientificSession, state: 'FINISHED' | 'CANCELLED') {
    if (!confirm || !periodic || periodic.enabled || session.progress.pending_scans > 0 || details.error || collector.error) return;
    void action(() => window.etd.science.closeSession({ session_id: session.session_id, action: state, confirm: true }),
      'Sessão encerrada. Contagens e identificadores de origem registrados; nenhum dado foi aprovado.');
  }
  const historyRows=(details.data?.sessions??[]).filter(s=>s.status!=='ACTIVE'&&(!historyFilter||(historyFilter==='EXPORTED'?s.export_state?.status==='EXPORTED':s.status===historyFilter))&&(s.label+' '+(details.data?.access_points.find(ap=>ap.ap_id===s.ap_id)?.ssid??'')).toLocaleLowerCase().includes(historySearch.toLocaleLowerCase()));
  const visibleOffset=Math.min(historyOffset,Math.max(0,Math.floor((historyRows.length-1)/historyLimit)*historyLimit));
  const historical=details.data?.sessions.find(s=>s.session_id===sessionDetail&&s.status!=='ACTIVE');
  const sessionDetails=historical?((s:ScientificSession)=><article className="etd-science-session" aria-label={`Detalhes da sessão ${s.label}`}>
        <div className="etd-science-heading"><h3 className="etd-science-subtitle">{s.label}</h3><StateTag status={s.status}/></div>
        <p>Finalidade: {purposeLabel(s.purpose)}</p>
        <p>{s.condition} · {details.data!.access_points.find(ap => ap.ap_id === s.ap_id)?.label} · Intervalo planejado: {s.planned_interval_seconds} s</p>
        <p>BSSID mascarado do AP alvo: <code>{details.data!.access_points.find(ap => ap.ap_id === s.ap_id)?.masked_bssid ?? '—'}</code></p>
        <p>Início: {dateTime(s.started_at_utc)} · Encerramento: {s.ended_at_utc ? dateTime(s.ended_at_utc) : '—'}</p>
        {s.status !== 'ACTIVE' && <SessionProgress session={s}/>}
        <SessionExport session={s} onUseSession={onUseSession} receipt={exported[s.session_id]} busy={busy} stale={!!details.error} onExport={()=>{
          if (!canExportSession(s,exported[s.session_id]) || details.error) return;
          void action(async () => {
            const result = await window.etd.science.exportSession({ session_id: s.session_id, confirm: true });
            setExported(previous => ({ ...previous, [s.session_id]: result }));
            setSuccess(`Exportação privada: ${result.file_path} — ${result.records} registros — SHA-256 ${result.sha256}`);
          }, '');
        }}/>

      </article>)(historical):sessionDetail?<div className="etd-lab23-stack">{details.loading?<LoadingState message="Consultando detalhes da sessão…"/>:details.error?<Notice kind="error">{details.error}</Notice>:<Notice kind="warning">Sessão indisponível neste ambiente.</Notice>}</div>:null;
  const environmentContent=<>
    {details.loading && <LoadingState message="Consultando sessões…"/>}
    {collector.loading && <LoadingState message="Consultando adaptadores e coleta periódica…"/>}
    {details.error && <Notice kind="error">{details.error}</Notice>}
    {collector.error && <Notice kind="error">Não foi possível consultar o coletor: {collector.error}</Notice>}
    <WorkspaceTabs featured={workspace?{title:details.data?.environment.code??"Detalhes do ambiente",eyebrow:"Ambiente experimental",actions:<BackIconButton disabled={busy} onClick={onBack}/>,tabActions:details.data?<InfoModalButton iconOnly title="Sobre o ambiente"><div className="etd-lab23-stack"><h3>{details.data.environment.code}</h3><p>{details.data.environment.description}</p><p>APs autorizados: {details.data.access_points.length}</p><p className="etd-caption">O cadastro não equivale à validação científica nem autentica o AP. Consulte as sessões autorizadas e preserve a chave privada original para exportação.</p></div></InfoModalButton>:undefined,metrics:details.data&&!details.error?[{label:"APs autorizados",value:details.data.access_points.length}]:[]}:undefined} label="Ambiente experimental" initial={!authorizationOnly&&activeEnvironmentId===environmentId?'sessions':'aps'} disabled={busy} tabs={[{id:'aps',label:'APs autorizados',content:<Section flat={workspace} title={details.data?.environment.code ?? 'Ambiente'}>
      {!workspace&&details.data && <p>{details.data.environment.description}</p>}
      <h3 className="etd-science-subtitle">Pontos de acesso declarados</h3>
      {details.data?.access_points.length ? <DataTable toolbar label="Pontos de acesso declarados" rows={details.data.access_points} rowKey={ap=>ap.ap_id} columns={[{key:'label',label:'Identificação',render:ap=>ap.label},{key:'ssid',label:'SSID',render:ap=>ap.ssid},{key:'bssid',label:'BSSID mascarado',technical:true,render:ap=>ap.masked_bssid},{key:'authorization',label:'Autorização declarada',required:true,render:ap=>ap.authorization_note}]}/> : details.data && !details.loading && !details.error && <Empty icon={Radio} illustration="search">Nenhum AP registrado.</Empty>}
      <FloatingAddButton aria-label="Cadastrar AP" disabled={busy || !details.data || !!details.error} onClick={()=>{setError('');setShowAP(true);}}>Cadastrar AP</FloatingAddButton>
      <FormDialog open={showAP} onClose={()=>{setShowAP(false);setApLabel('');setSsid('');setBssid('');setAuthorizationNote('');setAuthorized(false);setError('');}} title="Cadastrar ponto de acesso" description="Declare um AP que você tem autorização para observar." busy={busy} error={error}>
      <form className="etd-science-form" onSubmit={createAP}><fieldset disabled={busy} className="etd-science-fieldset">
        <div className="etd-science-fields">
          <Input label="Identificação do AP" data-etd-autofocus required maxLength={100} value={apLabel} onChange={e => setApLabel(e.target.value)} placeholder="Roteador ou hotspot"/>
          <Input label="SSID exato" required maxLength={256} value={ssid} onChange={e => setSsid(e.target.value)}/>
          <Input label="BSSID exato" required maxLength={17} pattern="(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}" value={bssid} onChange={e => setBssid(e.target.value)} placeholder="00:00:00:00:00:00"/>
        </div>
        <Textarea label="Evidência declarada de autorização" required maxLength={1000} value={authorizationNote} onChange={e => setAuthorizationNote(e.target.value)} placeholder="Como foi confirmada a permissão de coleta?"/>
        <Checkbox required checked={authorized} onChange={e => setAuthorized(e.target.checked)} label="Declaro que possuo autorização para observar este AP."/>
        <Button variant="primary" type="submit" loading={busy} disabled={busy || !authorized || !!details.error}>Salvar AP declarado</Button>
      </fieldset></form></FormDialog>
    </Section>},...(!authorizationOnly?[{id:'sessions',label:'Sessões',content:<>{details.data && !active && <div className="etd-r2302-session-config">
      {activeEnvironmentId && <Notice kind="warning">Já existe uma sessão ativa neste perfil. Encerre-a antes de criar outra.</Notice>}
      {periodic?.enabled && <Notice kind="warning">A coleta periódica já está ligada. Desligue-a primeiro em Varreduras.</Notice>}
      {(!apId || !interfaceId) && <p className="etd-monitor-hint">Cadastre um AP e disponibilize um adaptador Wi-Fi para iniciar uma sessão.</p>}
      <FloatingAddButton aria-label="Configurar sessão" disabled={busy || activeEnvironmentId !== null || !!details.error || !!collector.error || !apId || !interfaceId || !periodic || periodic.enabled} onClick={()=>{setError('');setShowSession(true);}}>Configurar sessão</FloatingAddButton>
      <FormDialog open={showSession} onClose={()=>{setShowSession(false);setLabel('');setCondition('');setPurpose('PILOT');setError('');}} title="Nova sessão científica" description="Defina os parâmetros planejados de coleta." busy={busy} error={error}>
      <form className="etd-science-form" onSubmit={start}><fieldset disabled={busy} className="etd-science-fieldset">
        <div className="etd-science-fields">
          <Select label="AP alvo" data-etd-autofocus required value={apId} onChange={e => setApId(e.target.value)}><option value="">Selecione</option>{details.data.access_points.map(ap => <option key={ap.ap_id} value={ap.ap_id}>{ap.label} — {ap.masked_bssid}</option>)}</Select>
          <Select label="Finalidade da sessão" required value={purpose} onChange={e => setPurpose(e.target.value as typeof purpose)}><option value="PILOT">Piloto (excluído do dataset)</option><option value="NORMAL_CAMPAIGN">Campanha normal (não verificada)</option><option value="CONTROLLED_LAB">Laboratório controlado (sem rótulos)</option></Select>
          <Input label="Nome da sessão" required maxLength={100} value={label} onChange={e => setLabel(e.target.value)} placeholder="Sessão A"/>
          <Select label="Adaptador Wi-Fi" required value={interfaceId} onChange={e => setInterfaceId(e.target.value)}><option value="">Selecione</option>{collector.data?.interfaces.map(i => <option key={i.interface_id} value={i.interface_id}>{i.description}</option>)}</Select>
          <Input label="Intervalo planejado (segundos)" hint="120 a 86.400 s" type="number" required min={120} max={86400} step={1} value={interval} onChange={e => setInterval(Number(e.target.value))}/>
          <Input label="Meta de varreduras" hint="1 a 1.000 varreduras" type="number" required min={1} max={1000} step={1} value={target} onChange={e => setTarget(Number(e.target.value))}/>
        </div>
        <Textarea label="Condição experimental" required maxLength={1000} value={condition} onChange={e => setCondition(e.target.value)} placeholder="Distância, obstáculos e posição do dispositivo"/>
        <p className="etd-monitor-hint">Somente varreduras periódicas do adaptador escolhido, solicitadas após o início da sessão, serão contabilizadas. A meta não encerra a coleta automaticamente. Sessões permanecem registradas após reiniciar o serviço; verifique as condições antes de retomar.</p>
        {periodic?.enabled && <Notice kind="warning">A coleta periódica já está ligada. Para delimitar uma sessão nova, desligue-a primeiro em Varreduras.</Notice>}
        <Button variant="primary" icon={<Play size={20} aria-hidden="true"/>} type="submit" loading={busy} disabled={busy || !!details.error || !!collector.error || activeEnvironmentId !== null || !apId || !interfaceId || !label.trim() || !condition.trim() || !periodic || periodic.enabled}>Iniciar sessão</Button>
      </fieldset></form></FormDialog>
    </div>}
    {active && <Section title={`Sessão ativa — ${active.label}`}>
      <p>Finalidade: {purposeLabel(active.purpose)}</p>
      <SessionProgress session={active}/>
      <p className="etd-monitor-hint">A contagem usa o BSSID registrado. Outro BSSID com o mesmo SSID não será aceito automaticamente. Em caso de troca, documente a alteração e inicie outra sessão com o AP correspondente.</p>
      <div className="etd-monitor-actions">
        <span>Intervalo planejado: {active.planned_interval_seconds} s</span>
        <Button variant="primary" icon={<Play size={20} aria-hidden="true"/>} type="button" disabled={busy || !!details.error || !!collector.error || !periodic || periodic.enabled} onClick={() => void action(() => window.etd.configurePeriodic({ enabled: true, interface_id: active.interface_id, interval_seconds: active.planned_interval_seconds }), 'Coleta periódica ativada.')}>Ativar coleta periódica</Button>
        <Button variant="secondary" icon={<Square size={20} aria-hidden="true"/>} type="button" disabled={busy || !!details.error || !!collector.error || !periodic?.enabled || periodic.interface_id !== active.interface_id} onClick={() => void action(() => window.etd.configurePeriodic({ enabled: false, interface_id: null, interval_seconds: periodic!.interval_seconds }), 'Coleta periódica desativada. Aguarde a varredura atual terminar.')}>Desativar coleta periódica</Button>
        <RefreshButton label="Atualizar sessão" type="button" onClick={() => { details.reload(); collector.reload(); }} />
      </div>
      {periodic?.enabled && periodic.interface_id === active.interface_id && periodic.interval_seconds !== active.planned_interval_seconds && <Notice kind="warning">O intervalo atual difere do planejado. Documente esta alteração; os horários reais permanecem no histórico.</Notice>}
      <p>Coletor periódico: {!periodic ? 'Não consultado' : !periodic.enabled ? 'Desativado' : periodic.interface_id === active.interface_id ? 'Ativo no adaptador desta sessão' : 'Ativo em outro adaptador (ajuste em Varreduras)'}.</p>
      <Checkbox checked={confirm} disabled={busy} onChange={e => setConfirm(e.target.checked)} label="Confirmo o encerramento com as contagens apresentadas, mesmo se a meta não foi atingida."/>
      <div className="etd-monitor-actions">
        <Button variant="secondary" type="button" disabled={busy || !!details.error || !!collector.error || !confirm || !periodic || periodic.enabled || active.progress.pending_scans > 0} onClick={() => close(active, 'FINISHED')}>Encerrar sessão</Button>
        <Button variant="danger" type="button" disabled={busy || !!details.error || !!collector.error || !confirm || !periodic || periodic.enabled || active.progress.pending_scans > 0} onClick={() => close(active, 'CANCELLED')}>Cancelar sessão</Button>
      </div>
    </Section>}
    <div className="etd-r2302-history"><h2 className="etd-card-title etd-r2303-history-title">Histórico de sessões</h2><TableToolbar actions={<><TableSearch label="Pesquisar sessões" placeholder="Pesquisar sessões..." value={historySearch} onSearch={value=>{setHistoryOffset(0);setHistorySearch(value);}}/><FilterDialog count={historyFilter?1:0} title="Filtrar sessões" onResetDraft={()=>setHistoryDraft(historyFilter)} onClearDraft={()=>setHistoryDraft('')} onClearApplied={()=>{setHistoryOffset(0);setHistoryFilter('');}} onApply={e=>{e.preventDefault();setHistoryOffset(0);setHistoryFilter(historyDraft);}}><Select label="Estado" value={historyDraft} onChange={e=>setHistoryDraft(e.target.value)}><option value="">Todas</option><option value="FINISHED">Encerradas</option><option value="CANCELLED">Canceladas</option><option value="EXPORTED">Exportação verificada</option></Select></FilterDialog></>}/>
      {!historyRows.length?<Empty icon={History} illustration="experimental">Nenhuma sessão neste recorte.</Empty>:<div className="etd-r2302-session-grid">{historyRows.slice(visibleOffset,visibleOffset+historyLimit).map(s=><article key={s.session_id} className="etd-card etd-r2302-session-card"><div className="etd-science-heading"><History size={20}/><StateTag status={s.status}/></div><strong>{s.label}</strong><span className="etd-caption">{details.data?.access_points.find(ap=>ap.ap_id===s.ap_id)?.ssid??'—'} · {dateTime(s.started_at_utc)}</span><div className="etd-r2302-summary-grid"><div><span className="etd-caption">Varreduras</span><strong>{s.progress.completed_scans} / {s.target_scans}</strong></div><div><span className="etd-caption">AP alvo</span><strong>{s.progress.matched_scans}</strong></div></div><progress className="etd-progress" max={100} value={Math.min(100,s.target_scans?100*s.progress.completed_scans/s.target_scans:0)} aria-label="Progresso da meta"/><p className="etd-caption">{s.export_state?.status==='EXPORTED'?'Exportação verificada':'Exportação não verificada'}</p><Button variant="secondary" onClick={()=>setSessionDetail(s.session_id)}>Visualizar sessão</Button></article>)}</div>}
      {historyRows.length>historyLimit&&<Pagination total={historyRows.length} offset={visibleOffset} limit={historyLimit} limits={[12,24,36]} onChange={setHistoryOffset} onLimitChange={limit=>{setHistoryLimit(limit);setHistoryOffset(0);}}/>}
    </div></>}]:[])]}/>
  </>;
  return <>
    <OperationNotice message={!showAP&&!showSession?error:null} tone="danger"/>
    <OperationNotice message={success}/>
    <DetailWorkspace list={environmentContent} detail={sessionDetails} label="Detalhes da sessão" detailKey={sessionDetail||undefined} onBack={()=>setSessionDetail('')} busy={busy}/>
  </>;
}
