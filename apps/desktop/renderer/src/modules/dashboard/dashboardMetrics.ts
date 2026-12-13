import type { DashboardSummary } from '../../../../electron/preload';
import type { DistributionDatum } from '../../ui/design-system/DistributionChart';

export const validCount = (value: number) => Number.isSafeInteger(value) && value >= 0;

/** Residual counts are not classified as normal: they may contain other states or errors. */
export function dashboardDistributions(summary: DashboardSummary): { scans: DistributionDatum[]; analyses: DistributionDatum[] } {
  return {
    scans: [
      { label: 'Concluídas', value: summary.completed_scans, tone: 'success' },
      { label: 'Falhas', value: summary.failed_scans, tone: 'error' },
      { label: 'Outros estados', value: summary.scans_total - summary.completed_scans - summary.failed_scans, tone: 'neutral' },
    ],
    analyses: [
      { label: 'Suspeitas', value: summary.suspicion_total, tone: 'warning' },
      { label: 'Inconclusivas', value: summary.inconclusive_total, tone: 'neutral' },
      { label: 'Outros resultados', value: summary.analyses_total - summary.suspicion_total - summary.inconclusive_total, tone: 'primary' },
    ],
  };
}
