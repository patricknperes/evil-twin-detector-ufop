import type { Correlation } from '../../../../../electron/correlation-ipc';
import type { ExperimentalEvidenceRow } from '../../../../../electron/experimental-ipc';
import type { ProtectionAssessment } from '../../../shared/utils/wifiProtection';
import { assessWifiProtection } from '../../../shared/utils/wifiProtection';
import { R13_SCOPE } from '../../../shared/utils/r13Decision';
import { presentR20 } from '../../../shared/utils/r20Presentation';
import { r15Decision, R15_SCOPE } from '../../../shared/utils/r15Decision';
import { StatusBadge, type Tone } from '../../design-system/feedback';
import { dateTime } from '../../../shared/utils/formatters';
const pmfLabels={REQUIRED:'Exigido',CAPABLE:'Suportado',NOT_CAPABLE:'Não anunciado como suportado',UNAVAILABLE:'Não disponível'};
export function CorrelationTag({context,protection,admin,details=false,showTechnical=false,compact=false}:{context:Correlation;protection:ProtectionAssessment;admin?:ExperimentalEvidenceRow;details?:boolean;showTechnical?:boolean;compact?:boolean}) {
  const verdict=r15Decision(context,protection,admin);
  const tone:Tone=verdict.state==='INVESTIGATE'||verdict.state==='ATTENTION'?'warning':verdict.state==='COMPATIBLE'?'info':'neutral';
  const presentation=presentR20(verdict);
  if(compact)return <StatusBadge tone={tone} description={`${verdict.label}. ${R15_SCOPE}`}>{verdict.label}</StatusBadge>;
  return <div className="grid gap-1 etd-r20-compact">
    {!details&&<strong className={`etd-r20-compact-title etd-tone-${presentation.tone}`}>{presentation.title}</strong>}
    <div><StatusBadge tone={tone}>{verdict.label}</StatusBadge></div>
    <span className="etd-caption">Indicação de risco, não confirmação de ataque.</span>
    {verdict.families.length>0&&<div className="grid gap-1">{verdict.families.map(f=><div key={f.family}><strong className="etd-caption">{f.family}</strong>{(details?f.findings:f.findings.slice(0,1)).map(t=><div className="etd-caption" key={t}>{t}</div>)}</div>)}</div>}
    {admin&&details&&<span className="etd-caption">Faixa de atenção SVM: {verdict.attentionThreshold===null?'não calibrada':verdict.attentionThreshold.toFixed(8)}. Limiar original preservado. {verdict.radioState==='UNAVAILABLE'?'Resultado estatístico indisponível.':''}</span>}
    {!details&&<span className="etd-caption">{verdict.state==='COMPATIBLE'?'Compatível com a rede conhecida pelo cadastro; a origem não foi autenticada.':verdict.state==='INVESTIGATE'||verdict.state==='ATTENTION'?'Confira a origem antes de conectar.':verdict.state==='UNVERIFIED'&&protection.state==='PROTECTED'?'Proteção identificada. Sem divergência registrada nos critérios disponíveis; origem não verificada.':'Não há evidências suficientes para confirmar a identidade.'}</span>}
    {context.quality==='COMPARABLE'&&<span className="etd-caption">{context.comparable_ap_scans} varredura(s) anteriores do mesmo AP; {context.peer_bssids} outro(s) BSSID(s) comparáveis na atual.</span>}
    {context.quality==='COMPARABLE'&&<>
      {!!context.peer_bssids&&<span className="etd-caption">Múltiplos APs com o mesmo nome podem ser legítimos.</span>}
      {!!context.peer_config_conflicts&&<span className="etd-caption">{context.peer_config_conflicts} com configuração distinta; ocorrência em {context.peer_conflict_scans} varredura(s) comparáveis, incluindo a atual quando aplicável.</span>}
      {!context.scope_complete&&<span className="etd-caption">Parte do contexto excedeu o limite de consulta; não extrapole o resultado.</span>}
      {details&&<>
        <span className="etd-caption">Histórico: {context.prior_scans} varreduras anteriores consultadas; não é um percentual de segurança.</span>
        <span className="etd-caption">Perfil técnico anunciado: {context.technical_comparison==='MATCH'?'compatível com o registro anterior nos campos comparáveis':context.technical_comparison==='DIFFERENT'?'diferença observada':'sem comparação disponível'}.</span>
        <span className="etd-caption">PMF anunciado: {pmfLabels[context.pmf]}.</span>
        {showTechnical&&context.rssi_median_dbm!==null&&context.rssi_mad_db!==null&&context.rssi_deviation_db!==null?<span className="etd-caption">RSSI: mediana anterior {context.rssi_median_dbm.toFixed(1)} dBm; MAD {context.rssi_mad_db.toFixed(1)} dB; diferença atual {context.rssi_deviation_db.toFixed(1)} dB ({context.rssi_samples} varreduras, mesma frequência). Variação não confirma ataque.</span>:<span className="etd-caption">RSSI histórico: {context.rssi_samples} varredura(s) comparáveis. {context.rssi_samples<5?'Mínimo de 5 para resumo.':'Resumo numérico no perfil administrativo, se disponível.'}</span>}
      </>}
    </>}
    {admin?.reference_persistence&&<span className="etd-caption">Referência vigente: {admin.reference_persistence.prior_divergent} divergência(s) em {admin.reference_persistence.prior_comparable} varredura(s) anteriores comparáveis após a aprovação.</span>}
    {details&&<><span className="etd-caption">Consulta: {dateTime(context.evaluated_at_utc)} · {context.version}</span><p>{verdict.guidance}</p><p className="etd-monitor-hint">{R13_SCOPE}</p><p className="etd-monitor-hint">{R15_SCOPE}</p></>}
  </div>;
}
export function AdminCorrelationTag({row,details=false,compact=false}:{row:ExperimentalEvidenceRow;details?:boolean;compact?:boolean}) {
  return row.correlation&&row.observed_configuration?<CorrelationTag context={row.correlation} protection={assessWifiProtection(row.observed_configuration)} admin={row} details={details} compact={compact} showTechnical/>:null;
}
