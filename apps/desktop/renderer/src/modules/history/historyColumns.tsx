import type { Column } from '../../ui/design-system/tables';
import type { DetectionResult, ScanSession } from '@etd/contracts';
import { RowViewAction } from '../../ui/design-system/overlays';
import { StateTag } from '../../ui/components/StateTag/StateTag';
import { sourceLabel } from '../../shared/utils/publicMonitoring';
import { dateTime, formatDurationMs, valueOrDash } from '../../shared/utils/formatters';
import { MonitoringText as TableText } from '../../ui/design-system/monitoring';
const eligibilityLabels:Record<string,string>={ELIGIBLE:'Elegível',INSUFFICIENT_CONTEXT:'Contexto insuficiente',MISSING_REQUIRED_FEATURE:'Atributo obrigatório ausente',INCOMPATIBLE_SCHEMA:'Schema incompatível',COLLECTION_ERROR:'Erro de coleta'};
export const analysisRows = (items: DetectionResult[]) => items.map(a => ({ id: a.analysis_id, date: dateTime(a.analyzed_at_utc),
  status: a.status, evidenceCodes: a.evidence_codes, eligibility: a.eligibility, score: valueOrDash(a.anomaly_score), version: valueOrDash(a.model_version) }));
type AnalysisRow = ReturnType<typeof analysisRows>[number];
export const analysisColumns = (open: (id: string) => void, administrative = false): Column<AnalysisRow>[] => ([
  { key: 'date', label: 'Data (local)', render: row => row.date },
  { key: 'status', label: 'Resultado', render: row => <StateTag status={row.status} publicView={!administrative} evidenceCodes={row.evidenceCodes}/> },
  { key: 'eligibility', label: 'Elegibilidade', render: row => <span title={row.eligibility}>{eligibilityLabels[row.eligibility]??row.eligibility}</span> },
  { key: 'score', technical: true, defaultHidden: true, label: 'Escore', render: row => row.score },
  { key: 'version', technical: true, defaultHidden: true, label: 'Versão', render: row => <TableText value={row.version}/> },
  { key: 'action', label: 'Ação', render: row => <RowViewAction context="Detalhes" onSelect={()=>open(row.id)}/> },
] satisfies Column<AnalysisRow>[]).filter(c=>administrative||!['eligibility','score','version'].includes(c.key));
type HistoricalScan = Pick<
  ScanSession,
  | 'scan_id'
  | 'requested_at_utc'
  | 'interface_id'
  | 'source'
  | 'status'
  | 'duration_ms'
>;

type HistoricalAdapter = {
  interface_id: string;
  description: string;
};

export const historicalScanRows = (
  items: HistoricalScan[],
  adapters: readonly HistoricalAdapter[] = [],
) => items.map(s => ({
  id: s.scan_id,
  date: dateTime(s.requested_at_utc),
  adapter:
    adapters.find(item => item.interface_id === s.interface_id)
      ?.description.trim() || s.interface_id,
  source: s.source,
  status: s.status,
  duration: formatDurationMs(s.duration_ms),
}));
type ScanRow = ReturnType<typeof historicalScanRows>[number];
export const historicalScanColumns = (open: (id: string) => void, administrative = false): Column<ScanRow>[] => ([
  { key: 'date', label: 'Data (local)', render: row => row.date },
  { key: 'adapter', technical: true, label: 'Interface', render: row => <TableText value={row.adapter}/> },
  { key: 'source', label: 'Origem', render: row => administrative ? row.source : sourceLabel(row.source) },
  { key: 'status', label: 'Estado', render: row => <StateTag status={row.status}/> },
  { key: 'duration', technical: true, label: 'Duração (ms)', render: row => row.duration },
  { key: 'action', label: 'Ação', render: row => <RowViewAction context="Ver observações" onSelect={()=>open(row.id)}/> },
] satisfies Column<ScanRow>[]).filter(c=>administrative||!['adapter','duration'].includes(c.key));
