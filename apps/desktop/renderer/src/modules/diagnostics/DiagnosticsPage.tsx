import { StatusBadge } from '../../ui/design-system/feedback';
import { InfoDisclosure } from '../../ui/design-system/overlays';
import { collectorLabel, permissionLabel } from '../../shared/utils/publicMonitoring';
import { RefreshButton } from '../../ui/design-system/actions';
import { Radar, Wifi } from 'lucide-react';

import type { Diagnostics, RuntimeStatus, WifiInterface } from '../../../../electron/preload';
import { useResource, valueOrDash } from '../../ui/common';
import { MonitoringHeader as PageHeader, MonitoringSection as Section, MonitoringNotice as Notice, MonitoringEmpty as Empty } from '../../ui/design-system/monitoring';
import { LoadingState } from '../../ui/components/LoadingState/LoadingState';
import { MetricCard } from '../../ui/design-system/surfaces';
import { TechnicalDetails } from '../../ui/components/TechnicalDetails/TechnicalDetails';
import { DataTable, type Column } from '../../ui/design-system/tables';

type InterfaceRow = { id: string; description: string; state: string; radio: string };
const interfaceColumns: Column<InterfaceRow>[] = [
  {key:'description',label:'Interface',render:row=>row.description},
  {key:'state',label:'Estado',render:row=>row.state},
  {key:'radio',label:'Rádio',render:row=><StatusBadge tone={row.radio==='Sim'?'success':'neutral'}>{row.radio==='Sim'?'Ligado':row.radio==='Não'?'Desligado':row.radio}</StatusBadge>},
];
export function interfaceRows(items: WifiInterface[]): InterfaceRow[] {
  return items.map(item=>({id:item.interface_id,description:item.description,state:item.state,radio:valueOrDash(item.radio_enabled)}));
}
export function DiagnosticsPage({ refreshSeconds }: { refreshSeconds: number }) {
  const runtime = useResource<RuntimeStatus>(async () => window.etd.runtimeStatus(), [], refreshSeconds);
  const diagnostics = useResource<Diagnostics>(async () => window.etd.diagnostics(), [], refreshSeconds);
  const interfaces = useResource<WifiInterface[]>(async () => window.etd.wifiInterfaces(), [], refreshSeconds);
  const reload = () => { runtime.reload(); diagnostics.reload(); interfaces.reload(); };
  const r = runtime.data; const d = diagnostics.data;
  return <div className="etd-monitor etd-diagnostics">
    <PageHeader title="Diagnósticos" actions={<RefreshButton label="Reconsultar" loading={runtime.loading||diagnostics.loading||interfaces.loading} onClick={reload} />}/>
    {diagnostics.error && <Notice kind="error">{diagnostics.error}{d && ' — Último diagnóstico disponível; atualização não confirmada.'}</Notice>}
    {r && <div className="etd-remaining-metrics etd-r2210-diagnostic-metrics"><MetricCard icon={Radar} label="Varreduras persistidas" value={r.scans_total.toLocaleString('pt-BR')}/><MetricCard icon={Wifi} label="Observações persistidas" value={r.observations_total.toLocaleString('pt-BR')}/></div>}
    <div className="etd-r2210-grid etd-r2210-diagnostics">
    <Section title="Serviço e banco">
      {runtime.loading && <LoadingState message="Consultando serviço e banco…"/>}
      {runtime.error && <Notice kind="error">{runtime.error}{r && ' — Últimos dados disponíveis; atualização não confirmada.'}</Notice>}
      {r && <>
        <TechnicalDetails fields={[
          {label:'Versão do serviço',value:r.service_version,technical:true}, {label:'API',value:r.api_version,technical:true},
          {label:'Banco SQLite',value:<StatusBadge tone={r.database==='ready'?'success':'neutral'} description={valueOrDash(r.database)}>{r.database==='ready'?'Disponível':r.database}</StatusBadge>}, {label:'Versão do schema',value:r.schema_revision,technical:true},
        ]}/>
      </>}
    </Section><Section title="Coletor e permissões">
      {diagnostics.loading && <LoadingState message="Consultando coletor…"/>}
      {d && <TechnicalDetails fields={[
        {label:'Plataforma',value:d.collector.platform,technical:true}, {label:'Estado do coletor',value:<StatusBadge tone={d.collector.collector_status==='READY'?'success':'neutral'} description={valueOrDash(d.collector.collector_status)}>{collectorLabel(d.collector.collector_status)}</StatusBadge>},
        {label:'Motivo',value:valueOrDash(d.collector.collector_reason_code),technical:true}, {label:'Permissões',value:<StatusBadge tone={d.collector.permissions_status==='GRANTED'?'success':'warning'} description={valueOrDash(d.collector.permissions_status)}>{permissionLabel(d.collector.permissions_status)}</StatusBadge>},
        {label:'Motivo de permissão',value:valueOrDash(d.collector.permissions_reason_code),technical:true},
        {label:'Varredura ativa',value:valueOrDash(d.collector.active_scan_id),technical:true}, {label:'Última varredura',value:valueOrDash(d.collector.last_scan_id),technical:true},
      ]}/>}
      {d && d.collector.permissions_status!=='GRANTED' && d.collector.permissions_status!=='DENIED' && <p className="etd-monitor-hint">Permissão não confirmada: não equivale a permissão negada ou concedida.</p>}
    </Section><div className="etd-r2302-inference-diagnostic"><Section title="Inferência">
      {diagnostics.loading && <LoadingState message="Consultando inferência…"/>}
      {d && <TechnicalDetails fields={[
        {label:'Modelo disponível',value:<StatusBadge tone={d.model.available?'success':'warning'}>{d.model.available?'Disponível':'Indisponível'}</StatusBadge>},
        {label:'Motivo',value:d.model.reason_code==='MODEL_NOT_ACTIVATED'?<span>Modelo não ativado <InfoDisclosure label="Código técnico"><code>{d.model.reason_code}</code></InfoDisclosure></span>:valueOrDash(d.model.reason_code)},
        {label:'Execução',value:d.inference?.startsWith('LOCAL_ONLY')?<span>Local; não atualiza o modelo nem a referência. <InfoDisclosure label="Código de execução"><code>{d.inference}</code></InfoDisclosure></span>:valueOrDash(d.inference)},
      ]}/>}
    </Section></div><div className="etd-r2210-interface">
      <h2 className="etd-card-title">Interfaces detectadas</h2>
      {interfaces.loading && <LoadingState message="Consultando interfaces…"/>}
      {interfaces.error && <Notice kind="error">{interfaces.error}{interfaces.data && ' — Última lista disponível; atualização não confirmada.'}</Notice>}
      {interfaces.data && (interfaces.data.length === 0 ? <Empty icon={Wifi}>Nenhuma interface foi encontrada ou o coletor não possui permissão.</Empty> : <DataTable toolbar label="Interfaces detectadas" rows={interfaceRows(interfaces.data)} columns={interfaceColumns} rowKey={row=>row.id}/>)}
    </div></div>
  </div>;
}
