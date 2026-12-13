import { Radar, Radio, TriangleAlert, CircleX } from 'lucide-react';
import type { ScientificSession } from '../../../../electron/scientific-ipc';
import { MetricCard } from '../../ui/design-system/surfaces';
import { MonitoringNotice as Notice } from '../../ui/design-system/monitoring';

export function SessionProgress({ session }: { session: ScientificSession }) {
  const p = session.progress;
  const percent = Math.max(0, Math.min(100, session.target_scans > 0 ? p.completed_scans / session.target_scans * 100 : 0));
  return <div className="etd-science-progress">
    <div className="etd-science-metrics">
      <MetricCard icon={Radar} label="Varreduras concluídas" value={`${p.completed_scans} / ${session.target_scans}`} hint="Meta planejada"/>
      <MetricCard icon={Radio} label="Varreduras com AP alvo" value={p.matched_scans}/>
      <MetricCard icon={CircleX} label="Falhas ou cancelamentos" value={p.failed_or_cancelled_scans}/>
      <MetricCard icon={TriangleAlert} label="Observações com ressalvas" value={`${p.quality_flagged_observations} / ${p.target_observations}`} hint="Ressalvas / observações do alvo"/>
    </div>
    <div className="etd-science-progress-caption"><span>Progresso da meta de varreduras</span><span>{Math.round(percent)}%</span></div>
    <progress className="etd-progress" max={100} value={percent} aria-valuenow={percent} aria-label="Progresso de varreduras concluídas" aria-valuetext={`${p.completed_scans} de ${session.target_scans} varreduras concluídas`}/>
    <dl className="etd-monitor-details">
      <dt>Solicitadas / em andamento</dt><dd>{p.total_scans} / {p.pending_scans}</dd>
      <dt>Falhas ou cancelamentos</dt><dd>{p.failed_or_cancelled_scans}</dd>
      <dt>Sem AP alvo / múltiplas correspondências</dt><dd>{p.missing_scans} / {p.multiple_match_scans}</dd>
      <dt>Mesmo SSID, outro BSSID (varreduras)</dt><dd>{p.other_bssid_scans}</dd>
      <dt>Observações do alvo / com ressalvas de qualidade</dt><dd>{p.target_observations} / {p.quality_flagged_observations}</dd>
      <dt>Canais observados</dt><dd>{p.channels.join(', ') || '—'}</dd>
      <dt>Frequências (MHz)</dt><dd>{p.frequencies_mhz.join(', ') || '—'}</dd>
      <dt>Segurança observada</dt><dd>{p.security_protocols.join(', ') || '—'}</dd>
    </dl>
    {p.other_bssid_scans > 0 && <Notice kind="warning">Outro BSSID observado com o mesmo SSID. Isso não confirma ataque nem identidade do AP.</Notice>}
    {p.quality_flagged_observations > 0 && <Notice kind="warning">Existem ressalvas de qualidade ou atualização não confirmada.</Notice>}
    {p.completed_scans < session.target_scans && session.status !== 'ACTIVE' && <Notice kind="warning">Meta de varreduras não atingida.</Notice>}
  </div>;
}
