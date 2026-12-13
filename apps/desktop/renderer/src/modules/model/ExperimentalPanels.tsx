import { InfoModalButton } from '../../ui/design-system/InfoModalButton';
import { InfoDisclosure } from '../../ui/design-system/overlays';
import { StatusBadge } from '../../ui/design-system/feedback';
import { Checkbox } from '../../ui/design-system/controls';
import { Radar, ScanSearch, Brain, Activity, Wifi, RefreshCw, Cpu, AlertTriangle } from 'lucide-react';
import { ContextualAlerts } from '../../ui/design-system/feedback';
import { ReferenceComparisonPanel } from './ReferenceComparisonPanel';
import { useEffect, useRef, useState } from 'react';
import type { WifiObservation } from '@etd/contracts';
import type { ExperimentalActions } from '../../../../electron/experimental-ipc';
import { Button } from '../../ui/design-system/actions';
import { Select } from '../../ui/design-system/fields';
import { DataTable, type Column } from '../../ui/design-system/tables';
import { MonitoringSection, MonitoringNotice, MonitoringLoading } from '../../ui/design-system/monitoring';
import { errorMessage } from '../../shared/utils/errorMessage';
import { maskedBssid } from '../../shared/utils/formatters';

type Status = Awaited<ReturnType<ExperimentalActions['status']>>;
type Analysis = Awaited<ReturnType<ExperimentalActions['analyze']>>;
const DISCLAIMER = 'Uso experimental administrativo. Os resultados não confirmam ataques ou segurança da rede e não integram o histórico ou os alertas oficiais.';

/** Model lifecycle is controlled by the API, never by the renderer. */
export function ExperimentalModelPanel({refreshRevision=0}:{refreshRevision?:number}={}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [automatic, setAutomatic] = useState<boolean | null>(null);
  const [publication, setPublication] = useState<Awaited<ReturnType<ExperimentalActions['publication']>> | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    let live = true;
    void window.etd.experimental.status().then(value => { if (live) setStatus(value); })
      .catch(e => { if (live) setError(errorMessage(e)); })
      .finally(() => { if (live) setBusy(false); });
    if (window.etd.experimental.autoStatus) void window.etd.experimental.autoStatus().then(value => { if (live) setAutomatic(value.enabled); }).catch(e => { if (live) setError(errorMessage(e)); });
    if (typeof window.etd.experimental.publication === 'function') void window.etd.experimental.publication().then(value=>{if(live)setPublication(value);}).catch(e=>{if(live)setError(errorMessage(e));});
    return () => { live = false; mounted.current = false; };
  }, []);
  async function change(operation: 'status' | 'load' | 'unload') {
    if (busy) return;
    setBusy(true); setError(null); setStatus(null);
    try {
      const next = await window.etd.experimental[operation]();
      if (mounted.current) setStatus(next);
      if (window.etd.experimental.autoStatus) {
        const auto = await window.etd.experimental.autoStatus();
        if (mounted.current) setAutomatic(auto.enabled);
      }
    } catch (e) { if (mounted.current) setError(errorMessage(e)); }
    finally { if (mounted.current) setBusy(false); }
  }
  const seenRevision=useRef(refreshRevision);
  useEffect(()=>{if(seenRevision.current!==refreshRevision&&!busy){seenRevision.current=refreshRevision;void change("status");if(typeof window.etd.experimental.publication==="function")void window.etd.experimental.publication().then(value=>{if(mounted.current)setPublication(value);}).catch(e=>{if(mounted.current)setError(errorMessage(e));});}},[refreshRevision,busy]);
  async function toggleAutomatic() {
    if (busy || automatic === null || !status?.available) return;
    setBusy(true); setError(null);
    try {
      const next = await window.etd.experimental.setAuto({enabled:!automatic});
      if (mounted.current) setAutomatic(next.enabled);
    } catch (e) { if (mounted.current) setError(errorMessage(e)); }
    finally { if (mounted.current) setBusy(false); }
  }
  async function publish(enabled:boolean) {
    if (busy || (enabled && (!confirmed || !status?.available))) return;
    setBusy(true); setError(null);
    try {
      const next = await window.etd.experimental.setPublication({enabled});
      if (!mounted.current) return;
      setPublication(next); setConfirmed(false);
      const [model,auto] = await Promise.all([window.etd.experimental.status(),window.etd.experimental.autoStatus()]);
      if(mounted.current){setStatus(model);setAutomatic(auto.enabled);}
    } catch(e){if(mounted.current)setError(errorMessage(e));}
    finally {if(mounted.current)setBusy(false);}
  }
  return <div className="etd-r2302-local-stack"><MonitoringSection title="Modelo experimental local" actions={<InfoDisclosure label="Limitações do modelo experimental">{DISCLAIMER}</InfoDisclosure>}>
    <div className="etd-r2303-experiment-scope"><AlertTriangle size={16} aria-hidden="true"/> Uso experimental administrativo</div>
    {busy && <MonitoringLoading message="Consultando modelo experimental…"/>}
    {error && <MonitoringNotice kind="error">{error}</MonitoringNotice>}
    <div className="etd-model-summary"><div className="etd-model-stat"><Brain size={22} aria-hidden="true"/><span>Modelo experimental</span><StatusBadge tone={status?.available?'success':'neutral'}>{status?status.available?'Carregado':'Não carregado':'Não consultado'}</StatusBadge></div><div className="etd-model-stat"><Activity size={22} aria-hidden="true"/><span>{status?.available&&status.version==='0.2.0-candidate'?'Modo automático legado':'Monitoramento automático'}</span><strong data-tone={automatic===true?'success':undefined}>{automatic===null?'Não consultado':automatic?'Ativado':'Desativado'}</strong><small>Apenas APs autorizados</small></div><div className="etd-model-stat"><Wifi size={22} aria-hidden="true"/><span>APs autorizados na publicação</span><strong>{publication?.enabled?publication.authorized_count:'—'}</strong></div></div>{status&&<span className="etd-sr-only" role="status">{status.available?'Modelo experimental carregado':'Modelo experimental não carregado'}</span>}<h2 className="etd-card-title etd-r2303-model-subheading">Gerenciamento do modelo</h2>
    {status?.available && <div className="etd-r2303-model-row"><span className="etd-r2303-model-icon"><Brain size={20}/></span><div><strong>Detalhes do modelo</strong><p className="etd-caption">Identificação e características</p></div>
      <InfoModalButton title="Identificação e características do modelo" label="Detalhes do modelo"><dl className="etd-monitor-details">
        <div><dt>Versão</dt><dd>{status.version}</dd></div>
        <div><dt>Perfil</dt><dd>{status.feature_profile}</dd></div>
        <div><dt>One-Class SVM — P95</dt><dd className="etd-technical">{status.thresholds.one_class_svm}</dd></div>
        {status.version === '0.1.0' && <div><dt>Isolation Forest — P95</dt><dd className="etd-technical">{status.thresholds.isolation_forest}</dd></div>}
        {status.version === '0.2.0-candidate' && <div><dt>Escopo de uso</dt><dd>Modelo experimental restrito a administradores; análise manual, automática nas páginas com autorização de sessão, ou acompanhamento periódico explícito. Sem publicação ou aprovação científica.</dd></div>}
        <div><dt>Características</dt><dd>{status.features.join(', ')}</dd></div>
      </dl>
      <p className="etd-monitor-hint">Abra Varreduras para analisar uma observação ou toda a varredura. {status.version === '0.1.0' ? 'A publicação abaixo habilita o carregamento automático nas próximas sessões.' : 'O modelo experimental verificado é carregado ao iniciar a instalação autorizada. O descarregamento vale até novo carregamento ou reinício. Autorize a análise automática de páginas em Redes ou Varreduras. A publicação e o modo de análise automática contínua permanecem bloqueados; o acompanhamento periódico autorizado é uma função separada.'}</p></InfoModalButton>
    </div>}
    <div className="etd-r2303-model-row"><span className="etd-r2303-model-icon"><RefreshCw size={20}/></span><div><strong>Estado experimental</strong><p className="etd-caption">Consultar informações operacionais</p></div><Button variant="secondary" disabled={busy} onClick={() => void change('status')}>Consultar estado experimental</Button></div>
    <div className="etd-r2303-model-row"><span className="etd-r2303-model-icon"><Cpu size={20}/></span><div><strong>Modelo experimental</strong><p className="etd-caption">Carregamento e descarregamento</p></div><div className="etd-monitor-actions"><Button disabled={busy || status?.available === true} onClick={() => void change('load')}>Carregar modelo experimental</Button><Button variant="secondary" disabled={busy || status?.available !== true} onClick={() => void change('unload')}>Descarregar modelo experimental</Button></div></div>
    {status?.available && status.version === '0.1.0' && automatic !== null && <div className="etd-r2303-model-row"><span className="etd-r2303-model-icon"><Activity size={20}/></span><div><strong>Análise automática</strong><p className="etd-caption">Somente APs autorizados</p></div><Button variant="secondary" disabled={busy} onClick={() => void toggleAutomatic()}>{automatic ? 'Desativar análise automática' : 'Ativar análise automática'}</Button></div>}
    {publication && (!status?.available || status.version === '0.1.0') && <section className="etd-r2303-model-subsection etd-local-publication"><div className="etd-publication-head"><div className="etd-page-title-line"><h2 className="etd-card-title">Publicação local</h2><InfoModalButton title="Como funciona a publicação" iconOnly><p className="etd-monitor-hint">O modelo verificado e a lista de identidades autorizadas ficam disponíveis para outras contas neste mesmo computador. Os dados e resultados de cada conta permanecem separados. A lista é um retrato dos APs cadastrados neste perfil: publique novamente após mudanças de autorização. Revogue a publicação para impedir o carregamento automático nas próximas sessões.</p></InfoModalButton></div><StatusBadge tone={publication.enabled?'success':'neutral'}>{publication.enabled?'Publicada':'Não publicada'}</StatusBadge></div>
      <div className="etd-publication-status"><strong role="status">{publication.enabled?'Publicado neste computador':'Não publicado neste computador'}</strong>{publication.enabled&&<span className="etd-caption">{publication.authorized_count} APs autorizados</span>}</div>
      <Checkbox checked={confirmed} disabled={busy || !status?.available} onChange={e=>setConfirmed(e.target.checked)} label="Confirmo autorização para monitorar esses APs nas contas locais que utilizarem o modelo."/>
      <div className="etd-monitor-actions">
        <Button variant="secondary" disabled={busy || !publication.enabled} onClick={()=>void publish(false)}>Revogar publicação local</Button>
        <Button disabled={busy || !confirmed || !status?.available} onClick={()=>void publish(true)}>{publication.enabled?'Atualizar publicação local':'Publicar modelo neste computador'}</Button>
      </div>
    </section>}
    </MonitoringSection>
  </div>;
}

type ResultRow = { observation: WifiObservation; analysis: Analysis };
const scoreText = (analysis: Analysis, name: 'one_class_svm' | 'isolation_forest') => {
  if (analysis.eligibility !== 'ELIGIBLE') return '—';
  if (name === 'isolation_forest' && analysis.version === '0.2.0-candidate') return 'Não aplicado ao modelo experimental';
  const result = name === 'one_class_svm' ? analysis.results.one_class_svm : analysis.version === '0.1.0' ? analysis.results.isolation_forest : undefined;
  if (!result) return '—';
  return `${result.score.toFixed(8)} / ${result.threshold.toFixed(8)} — ${result.state === 'ANOMALY_INDICATION' ? 'Indício de anomalia' : 'Sem alerta'}`;
};

/** A user-initiated run against actual observations in one completed scan. */
export function ExperimentalScanPanel({ scanId, observations, disabled, maskBssid, onAnalyzed }: {
  scanId: string; observations: readonly WifiObservation[]; disabled: boolean; maskBssid: boolean; onAnalyzed?: () => void;
}) {
  const [selected, setSelected] = useState('');
  const [batchMessage, setBatchMessage] = useState('');
  const [rows, setRows] = useState<ResultRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(false);
  const running = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = observations.filter(o => o.scan_id === scanId);
  const selection = current.find(o => o.observation_id === selected);
  async function analyze(items: readonly WifiObservation[]) {
    if (running.current || disabled || !items.length) return;
    running.current = true; setBusy(true); setRows([]); setError(null); setBatchMessage('');
    try {
      const status = await window.etd.experimental.status();
      if (!mounted.current) return;
      if (!status.available) throw new Error('EXPERIMENTAL_MODEL_NOT_LOADED');
      for (const observation of items) {
        if (!mounted.current) return;
        const result = await window.etd.experimental.analyze({ observation_id: observation.observation_id });
        if (!mounted.current) return;
        if (result.scan_id !== scanId || result.observation_id !== observation.observation_id) throw new Error('EXPERIMENTAL_RESULT_MISMATCH');
        setRows(previous => [...previous, { observation, analysis: result }]);
        onAnalyzed?.();
      }
    } catch (e) { if (mounted.current) setError(errorMessage(e)); }
    finally { running.current = false; if (mounted.current) setBusy(false); }
  }
  async function batch() {
    if (running.current || disabled) return;
    running.current = true; setBusy(true); setRows([]); setError(null); setBatchMessage('');
    try {
      const result = await window.etd.experimental.batch({scan_id:scanId});
      if (mounted.current) { onAnalyzed?.(); setBatchMessage(`Processadas: ${result.processed} · Não autorizadas ignoradas: ${result.skipped_unauthorized}. Consulte os resultados experimentais abaixo.`); }
    } catch (e) { if (mounted.current) setError(errorMessage(e)); }
    finally { running.current = false; if (mounted.current) setBusy(false); }
  }
  const columns: Column<ResultRow>[] = [
    {key:'ssid',label:'Rede',render: row => row.observation.ssid ?? 'Oculto'},
    {key:'bssid',label:'BSSID',technical:true,render: row => maskedBssid(row.observation.bssid, maskBssid)},
    {key:'rssi',label:'RSSI (dBm)',technical:true,render: row => row.observation.signal_dbm ?? '—'},
    {key:'channel',label:'Canal',technical:true,render: row => row.observation.channel ?? '—'},
    {key:'version',label:'Modelo',render: row => row.analysis.version},
    {key:'quality',label:'Elegibilidade',render: row => row.analysis.eligibility === 'ELIGIBLE' ? 'Elegível tecnicamente' : `${row.analysis.eligibility}: ${Object.values(row.analysis.missing_reasons).join(', ')}`},
    {key:'svm',label:'One-Class SVM (score / P95)',render: row => scoreText(row.analysis,'one_class_svm')},
    {key:'if',label:'Isolation Forest (score / P95)',render: row => scoreText(row.analysis,'isolation_forest')},
  ];
  const eligible = rows.filter(row => row.analysis.eligibility === 'ELIGIBLE');
  const svmAlerts = eligible.filter(row => row.analysis.eligibility === 'ELIGIBLE' && row.analysis.results.one_class_svm.state === 'ANOMALY_INDICATION').length;
  const forestAlerts = eligible.filter(row => row.analysis.eligibility === 'ELIGIBLE' && row.analysis.version === '0.1.0' && row.analysis.results.isolation_forest.state === 'ANOMALY_INDICATION').length;
  return <div className="etd-r2301-inference">
    <div className="etd-r2301-inline"><h3 className="etd-card-title">Inferência experimental local</h3><ContextualAlerts items={[{id:'local-inference',title:'Uso experimental administrativo',message:DISCLAIMER+' Somente observações autorizadas da varredura selecionada. A análise é explícita e utiliza o modelo congelado; não realiza novo treinamento. Os resultados são registrados no histórico experimental local.',tone:'warning'}]}/></div>
    <div className="etd-monitor-panels etd-r2301-inference-pair"><MonitoringSection title="Análise individual"><div className="etd-r2301-service-head"><div className="etd-r2301-service-icon"><ScanSearch size={24} aria-hidden="true"/></div><p>Execute o modelo experimental sobre uma observação específica.</p></div>
    <Select label="Observação para teste experimental" value={selection?.observation_id ?? ''} disabled={busy || disabled} onChange={e => setSelected(e.target.value)}>
      <option value="">Selecione uma observação</option>
      {current.map(o => <option key={o.observation_id} value={o.observation_id}>{o.ssid ?? 'Oculto'} — {maskedBssid(o.bssid, maskBssid)} — canal {o.channel ?? '—'}</option>)}
    </Select>
      <div className="etd-r2301-service-action"><Button disabled={disabled || busy || !selection} onClick={() => { if (selection) void analyze([selection]); }}>Analisar observação experimental</Button></div></MonitoringSection>
      {typeof window.etd.experimental?.batch === 'function' && <MonitoringSection title="Análise completa"><div className="etd-r2301-service-head"><div className="etd-r2301-service-icon"><Radar size={24} aria-hidden="true"/></div><p>Execute a análise sobre as observações elegíveis da varredura atual.</p></div><div><span className="etd-caption">Escopo da análise</span><p>Todos os APs autorizados da varredura</p></div><div className="etd-r2301-service-action"><Button variant="secondary" disabled={disabled || busy} onClick={() => void batch()}>Analisar varredura completa (APs autorizados)</Button></div></MonitoringSection>}
    </div>
    {selection && window.etd.references?.compare && <ReferenceComparisonPanel key={selection.observation_id}
      observationId={selection.observation_id} scanId={scanId} disabled={disabled||busy} compare={window.etd.references.compare}/>}
    {batchMessage && <p role="status">{batchMessage}</p>}
    {disabled && <p className="etd-monitor-hint">Selecione uma varredura concluída e aguarde o carregamento das observações.</p>}
    {busy && <MonitoringLoading message="Executando inferência experimental…"/>}
    {error && <MonitoringNotice kind="error">{error}</MonitoringNotice>}
    {!!rows.length && <>
      <p role="status">Processadas: {rows.length} · Elegíveis: {eligible.length} · Indícios SVM: {svmAlerts} {eligible.some(row => row.analysis.version === '0.1.0') && <>· Indícios IF: {forestAlerts}</>}</p>
      <DataTable toolbar label="Resultados experimentais" rows={rows} columns={columns} rowKey={row => row.observation.observation_id}/>
    </>}
  </div>;
}
