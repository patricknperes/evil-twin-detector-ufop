import type { Column } from '../../ui/design-system/tables';
import type { ScanSession } from '@etd/contracts';
import type { NetworkItem } from '../../../../electron/preload';
import { RowViewAction } from '../../ui/design-system/overlays';
import { StateTag } from '../../ui/components/StateTag/StateTag';
import { WifiProtectionCell } from '../../ui/components/StateTag/WifiProtectionTag';
import { NetworkEvidenceIndicators } from '../../ui/components/StateTag/NetworkEvidenceIndicators';
import { peerContext } from '../../shared/utils/wifiContext';
import { assessWifiProtection } from '../../shared/utils/wifiProtection';
import { dateTime, valueOrDash } from '../../shared/utils/formatters';
import { MonitoringText as TableText } from '../../ui/design-system/monitoring';
import { sourceLabel } from '../../shared/utils/publicMonitoring';
import { signalLevel, SignalStrength } from '../../ui/components/SignalStrength/SignalStrength';
export function scanRows(items: ScanSession[], interfaces: { interface_id: string; description: string }[], administrative = false) {
  return items.map(scan => ({ id: scan.scan_id, started: dateTime(scan.requested_at_utc),
    adapter: interfaces.find(i => i.interface_id === scan.interface_id)?.description ?? (administrative ? scan.interface_id : 'Adaptador não identificado'),
    source: scan.source, status: scan.status, error: scan.error_code ?? '—' }));
}
type ScanRow = ReturnType<typeof scanRows>[number];
export const scanColumns = (onOpen: (id: string) => void, administrative = false): Column<ScanRow>[] => [
  { key: 'started', label: 'Início', render: row => row.started },
  { key: 'adapter', label: 'Interface', render: row => <TableText value={row.adapter}/> },
  { key: 'source', label: 'Origem', render: row => <span title={administrative?row.source:undefined}>{sourceLabel(row.source)}</span> },
  { key: 'status', label: 'Estado', render: row => <StateTag status={row.status}/> },
  ...(administrative ? [{ key: 'error', label: 'Erro', render: (row: ScanRow) => <TableText value={row.error}/> }] : []),
  { key: 'action', label: 'Ação', render: row => <RowViewAction context="Ver observações" onSelect={()=>onOpen(row.id)}/> },
];
export function observedRows(items: NetworkItem[]) {
  const visible=items.map(item=>item.observation);
  return items.map(({ observation, latest_analysis, correlation }) => ({ id: observation.observation_id, ssid: observation.ssid ?? 'Oculto',
    rssi: observation.signal_dbm, security: valueOrDash(observation.security_protocol), channel: valueOrDash(observation.channel), protection: assessWifiProtection(observation), correlation, context:peerContext(observation,visible), status: latest_analysis?.status, evidenceCodes: latest_analysis?.evidence_codes ?? [] }));
}
type ObservedRow = ReturnType<typeof observedRows>[number];
export const observedColumns = (onOpen: (id: string) => void, administrative = false): Column<ObservedRow>[] => [
  { key: 'ssid', label: administrative ? 'SSID' : 'Nome da rede', render: row => <TableText value={row.ssid}/> },
  { key: 'rssi', technical: administrative, label: administrative ? 'RSSI' : 'Sinal', render: row => administrative ? <SignalStrength dbm={row.rssi}/> : signalLevel(row.rssi) },
  ...(administrative ? [{ key: 'channel', technical: true, label: 'Canal', render: (row: ObservedRow) => row.channel }] : [{key:'security',label:'Segurança',render:(row:ObservedRow)=>row.security}]),
  { key: 'status', label: administrative?'Avaliação de segurança':'Indícios observados', render: row => !administrative?<div className="etd-evidence-cell"><NetworkEvidenceIndicators protection={row.protection} context={row.correlation} peers={row.context}/>{row.status==='SUSPEITA'&&<StateTag status={row.status} evidenceCodes={row.evidenceCodes} publicView/>}</div>:<WifiProtectionCell compact assessment={row.protection} context={row.context} correlation={row.correlation} status={row.status} evidenceCodes={row.evidenceCodes} administrative={administrative}/> },
  { key: 'action', label: 'Ação', render: row => <RowViewAction context="Detalhes" onSelect={()=>onOpen(row.id)}/> },
];
