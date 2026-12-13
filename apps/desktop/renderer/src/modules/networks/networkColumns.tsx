import type { Column } from '../../ui/design-system/tables';
import type { NetworkItem, NetworkDetails } from '../../../../electron/preload';
import { RowViewAction } from '../../ui/design-system/overlays';
import { NetworkEvidenceIndicators } from '../../ui/components/StateTag/NetworkEvidenceIndicators';
import { StateTag } from '../../ui/components/StateTag/StateTag';
import { peerContext } from '../../shared/utils/wifiContext';
import { assessWifiProtection } from '../../shared/utils/wifiProtection';
import { maskedBssid, dateTime, valueOrDash } from '../../shared/utils/formatters';
import { signalLevel, SignalStrength } from '../../ui/components/SignalStrength/SignalStrength';
import { MonitoringText as TableText } from '../../ui/design-system/monitoring';
/** Mask before handing data to the grid, including its clipboard/DOM paths. */
export function networkRows(items: NetworkItem[], mask: boolean) {
  const visible=items.map(item=>item.observation);
  return items.map(({ observation: o, latest_analysis, correlation }) => ({ id: o.observation_id,
    captured: dateTime(o.captured_at_utc), ssid: o.ssid ?? 'Oculto', bssid: maskedBssid(o.bssid, mask),
    rssi: o.signal_dbm, channel: valueOrDash(o.channel), security: valueOrDash(o.security_protocol), protection: assessWifiProtection(o), correlation, context:peerContext(o,visible), status: latest_analysis?.status, evidenceCodes: latest_analysis?.evidence_codes ?? [] }));
}
type NetworkRow = ReturnType<typeof networkRows>[number];
export const networkColumns = (onOpen: (id: string) => void, administrative = false): Column<NetworkRow>[] => [
  { key: 'captured', label: 'Data', render: row => row.captured },
  { key: 'ssid', label: administrative ? 'SSID' : 'Nome da rede', render: row => <TableText value={row.ssid}/> },
  ...(administrative ? [{ key: 'bssid', technical: true, label: 'BSSID', render: (row: NetworkRow) => <TableText value={row.bssid}/> }] : []),
  { key: 'rssi', technical: administrative, label: administrative ? 'RSSI' : 'Sinal', render: row => administrative ? <SignalStrength dbm={row.rssi}/> : signalLevel(row.rssi) },
  { key: 'channel', technical: true, label: 'Canal', render: row => row.channel },
  { key: 'security', label: 'Segurança', render: row => row.security },
  { key: 'status', label: 'Indícios observados', render: row => <div className="etd-evidence-cell"><NetworkEvidenceIndicators protection={row.protection} context={row.correlation} peers={row.context}/>{row.status&&!((row.status==='CONTEXTO_INSUFICIENTE'||row.status==='ERRO')&&row.evidenceCodes.some(c=>c==='MODEL_UNAVAILABLE'||c==='MODEL_NOT_ACTIVATED'))&&<StateTag status={row.status} evidenceCodes={row.evidenceCodes} publicView={!administrative}/>}</div> },
  { key: 'action', label: 'Ação', render: row => <RowViewAction context="Detalhes" onSelect={()=>onOpen(row.id)}/> },
];
export function historyRows(items: NetworkDetails['matching_observations']) {
  return items.map(o => ({ id: o.observation_id, captured: dateTime(o.captured_at_utc), rssi: o.signal_dbm,
    channel: valueOrDash(o.channel), security: valueOrDash(o.security_protocol) }));
}
type HistoryRow = ReturnType<typeof historyRows>[number];
export const historyColumnsFor = (administrative = false): Column<HistoryRow>[] => [
  { key: 'captured', label: 'Data', render: row => row.captured },
  { key: 'rssi', technical: administrative, label: administrative ? 'RSSI' : 'Sinal', render: row => administrative ? <SignalStrength dbm={row.rssi}/> : signalLevel(row.rssi) },
  { key: 'channel', technical: true, label: 'Canal', render: row => row.channel },
  { key: 'security', label: 'Segurança', render: row => row.security },
];

export const historyColumns = historyColumnsFor(true);
