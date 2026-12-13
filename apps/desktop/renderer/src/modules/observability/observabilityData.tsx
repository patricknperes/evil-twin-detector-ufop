import type { ScanPerformance, ObservabilityOverview } from '@etd/contracts';
import type { Column } from '../../ui/design-system/tables';
import { dateTime, valueOrDash } from '../../ui/common';
import type { DistributionDatum as CountDatum } from '../../ui/design-system/DistributionChart';
export const ms = (v: number | null): string => v === null ? 'Não medido' : `${v.toFixed(2)} ms`;
export const validCounts = (data: CountDatum[]) => data.every(item => Number.isSafeInteger(item.value) && item.value >= 0);
export function analysisDistribution(o: ObservabilityOverview): CountDatum[] {
  return [{label:'Suspeitas',value:o.suspicious_count,tone:'warning'}, {label:'Inconclusivas',value:o.inconclusive_count,tone:'neutral'},
    {label:'Outros resultados',value:o.analysis_count-o.suspicious_count-o.inconclusive_count,tone:'primary'}];
}
export function eligibilityDistribution(o: ObservabilityOverview): CountDatum[] {
  return [{label:'Elegíveis',value:o.eligible_count,tone:'primary'}, {label:'Demais análises',value:o.analysis_count-o.eligible_count,tone:'neutral'}];
}
export const performanceRows = (items: ScanPerformance[]) => items.map(p=>({id:p.scan_id,date:dateTime(p.requested_at_utc),platform:p.platform,
  observations:p.observation_count,eligible:valueOrDash(p.eligible_count),scan:ms(p.scan_duration_ms),normalize:ms(p.normalize_duration_ms),
  persistence:ms(p.persistence_duration_ms),analysis:ms(p.analysis_duration_ms),endToEnd:ms(p.end_to_end_ms),cpu:ms(p.process_cpu_delta_ms),
  memory:p.memory_rss_bytes===null?'Não medido':(p.memory_rss_bytes/1048576).toFixed(1)}));
type PerformanceRow = ReturnType<typeof performanceRows>[number];
export const performanceColumns: Column<PerformanceRow>[] = ([
  ['date','Data (local)'],['platform','Plataforma'],['observations','Observações'],['eligible','Elegíveis'],
  ['scan','Varredura'],['normalize','Normalização'],['persistence','Banco'],['analysis','Análise'],
  ['endToEnd','Ponta a ponta'],['cpu','CPU do processo'],['memory','RSS (MiB)'],
] as const).map(([key,label])=>({key,label,defaultHidden:!["date","observations","scan","endToEnd"].includes(key),render:row=>row[key]}));
